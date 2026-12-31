"""Resolve a geometric near-tie using the real WebGL-to-2D camera path.

The device, two-colour test texture, depth and detector boxes are synthetic.
The shader, canvas readback, appearance summaries and map are production code.
"""
import os
from playwright.sync_api import sync_playwright, expect
from browser_smoke import serve
from cone_motion_xr_smoke import BASE, STREET, XR_DEVICE

STEP = """({x,targets})=>{
  // At y=.35, the camera test image is red on the left, yellow on the right.
  testXR.boxes=targets.map(worldX=>({
    label:'traffic cone',score:.95,box:[.5+(worldX-x)/2-.05,.29,.1,.12]
  }))
  testXR.step({x,depth:2})
}"""


def step(page, x, *targets):
    page.evaluate(STEP, {"x": x, "targets": targets})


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
    expect(status).to_contain_text("Cone test")
    rows = page.locator("#xrList li")
    last = rows.filter(has_text="Son görülen konum")
    for side, number in [(1, 25), (-1, 26)]:
        page.evaluate("testXR.reset()")
        step(page, 0, -.16, .16)
        expect(rows).to_have_count(2)
        step(page, 0, .16, -.16)
        expect(status).to_contain_text("2 konum ölçümü")
        step(page, 0)
        expect(last).to_have_count(2)
        # Move the camera. A red or yellow midpoint is near both old slots.
        step(page, side*.16, 0)
        expect(status).to_contain_text("1 koni görünüm yardımıyla eşleşti")
        expect(rows).to_have_count(2)
        expect(last).to_have_count(1)
        expect(last).to_contain_text(str(51-number)+". Koni")
        expect(rows.nth(number-25)).not_to_contain_text("Son görülen konum")

    # Both old locations now have the same hue. A single ambiguous observation
    # must not refresh either one, including after a recycled slot number.
    page.evaluate("testXR.reset()")
    step(page, .4, -.16, .16)
    expect(rows).to_have_count(2)
    step(page, .4, .16, -.16)
    step(page, .16, 0)
    expect(last).to_have_count(2)
    expect(status).not_to_contain_text("görünüm yardımıyla")
    # A 10 cm near face, first from the left, then head-on and from
    # the right. The raw surface distance changes but the axis is fixed.
    page.evaluate("testXR.reset()")
    for index, position in enumerate([-.6, 0, .6]):
        page.evaluate("""x=>{
          testXR.boxes=[{label:'traffic cone',score:.96,box:[.42-x/2,.43,.16,.14]}]
          testXR.step({x,depth:2*(1-.10/Math.hypot(x,2))})
        }""", position)
        expect(rows).to_have_count(1)
        expect(rows).to_contain_text("25. Koni")
        if index < 2:
            expect(rows).not_to_contain_text("Merkez tahmini")
    expect(status).to_contain_text("1 koni merkezi farklı açılardan tahmin edildi")
    expect(rows).to_contain_text("Merkez tahmini")
    expect(rows).to_contain_text("2,1 m")
    step(page, .6)
    expect(last).to_have_count(1)
    expect(last).to_contain_text("Merkez tahmini")
    page.click("#xrExit")
    page.wait_for_function("testXR.ended && testXR.streetClosed")
    expect(rows).to_have_count(0)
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
            print("WebGL colour, near-tie in both directions, ambiguity, reset and multi-view center passed.")
        finally:
            browser.close()
