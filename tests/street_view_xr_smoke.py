"""Replay synthetic XR street observations through the app's actual WebGL path.

Only the camera adapter, detector outputs, pose and depth are simulated.
No camera permission, network or physical device is required.
"""
import os

from playwright.sync_api import expect, sync_playwright

from browser_smoke import serve
from cone_motion_xr_smoke import BASE, STREET, XR_DEVICE


def step(page, label, x, *xs, depth=2):
    # At v=.35, the left half of the camera texture is red, the right yellow.
    page.evaluate("""({label,x,xs,depth})=>{
        testXR.boxes=xs.map(worldX=>({
            label,score:.93,box:[Math.max(0,.5+(worldX-x)/2-.05),.29,.1,.12]
        }))
        testXR.step({x,depth})
    }""", dict(label=label, x=x, xs=xs, depth=depth))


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
    buttons = rows.locator("button")
    old = rows.filter(has_text="Son görülen konum")
    expect(status).to_contain_text("Cone test")
    for label, name in [("trash can", "Çöp kutusu"), ("entrance", "Giriş"),
                        ("storefront", "Mağaza cephesi")]:
        for direction in [1, -1]:
            page.evaluate("testXR.reset()")
            expect(rows).to_have_count(0)
            for i in range(3):
                step(page, label, 0, *([.16, -.16] if i == 2 else [-.16, .16]))
            expect(rows).to_have_count(2)
            expect(buttons).to_have_count(0 if label == "trash can" else 2)
            page.evaluate("testXR.previous=[...document.querySelectorAll('#xrList button')]")
            step(page, label, 0)
            expect(old).to_have_count(2)
            expect(buttons).to_have_count(0)
            # A measurement halfway between the old pins. Only appearance
            # distinguishes them. Move the camera to change the sampled hue.
            step(page, label, direction*.16, 0)
            if label == "storefront":
                expect(old).to_have_count(2)
                expect(status).to_contain_text("ikinci ölçümü bekliyor")
                step(page, label, direction*.16, 0)
            expect(status).to_contain_text("1 sokak nesnesi görünüm yardımıyla eşleşti")
            expect(old).to_have_count(1)
            preferred = 25 if direction > 0 else 26
            expect(old).to_contain_text(f"{51-preferred}. {name}")
            expect(rows.filter(has_text="Görünüm yardımıyla eşleşti")).to_contain_text(
                f"{preferred}. {name}")
            expect(buttons).to_have_count(0)
            page.evaluate("testXR.previous.forEach(el=>el.click())")
            expect(rows).to_have_count(2)
            step(page, label, 0, -.16, .16, depth=None)
            expect(status).to_contain_text("Uyumlu derinlik yok")
            expect(old).to_have_count(2)
            expect(buttons).to_have_count(0)

        # Both tracks have the same colour. Leave the midpoint unassigned.
        page.evaluate("testXR.reset()")
        for _ in range(3):
            step(page, label, .4, -.16, .16)
        expect(rows).to_have_count(2)
        for _ in range(2):
            step(page, label, .16, 0)
        expect(old).to_have_count(2)
        expect(buttons).to_have_count(0)
        expect(status).not_to_contain_text("görünüm yardımıyla")

    page.evaluate("testXR.reset()")
    for _ in range(2):
        step(page, "entrance", 0, 0)
    expect(buttons).to_have_count(1)
    step(page, "entrance", .9, 0)
    expect(status).to_contain_text("Kadraja tam sığmadı, 3B ölçüm yapılmadı — Giriş")
    expect(old).to_have_count(1)
    expect(buttons).to_have_count(0)
    page.evaluate("""()=>{
        testXR.boxes=[{label:'trash can',box:[.10,.24,.28,.32],score:.99},
                      {label:'trash can',box:[.23,.31,.15,.18],score:.84}]
        testXR.step()
    }""")
    expect(status).to_contain_text("1 yinelenen sokak tespiti birleştirildi")
    expect(rows.filter(has_text="Çöp kutusu")).to_have_count(1)
    page.evaluate("testXR.reset()")
    for _ in range(2):
        page.evaluate("""()=>{
            testXR.boxes=[{label:'entrance',box:[.25,.24,.4,.32],score:.95},
                          {label:'entrance',box:[.34,.24,.4,.32],score:.88}]
            testXR.step()
        }""")
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text("İki tespit, konum belirsiz")
    expect(buttons).to_have_count(0)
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
            print("Three XR street classes, tie resolution, ambiguity, clipping and approval checks passed.")
        finally:
            browser.close()
