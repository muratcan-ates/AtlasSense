"""Step through the real semantic tracker in the offline two-cone example."""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve


def check(page, html):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""window.requestCount=0
        if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
          window.requestCount++
          throw Error('Camera must stay closed')
        }""")
    if not html:
        page.route("**/*", serve)
    page.goto(html.resolve().as_uri() if html else "http://localhost/")
    page.click("#auto")
    toggle = page.locator("#pairToggle")
    status = page.locator("#pairStatus")
    forward = page.locator("#pairNext")
    prev = page.locator("#pairPrev")
    toggle.focus()
    page.keyboard.press("Enter")
    expect(toggle).to_have_attribute("aria-expanded", "true")
    expect(prev).to_be_disabled()
    expect(page.locator("#scanPosition")).to_be_hidden()
    page.keyboard.press("Tab")
    expect(forward).to_be_focused()
    for i, ids in enumerate([["25"], ["25"], ["25","26"], ["25","26"], ["25"], ["25","26"], ["25","26"]]):
        if i:
            page.keyboard.press("Space")
        expect(status).to_contain_text(f"Adım {i+1} / 7.")
        assert page.locator("#scanList li i span").all_inner_texts() == ids
        if i == 1:
            expect(status).to_contain_text("bir ölçüm daha")
        if i == 2:
            details = page.locator("#scanList li .sub")
            expect(details.nth(0)).to_contain_text("Telefonun 5 cm solunda")
            expect(details.nth(1)).to_contain_text("Telefonun 31 cm sağında")
        if i == 4:
            expect(status).to_contain_text("26 numaralı koni bu karede algılanmadı")
        if i == 5:
            expect(status).to_contain_text("aynı numarayla geri geldi")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    expect(forward).to_have_text("Başa dön")
    page.keyboard.press("Enter")
    expect(status).to_contain_text("Adım 1 / 7.")
    forward.click()
    prev.click()
    expect(forward).to_be_focused()
    layer = page.locator("#scanFilters button[data-layer='1']")
    layer.click()
    expect(status).to_contain_text("İşaretler gizlendi")
    expect(page.locator("#scanList li i")).to_have_count(0)
    layer.click()

    lab = page.locator("#coneLabToggle")
    panel = page.locator("#coneLabPanel")
    expect(panel).to_be_hidden()
    forward.focus()
    page.keyboard.press("Tab")
    expect(lab).to_be_focused()
    page.keyboard.press("Space")
    expect(panel).to_be_visible()
    expect(prev).to_be_disabled()
    page.keyboard.press("Shift+Tab")
    expect(forward).to_be_focused()
    for i, count in enumerate([3, 2, 3, 1, 2, 2, 3]):
        if i:
            page.keyboard.press("Enter")
        expect(status).to_contain_text(f"Adım {i+1} / 7.")
        expect(status).to_contain_text(f"{count} kutu, haritada 2 koni")
        expect(page.locator("#coneLabBoxes span")).to_have_count(count)
        expect(page.locator("#coneLabMarkers span")).to_have_text(["25", "26"])
        expect(page.locator("#coneLabPhone span")).to_have_count(1)
        rows = page.locator("#coneLabPositions li")
        expect(rows).to_have_count(2)
        expect(rows.first).to_contain_text("Haritada 18 cm solda")
        expect(rows.last).to_contain_text("Haritada 18 cm sağda")
        if i in (0, 6):
            expect(rows.last).to_contain_text("Telefona göre 56 cm sağda")
        if i == 3:
            expect(rows.first).to_contain_text("Son konum")
            expect(rows.first).not_to_contain_text("Telefona göre")
            expect(rows.last).to_contain_text("Telefona göre 20 cm solda")
            expect(page.locator("#coneLabMarkers .past")).to_have_text("25")
            expect(page.locator("#scanList li i span")).to_have_text(["26"])
        else:
            expect(page.locator("#coneLabMarkers .past")).to_have_count(0)
            expect(page.locator("#scanList li i span")).to_have_text(["25", "26"])
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    forward.click()
    expect(status).to_contain_text("Adım 1 / 7.")
    layer.click()
    expect(panel).to_be_hidden()
    expect(status).to_contain_text("İşaretler gizlendi")
    layer.click()
    expect(panel).to_be_visible()
    lab.uncheck()
    expect(status).to_contain_text("Yalnızca soldaki algılandı")
    expect(panel).to_be_hidden()
    lab.check()
    toggle.click()
    expect(lab).not_to_be_checked()
    expect(toggle).to_have_attribute("aria-expanded","false")
    expect(page.locator("#scanPosition")).to_be_visible()
    expect(page.locator("#scanList li")).to_have_count(3)
    toggle.click()
    page.click("#sample")
    page.click("#auto")
    expect(page.locator("#pairSteps")).to_be_hidden()
    assert page.evaluate("window.requestCount") == 0
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", type=Path)
    args = parser.parse_args()
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            for width in (320, 1024):
                page = browser.new_page(viewport={"width":width,"height":850}, offline=True, reduced_motion="reduce")
                check(page, args.html)
                page.close()
                print("Two cones, keyboard and no camera request passed at", width)
        finally:
            browser.close()
