"""Synthetic XR translation bias through real WebGL and app integration."""
import os

from playwright.sync_api import expect, sync_playwright

from browser_smoke import serve
from cone_motion_xr_smoke import BASE, STREET, XR_DEVICE


def check(page):
    page.route("**/*", serve)
    page.route("http://localhost/live-detector.mjs",
               lambda route: route.fulfill(body=BASE, content_type="text/javascript"))
    page.route("http://localhost/mobile-detector.mjs",
               lambda route: route.fulfill(body=STREET, content_type="text/javascript"))
    page.add_init_script(XR_DEVICE)
    page.goto("http://localhost/")
    page.click("#auto")
    page.check("#streetLive")
    page.select_option("#streetLiveMode", "street15")
    page.click("#autoXR")
    page.wait_for_function("testXR.ready")
    status = page.locator("#xrAutoStatus")
    rows = page.locator("#xrList li")
    expect(status).to_contain_text("Cone test")

    # Fixed camera texture, depth and detections; only the reported camera
    # translation is biased. The entrance and storefront are 1.2 m apart.
    page.evaluate("""testXR.boxes=[
        {label:'entrance',score:.95,box:[.14,.24,.12,.18]},
        {label:'storefront',score:.94,box:[.74,.24,.12,.18]},
        {label:'trash can',score:.93,box:[.44,.52,.12,.12]}
    ]""")
    for _ in range(6):
        page.evaluate("testXR.step()")
        page.wait_for_timeout(80)
    expect(rows).to_have_count(3)
    ids = rows.evaluate_all("els=>els.map(el=>el.textContent.split('.')[0])")
    expect(rows.locator("button")).to_have_count(2)

    page.evaluate("testXR.step({x:.10})")
    expect(status).to_contain_text("Düzeltme bekleniyor")
    expect(rows.locator("button")).to_have_count(0)
    page.evaluate("testXR.step({x:.10})")
    expect(status).to_contain_text("Konum sapması düzeltme tahmini 10 cm")
    for _ in range(2):
        page.evaluate("testXR.step({x:.10})")
        page.wait_for_timeout(80)
    expect(rows).to_have_count(3)
    assert rows.evaluate_all("els=>els.map(el=>el.textContent.split('.')[0])") == ids
    expect(rows.filter(has_text="Son görülen konum")).to_have_count(0)
    page.evaluate("testXR.reset()")
    expect(rows).to_have_count(0)
    expect(status).not_to_contain_text("düzeltme tahmini 10 cm")
    page.click("#xrExit")
    page.wait_for_function("testXR.ended && testXR.streetClosed")
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0


if __name__ == "__main__":
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        errors = []
        try:
            page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
            page.on("pageerror", lambda error: errors.append(str(error)))
            check(page)
            assert not errors, errors
            print("XR correction, hold, identity preservation and reset passed.")
        finally:
            browser.close()
