"""Offline XR integration with real WebGL readback and synthetic phone motion.

The device, depth and detector predictions are test doubles. The map,
projection, detector orchestration, manual marking and overlay are unmodified.
This checks identity handling, not actual phone performance or cone accuracy.
"""
import os
import re

from playwright.sync_api import expect, sync_playwright

from browser_smoke import serve
from recognition_xr_smoke import XR_DEVICE

BASE = """
export async function loadDetector(){
  return {name:'Base', detect:()=>[], dispose:()=>{testXR.baseClosed=true}}
}
"""

STREET = """
export async function loadStreet15Detector(){
  return {
    name:'Cone test',
    async detect(canvas, options){
      if (canvas.width!==320 || canvas.height!==640 || options.photo || options.focus)
        throw Error('Expected a single full XR frame')
      const observations=testXR.boxes
      if (testXR.hold)await new Promise(resolve=>testXR.resume=resolve)
      return observations
    },
    dispose(){testXR.streetClosed=true}
  }
}
"""

# Project independent, known world points into the fixture's moving camera.
# Axial depth = 2 m, horizontal focal length = 1 normalised image width.
# Input order also sets score order so the higher score alternates sides.
MOVE = """({x,targets,hold,hit,depth,width})=>{
  testXR.boxes=targets.map((worldX,i)=>{
    const u=.5+(worldX-x)/2
    return {label:'traffic cone',score:.95-.04*i,box:[u-width/2,.44,width,.12]}
  })
  testXR.hold=hold
  testXR.step({x,hit,depth})
}"""


def move(page, x, *targets, hold=False, hit=False, depth=2, width=.10):
    page.evaluate(MOVE, dict(x=x, targets=targets, hold=hold, hit=hit, depth=depth, width=width))


def check(page):
    page.set_default_timeout(15000)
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
    expect(page.locator("#xrAutoStatus")).to_contain_text("Cone test")

    rows = page.locator("#xrList li")
    first = rows.filter(has_text=re.compile(r"^25\. Koni"))
    second = rows.filter(has_text=re.compile(r"^26\. Koni"))
    old = rows.filter(has_text="Son görülen konum")
    manual = rows.filter(has_text=re.compile(r"^1\. Koni"))

    # Two independent observations of A, with the phone shifting to its right.
    move(page, 0, 0)
    expect(rows).to_have_count(1)
    expect(first).to_contain_text("2,0 m")
    move(page, .68, 0)
    expect(first).to_contain_text("2,1 m")
    expect(first).to_contain_text("Saat 11")

    # Twice sampling a background surface along the same ray is not
    # evidence of a second cone. Keep the last good measurement visibly old.
    for _ in range(2):
        move(page, 0, 0, depth=3.1)
        expect(rows).to_have_count(1)
        expect(first).to_contain_text("Son görülen konum")
        expect(first).to_contain_text("2,0 m")
    move(page, 0, 0)
    expect(old).to_have_count(0)
    expect(rows).to_have_count(1)

    # A delayed detector result belongs to the pose in which it was captured.
    # Move the phone back before delivery, without borrowing the new depth.
    page.evaluate("testXR.reset()")
    expect(rows).to_have_count(0)
    move(page, .68, 0, hold=True)
    page.wait_for_function("!!testXR.resume")
    page.evaluate("testXR.step({x:0,depth:4});testXR.release()")
    expect(rows).to_have_count(1)
    expect(first).to_contain_text("2,0 m")
    expect(first).to_contain_text("Saat 12")

    # Invalidate a different capture while the model is still in flight.
    move(page, .2, 0, hold=True)
    page.wait_for_function("!!testXR.resume")
    page.evaluate("testXR.reset();testXR.release()")
    page.evaluate("() => new Promise(resolve=>setTimeout(resolve,0))")
    expect(rows).to_have_count(0)

    # Two cones 36 cm apart, physically stationary, then a brief miss of A.
    move(page, 0, 0, .36)
    expect(rows).to_have_count(2)
    move(page, .68, .36, 0)
    expect(first).to_contain_text("Saat 11")
    expect(second).to_contain_text("Saat 12")
    move(page, .4, .36)
    expect(old).to_have_count(1)
    expect(first).to_contain_text("Son görülen konum")
    move(page, .18, 0, .36)
    expect(old).to_have_count(0)
    expect(rows).to_have_count(2)
    # No depth means no new location, even if detections are present.
    move(page, 0, 0, .36, depth=None)
    expect(old).to_have_count(2)
    move(page, .68, .36, 0)
    expect(old).to_have_count(0)
    expect(first).to_contain_text("Saat 11")
    expect(second).to_contain_text("Saat 12")
    expect(rows).to_have_count(2)

    # Dwell on A. Its manual mark replaces exactly one automatic mark in
    # the overlay. Neither another detection nor a second click duplicates it.
    move(page, 0, 0, .36, hit=True)
    page.evaluate("for(let i=0;i<3;i++)testXR.step({hit:true,ms:40})")
    page.select_option("#xrLabel", "3")
    page.click("#xrPin")
    expect(manual).to_have_count(1)
    expect(first).to_have_count(0)
    expect(second).to_have_count(1)
    expect(rows).to_have_count(2)
    expect(page.locator("#xrCount")).to_contain_text("2 işaret")
    page.click("#xrPin")
    expect(page.locator("#xrNotice")).to_contain_text("zaten var")
    move(page, .68, .36, 0)
    expect(manual).to_contain_text("Saat 11")
    expect(second).to_contain_text("Saat 12")
    expect(rows).to_have_count(2)
    page.click("#xrUndo")
    expect(manual).to_have_count(0)
    expect(first).to_contain_text("Saat 11")
    expect(second).to_contain_text("Saat 12")
    expect(rows).to_have_count(2)
    expect(rows.locator("button")).to_have_count(0)

    # One box overlaps a stronger proposal by IoU 0.54 and their centres
    # differ by 12 cm. A third box belongs to the neighbouring cone.
    page.evaluate("testXR.reset()")
    move(page, 0, 0, .36, .12, width=.20)
    expect(rows).to_have_count(2)
    move(page, .68, .36, 0, .12, width=.20)
    expect(first).to_contain_text("Saat 11")
    expect(second).to_contain_text("Saat 12")
    expect(rows).to_have_count(2)
    expect(old).to_have_count(0)

    page.click("#xrExit")
    page.wait_for_function("testXR.ended && testXR.released && testXR.baseClosed && testXR.streetClosed")
    expect(rows).to_have_count(0)
    expect(page.locator("#route strong")).to_have_count(0)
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
            print("Moving XR cone pair, delayed captures, reset, manual pin and undo passed.")
        finally:
            browser.close()
