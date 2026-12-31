"""Exercise the offline half-orbit illustration with keys and pointer controls."""
from argparse import ArgumentParser
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve


def check(page, html):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""window.requests=0
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
        window.requests++
        throw Error('Camera must stay closed')
      }""")
    if not html:
        page.route("**/*", serve)
    page.goto(html.resolve().as_uri() if html else "http://localhost/")
    page.click("#auto")
    panel = page.locator("#orbit18")
    toggle = panel.locator("summary")
    slider = page.locator("#orbitAngle")
    status = page.locator("#orbitStatus")
    rows = page.locator("#orbitList li")
    forward = page.locator("#orbitNext")
    back = page.locator("#orbitPrev")
    expect(slider).to_be_hidden()
    toggle.focus()
    toggle.press("Enter")
    expect(status).to_contain_text("Adım 1 / 13")
    expect(back).to_be_disabled()
    expect(rows.locator("span")).to_have_text(["12 cm", "12 cm"])
    expect(rows.locator("small")).to_have_text(["Yüzey ölçümü"] * 2)
    page.keyboard.press("Tab")
    expect(slider).to_be_focused()
    for i in range(13):
        if i:
            slider.press("ArrowRight")
        angle = i*15
        expect(slider).to_have_attribute("aria-valuetext", f"{angle} derece")
        expect(page.locator("#orbitView")).to_have_attribute("transform", f"rotate({-angle} 110 160)")
        expect(status).to_contain_text(f"Adım {i+1} / 13")
        expect(page.locator("#orbitPins text")).to_have_text(["25", "26"])
        if i >= 2:
            expect(rows.locator("small")).to_have_text(["Çok açılı merkez tahmini"] * 2)
            expect(rows.locator("span")).to_have_text(["0 cm", "0 cm"])
        if 75 <= angle <= 105:
            expect(status).to_contain_text("Koni 25 örtüldü")
            expect(rows.first).to_contain_text("Son konum")
            expect(page.locator("#orbitPins .past text")).to_have_text(["25"])
        else:
            expect(status).to_contain_text("25 ve 26" if angle < 90 else "26 ve 25")
            expect(page.locator("#orbitPins .past")).to_have_count(0)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    expect(forward).to_have_text("Başa dön")
    forward.click()
    expect(slider).to_have_value("0")
    expect(rows.locator("span")).to_have_text(["12 cm", "12 cm"])
    forward.click()
    back.press("Enter")
    expect(forward).to_be_focused()
    forward.press("Space")
    expect(slider).to_have_value("15")
    toggle.click()
    expect(slider).to_be_hidden()
    toggle.click()
    expect(slider).to_have_value("0")
    page.click("#sample")
    page.click("#auto")
    expect(slider).to_be_hidden()
    assert page.evaluate("window.requests") == 0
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
                print("Cone half-orbit, occlusion, keyboard and no camera request passed at", width)
        finally:
            browser.close()
