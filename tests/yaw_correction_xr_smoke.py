"""Synthetic device pose with real WebGL, semantic mapping and XR overlay.

Detector boxes and depth are supplied, not actual phone measurements.
"""
import os
import re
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
    # Four separate wall anchors at 4 m plus an independent bin.
    page.evaluate("""testXR.boxes=[
        {label:'entrance',score:.99,box:[.085,.24,.09,.18]},
        {label:'storefront',score:.97,box:[.33,.24,.09,.18]},
        {label:'entrance',score:.95,box:[.58,.24,.09,.18]},
        {label:'storefront',score:.93,box:[.825,.24,.09,.18]},
        {label:'trash can',score:.92,box:[.455,.52,.09,.12]}
    ]""")

    def step(count=1, yaw=0, x=0):
        for _ in range(count):
            page.evaluate("({yaw,x})=>testXR.step({depth:4,yaw,x})", dict(yaw=yaw, x=x))
            # Allow the actual readback and detector promise to complete.
            page.wait_for_timeout(100)

    step(6)
    expect(rows).to_have_count(5)
    expect(rows.locator("button")).to_have_count(4)
    ids = rows.evaluate_all("els=>els.map(el=>el.textContent.split('.')[0])")
    # Only the reported pose rotates 2.5°. No physical camera/scene change.
    bias = 2.5 * 3.141592653589793 / 180
    step(1, bias)
    expect(status).to_contain_text("Düzeltme bekleniyor")
    expect(rows.locator("button")).to_have_count(0)
    step(5, bias)
    expect(status).to_contain_text(re.compile(r"Yatay yön düzeltme tahmini -2,[45]°"))
    expect(rows).to_have_count(5)
    expect(rows.filter(has_text="Son görülen konum")).to_have_count(0)
    assert rows.evaluate_all("els=>els.map(el=>el.textContent.split('.')[0])") == ids
    expect(rows.locator("button")).to_have_count(4)
    page.evaluate("""testXR.oldApproval=[...document.querySelectorAll('#xrList li')]
        .find(el=>el.textContent.includes('Giriş')).querySelector('button')""")
    # One entrance changes position while 3 remain fixed. The original
    # entrance must not be silently re-approved or duplicated.
    page.evaluate("testXR.boxes[0].box[0]-=.065")
    step(6, bias)
    expect(status).to_contain_text("1 değişmiş olabilecek referans düzeltme dışında")
    expect(rows).to_have_count(5)
    expect(rows.filter(has_text="Referans değişimi şüphesi")).to_have_count(1)
    expect(rows.filter(has_text="Referans değişimi şüphesi").locator("button")).to_have_count(0)
    expect(rows.filter(has_text="Çöp kutusu")).not_to_contain_text("Son görülen konum")
    expect(rows.locator("button")).to_have_count(3)
    # A previously rendered approval callback cannot save a reference that
    # is no longer eligible (or has been replaced since that capture).
    page.evaluate("testXR.oldApproval.click()")
    expect(rows).to_have_count(5)
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0
    page.evaluate("testXR.reset()")
    expect(rows).to_have_count(0)
    expect(status).not_to_contain_text("referans düzeltme dışında")
    page.click("#xrExit")
    page.wait_for_function("testXR.ended && testXR.streetClosed")
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0


if __name__ == "__main__":
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        errors = []
        try:
            page = browser.new_page(viewport={"width":390,"height":844}, reduced_motion="reduce")
            page.on("pageerror", lambda error: errors.append(str(error)))
            check(page)
            assert not errors, errors
            print("XR heading correction, reference exclusion, approval and reset passed.")
        finally:
            browser.close()
