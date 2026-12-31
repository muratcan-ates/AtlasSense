"""Replay a moving camera over two bins and two landmarks without device access."""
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
    toggle = page.locator("#walk19 summary")
    slider = page.get_by_role("slider", name="Yatay kayma", exact=True)
    rows = page.locator("#walkList li")
    status = page.locator("#walkStatus")
    forward = page.locator("#walkNext")
    back = page.locator("#walkPrev")
    expect(slider).to_be_hidden()
    toggle.focus()
    toggle.press("Enter")
    expect(status).to_contain_text("ikinci ölçüm bekleniyor")
    expect(back).to_be_disabled()
    page.keyboard.press("Tab")
    expect(slider).to_be_focused()
    names = ["25 · Çöp kutusu", "26 · Çöp kutusu", "27 · Giriş", "28 · Mağaza cephesi"]
    for i in range(9):
        if i:
            slider.press("ArrowRight")
        cm = 30 * i - 120
        reading = f"{abs(cm)} cm sol" if cm < 0 else f"{cm} cm sağ" if cm else "Orta"
        expect(slider).to_have_attribute("aria-valuetext", reading)
        expect(page.locator("#walkValue")).to_have_text(reading)
        expect(status).to_contain_text(f"Adım {i+1} / 9")
        expect(rows.locator("strong")).to_have_text(names if i else names[:3])
        expect(rows.first).to_contain_text("Değişken")
        expect(rows.last).to_contain_text("Sabit adayı")
        missing = ["25", "28"] if i in (3, 4) else ["28"] if i == 5 else []
        expect(page.locator("#walkPins .past text")).to_have_text(missing)
        expect(rows.filter(has_text="Son konum")).to_have_count(len(missing))
        if i == 2:
            expect(status).to_contain_text("5 tespitten 4 işaret")
        elif i == 5:
            expect(status).to_contain_text("Çöp kutusu 25 aynı numarayla döndü")
            expect(status).to_contain_text("ikinci ölçüm bekleniyor")
        elif i == 6:
            expect(status).to_contain_text("Mağaza cephesi 28 aynı numarayla döndü")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    expect(forward).to_have_text("Başa dön")
    forward.click()
    expect(slider).to_have_value("-120")
    forward.click()
    back.press("Enter")
    expect(forward).to_be_focused()
    forward.press("Space")
    expect(slider).to_have_value("-90")
    toggle.click()
    expect(slider).to_be_hidden()
    toggle.click()
    expect(slider).to_have_value("-120")
    page.click("#sample")
    page.click("#auto")
    expect(slider).to_be_hidden()
    expect(page.locator("#route strong")).to_have_count(0)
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
                print("Street walk, merge, return, keyboard and offline checks passed at", width)
        finally:
            browser.close()
