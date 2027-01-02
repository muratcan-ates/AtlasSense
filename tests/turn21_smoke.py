"""Verify switched synthetic heading/reference replay, keyboard and offline operation."""
from argparse import ArgumentParser
from pathlib import Path
import os

from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve


def check(page, html):
    errors, requests = [], []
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
    toggle = page.locator("#turn21 summary")
    slider = page.get_by_role("slider", name="Açı deneyi adımı", exact=True)
    mode = page.get_by_label("Sabit referans senaryosu")
    status = page.locator("#turnStatus")
    back = page.locator("#turnPrev")
    forward = page.locator("#turnNext")
    rows = page.locator("#turnRefList li")
    expect(slider).to_be_hidden()
    toggle.focus()
    toggle.press("Enter")
    expect(status).to_contain_text("Başlangıç referans ölçümleri toplanıyor")
    expect(back).to_be_disabled()
    page.keyboard.press("Tab")
    expect(mode).to_be_focused()
    page.keyboard.press("Tab")
    expect(slider).to_be_focused()
    for i in range(24):
        if i:
            slider.press("ArrowRight")
        expect(slider).to_have_attribute("aria-valuetext", f"Adım {i+1} / 24")
        expect(page.locator("#turnValue")).to_have_text(f"Adım {i+1} / 24")
        expect(slider).to_have_accessible_name("Açı deneyi adımı")
        expect(status).to_contain_text(f"Adım {i+1} / 24")
        expect(rows.locator("strong")).to_have_text(
            ["A · Giriş", "B · Mağaza", "C · Giriş", "D · Mağaza"])
        expect(rows.filter(has_text="25 cm yer değiştirdi")).to_have_count(1 if i >= 12 else 0)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    expect(page.locator("#turnBefore")).to_have_text("+5,8°")
    expect(page.locator("#turnRejected")).to_have_text("1")
    expect(page.locator("#turnSupport")).to_have_text("3")
    expect(status).to_contain_text("Karantinaya alınan: 1")
    expect(status).to_contain_text("yön düzeltildi")
    err = float(page.locator("#turnAfter").inner_text().replace("°", "").replace("−", "-").replace(",", "."))
    assert abs(err) < .6, err
    expect(forward).to_have_text("Başa dön")
    forward.click()
    expect(slider).to_have_value("1")
    expect(page.locator("#turnRejected")).to_have_text("0")

    mode.select_option("three")
    expect(slider).to_have_value("1")
    expect(rows).to_have_count(3)
    slider.press("End")
    expect(slider).to_have_value("24")
    expect(rows.filter(has_text="25 cm yer değiştirdi")).to_have_count(1)
    expect(status).to_contain_text("Yeni konum ölçümü bekletiliyor")
    expect(page.locator("#turnRejected")).to_have_text("0")
    err = float(page.locator("#turnAfter").inner_text().replace("°", "").replace("−", "-").replace(",", "."))
    assert abs(err) > .8, err
    slider.press("Home")
    expect(back).to_be_disabled()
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
                check(page, args.html)
                page.close()
                print("Heading correction replay, keyboard and offline checks passed at", width)
        finally:
            browser.close()
