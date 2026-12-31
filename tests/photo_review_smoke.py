"""Exercise local annotation and JSON download in Chromium without remote assets.

The module test also supplies deterministic detector proposals. With --html,
the built demo runs the manual workflow directly, without loading any models.
"""
import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from browser_smoke import make_image, serve


VISION = """
export function runtime(){throw Error('No model downloads expected')}
export function loadRelativeDepth(){throw Error('No depth download expected')}
export async function loadVision(){
  return {clearFrame(){},depthAt(){return null},hasDepth:false,async detect(){
    return [
      {label:'person',score:.9,box:[.2,.15,.2,.6]},
      {label:'storefront',score:.8,box:[.12,.1,.5,.2]},
      {label:'entrance',score:.92,box:[.63,.05,.21,.8]}
    ]
  }}
}
"""


def fit(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def download(page, expected):
    with page.expect_download() as pending:
        page.click("#reviewDownload")
    result = pending.value
    assert result.suggested_filename == "AtlasSense-etiketler.json"
    payload = json.loads(result.path().read_text(encoding="utf-8"))
    assert payload == {"version": 1, **expected}, payload
    result.delete()


def manual(page, mocked):
    panel = page.locator("#photoReview")
    summary = panel.locator("summary")
    rows = panel.locator("tbody tr")
    export = panel.locator("#reviewDownload")
    expect(panel).to_be_hidden()
    make_image(page, 0)
    expect(panel).to_be_visible()
    expect(panel.locator("canvas")).to_have_count(0)
    summary.click()
    expect(export).to_be_disabled()
    fit(page)

    # Two taps in reverse order. A cancelled draft must never be exported.
    scene = panel.locator("canvas")
    scene.tap(position={"x": 130, "y": 100})
    expect(export).to_be_disabled()
    scene.tap(position={"x": 45, "y": 15})
    assert 0 < float(page.input_value("#reviewLeft")) < float(page.input_value("#reviewRight")) < 100
    assert 0 < float(page.input_value("#reviewTop")) < float(page.input_value("#reviewBottom")) < 100
    fit(page)
    page.click("#reviewCancel")
    expect(rows).to_have_count(0)

    # All operations also have a numeric, keyboard-friendly alternative.
    page.focus("#reviewAdd")
    page.keyboard.press("Enter")
    page.select_option("#reviewLabel", "traffic cone")
    for edge, value in zip(("Left", "Top", "Right", "Bottom"), (20, 25, 10, 90)):
        page.fill("#review"+edge, str(value))
    page.press("#reviewBottom", "Enter")
    expect(rows).to_have_count(0)
    expect(export).to_be_disabled()
    page.fill("#reviewRight", "36")
    page.press("#reviewRight", "Enter")
    expect(rows).to_have_count(1)
    expect(export).to_be_disabled()
    panel.locator('input[value="traffic cone"]').check()
    trash = panel.locator('label').filter(has=page.locator('input[value="trash can"]'))
    expect(trash).to_contain_text("Kutu yok")
    panel.locator('input[value="trash can"]').check()
    expect(trash).to_contain_text("Fotoğrafta yok")
    expect(export).to_be_enabled()
    fit(page)
    summary.click()
    page.wait_for_function("document.querySelector('#reviewScene').width===0")
    summary.click()
    page.wait_for_function("document.querySelector('#reviewScene').width===384")
    expect(rows).to_have_count(1)
    download(page, {"reviewed": ["traffic cone", "trash can"],
                    "boxes": [{"label": "traffic cone", "box": [.2, .25, .16, .65]}]})
    expect(page.locator("#list button")).to_have_count(0)

    if mocked:
        expect(page.locator("#reviewCompare")).to_be_enabled()
        page.click("#reviewCompare")
        scores = page.locator("#reviewComparison tbody tr")
        expect(scores).to_have_count(4)
        assert scores.evaluate_all(
            "rows=>rows.map(r=>Array.from(r.querySelectorAll('td'),cell=>Number(cell.textContent)))"
        ) == [[1, 0, 0], [0, 0, 1], [0, 0, 0], [0, 1, 0]]
        assert page.evaluate("comparisonEvents") == ["compact", "close", "mobile", "close"]
        review = page.locator("#reviewComparison")
        model = review.get_by_label("İncelenecek model")
        box = review.get_by_label("Gösterilecek kutu")
        detail = review.get_by_role("status")
        canvas = review.get_by_role("img")
        expect(canvas).to_have_attribute("width", "384")
        expect(detail).to_contain_text("Doğru tespit · Düz çizgi")
        expect(detail).to_contain_text("Model tahmini. Sol %21, üst %25, sağ %37, alt %90.")
        expect(box.locator("option")).to_have_count(1)  # No unreviewed storefront.
        model.press("ArrowDown")
        expect(detail).to_contain_text("Mobil 0.9 · 2 kutu")
        both = canvas.evaluate("node=>node.toDataURL()")
        box.press("ArrowDown")
        expect(detail).to_contain_text("Trafik konisi · Kaçan nesne · Noktalı çizgi")
        expect(detail).to_contain_text("Senin işaretin. Sol %20, üst %25, sağ %36, alt %90.")
        missed = canvas.evaluate("node=>node.toDataURL()")
        box.press("ArrowDown")
        expect(detail).to_contain_text("Çöp kutusu · Yanlış işaret · Kesik çizgi")
        expect(detail).to_contain_text("Sol %63,5, üst %10, sağ %73,5, alt %30.")
        assert len({both, missed, canvas.evaluate("node=>node.toDataURL()")}) == 3
        assert page.evaluate("comparisonEvents") == ["compact", "close", "mobile", "close"]
        expect(page.locator("#list button")).to_have_count(0)
        zoom = review.get_by_role("button", name="Seçili kutuyu büyüt")
        initial = canvas.evaluate("node=>node.toDataURL()")
        zoom.press("Space")
        expect(zoom).to_have_attribute("aria-pressed", "true")
        expect(detail).to_contain_text("Konum tam fotoğrafa göredir.")
        expect(detail).to_contain_text("Sol %63,5, üst %10, sağ %73,5, alt %30.")
        assert initial != canvas.evaluate("node=>node.toDataURL()")
        box.select_option("0")
        expect(zoom).to_have_attribute("aria-pressed", "false")
        assert page.evaluate("comparisonEvents") == ["compact", "close", "mobile", "close"]
        fit(page)
        preview = canvas.element_handle()
        page.select_option("#reviewProfile", "adaptive")
        expect(scores).to_have_count(0)
        assert preview.evaluate("node=>!node.width && !node.height && !node.isConnected")
        page.click("#reviewCompare")
        expect(scores).to_have_count(4)
        expect(detail).to_contain_text("Mobil 0.12")
        assert page.evaluate("comparisonEvents.slice(-4)") == ["adaptive", "close", "mobile", "close"]
        fit(page)
    rows.first.get_by_text("Sil").click()
    expect(page.locator("#reviewComparison table")).to_have_count(0)
    expect(page.locator("#reviewCompare")).to_be_enabled()
    expect(panel.locator('input[value="traffic cone"]')).not_to_be_checked()
    if mocked:
        # Explicit negative and no false predictions for that class.
        page.click("#reviewCompare")
        expect(detail).to_contain_text("gösterilecek kutu yok")
        expect(canvas).to_be_hidden()
        expect(box).to_be_disabled()
        model.press("ArrowDown")
        expect(canvas).to_be_visible()
        expect(detail).to_contain_text("Çöp kutusu")
        summary.click()
        expect(review.locator("canvas")).to_have_count(0)
    make_image(page, 5)
    expect(scene).to_have_count(0)
    summary.click()
    expect(rows).to_have_count(0)
    expect(export).to_be_disabled()
    expect(panel.locator("input:checked")).to_have_count(0)
    page.click("#discard")
    expect(panel).to_be_hidden()
    expect(scene).to_have_count(0)


def proposals(page):
    make_image(page, 3)
    panel = page.locator("#photoReview")
    panel.locator("summary").click()
    # Discarded drafts must not block the first proposals. An analysis
    # arriving during another draft must not replace fields mid-edit.
    page.click("#reviewAdd")
    page.click("#reviewCancel")
    page.click("#reviewAdd")
    page.fill("#reviewTop", "15")
    page.click("#detect")
    expect(page.locator("#detect")).to_be_enabled()
    expect(page.locator("#reviewTop")).to_have_value("15")
    page.click("#reviewCancel")
    rows = panel.locator("tbody tr")
    expect(rows).to_have_count(2)
    fit(page)
    original = page.inner_text("#list")
    expect(panel.locator('input[value="storefront"]')).to_be_disabled()
    rows.first.get_by_text("Onayla").click()
    panel.locator('input[value="storefront"]').check()
    rows.last.get_by_text("Düzelt").click()
    page.select_option("#reviewLabel", "trash can")
    page.fill("#reviewTop", "40")
    page.click("#reviewSave")
    expect(panel.locator("#reviewDownload")).to_be_disabled()
    panel.locator('input[value="trash can"]').check()
    assert page.inner_text("#list") == original
    page.click("#detect")
    expect(page.locator("#detect")).to_be_enabled()
    download(page, {"reviewed": ["trash can", "storefront"], "boxes": [
        {"label": "storefront", "box": [.12, .1, .5, .2]},
        {"label": "trash can", "box": [.63, .4, .21, .45]}]})
    page.click("#sampleStreet")
    expect(page.locator("#sampleInfo")).to_be_visible()
    expect(panel).to_be_hidden()


def check(page, html):
    errors, downloads = [], []

    def local(route):
        url = urlsplit(route.request.url)
        if route.request.method != "GET" or url.netloc != "localhost" or url.query:
            errors.append("Unexpected request "+url.netloc)
            return route.abort()
        if html:
            if url.path == "/":
                return route.fulfill(path=html)
            errors.append("Unexpected bundled resource "+url.path)
            return route.abort()
        if url.path == "/mobile-detector.mjs":
            return route.fulfill(content_type="text/javascript", body="""
                window.comparisonEvents=[]
                function model(name){
                  comparisonEvents.push(name)
                  return {lastFocus:{scanned:0,reason:'none'},detect(){return [
                    {label:'storefront',score:.98,box:[.1,.05,.5,.5]},
                    name==='mobile'
                      ? {label:'trash can',score:.9,box:[.635,.1,.1,.2]}
                      : {label:'traffic cone',score:.9,box:[.21,.25,.16,.65]}
                  ]},
                    dispose(){comparisonEvents.push('close')}}
                }
                export const loadCompactDetector=()=>model('compact')
                export const loadAdaptiveDetector=()=>model('adaptive')
                export const loadMobileDetector=()=>model('mobile')
            """)
        if url.path == "/vision.js":
            return route.fulfill(body=VISION, content_type="text/javascript")
        serve(route)

    page.set_default_timeout(15000)
    page.route("**/*", local)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("download", lambda item: downloads.append(item.suggested_filename))
    page.goto("http://localhost/")
    page.click("#capture")
    manual(page, not html)
    if not html:
        proposals(page)
    assert len(downloads) == (1 if html else 2)
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0
    assert page.evaluate("indexedDB.databases()") == []
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", type=Path)
    args = parser.parse_args()
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            check(browser.new_page(viewport={"width": 320, "height": 760}, has_touch=True,
                                   reduced_motion="reduce", offline=True, service_workers="block"), args.html)
            print("Local photo annotation checks passed.")
        finally:
            browser.close()
