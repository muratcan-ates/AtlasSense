"""Offline verification of the reference-supported synthetic drift replay."""
from argparse import ArgumentParser
from pathlib import Path
import os

from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve


def check(page, html):
    errors = []
    requests = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: requests.append(req.url))
    page.add_init_script("""window.requests=0
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
        window.requests++
        throw Error('Camera must stay closed')
      }""")
    if not html:
        page.route("**/*", serve)
    page.goto(html.resolve().as_uri() if html else "http://localhost/")
    page.click("#auto")
    toggle = page.locator("#drift20 summary")
    slider = page.get_by_role("slider", name="Deney adımı", exact=True)
    status = page.locator("#driftStatus")
    back = page.locator("#driftPrev")
    forward = page.locator("#driftNext")
    rows = page.locator("#driftList li")
    expect(slider).to_be_hidden()
    toggle.focus()
    toggle.press("Enter")
    expect(status).to_contain_text("Sabit referans ölçümleri toplanıyor")
    expect(back).to_be_disabled()
    page.keyboard.press("Tab")
    expect(slider).to_be_focused()
    for i in range(19):
        if i:
            slider.press("ArrowRight")
        expect(slider).to_have_attribute("aria-valuetext", f"Adım {i+1} / 19")
        expect(page.locator("#driftValue")).to_have_text(f"Adım {i+1} / 19")
        expect(slider).to_have_accessible_name("Deney adımı")
        expect(status).to_contain_text(f"Adım {i+1} / 19")
        expect(rows.locator("strong")).to_have_text(["25 · Giriş"]+(
            ["26 · Mağaza cephesi"] if i else []))
        raw = max(0,min(32,(i-5)*4))
        expect(page.locator("#driftRaw")).to_have_text(f"{'+' if raw else ''}{raw} cm")
        if i in (12, 13):
            expect(status).to_contain_text("Mağaza tespiti yok")
            expect(status).to_contain_text("referans: 1")
            expect(rows.last).to_contain_text("Son konum")
            # A held correction is shown even while uncertainty grows.
            assert page.locator("#driftCorrected").inner_text() != "0 cm"
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    expect(status).to_contain_text("konum düzeltildi")
    expect(status).to_contain_text("referans: 2")
    expect(page.locator("#driftCorrected")).to_have_text("0 cm")
    expect(page.locator("#driftOffset")).to_have_text("−32 cm")
    expect(rows.filter(has_text="Güncel ölçüm")).to_have_count(2)
    expect(forward).to_have_text("Başa dön")
    forward.click()
    expect(slider).to_have_value("1")
    expect(page.locator("#driftOffset")).to_have_text("0 cm")
    forward.click()
    back.press("Enter")
    expect(forward).to_be_focused()
    forward.press("Space")
    expect(slider).to_have_value("2")
    toggle.click()
    expect(slider).to_be_hidden()
    toggle.click()
    expect(slider).to_have_value("1")
    page.click("#sample")
    page.click("#auto")
    expect(slider).to_be_hidden()
    expect(page.locator("#route strong")).to_have_count(0)
    assert page.evaluate("window.requests") == 0
    assert all(url.startswith(("file:", "http://localhost/")) for url in requests), requests
    assert not errors, errors


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--html", type=Path)
    args = parser.parse_args()
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            for width in [320, 1024]:
                page = browser.new_page(viewport={"width": width, "height": 840},
                                        offline=True, reduced_motion="reduce")
                check(page,args.html)
                page.close()
                print("Drift correction replay, keyboard and offline checks passed at",width)
        finally:
            browser.close()
