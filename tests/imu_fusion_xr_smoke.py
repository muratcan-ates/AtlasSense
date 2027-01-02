"""Real browser/WebGL with synthetic XR pose, depth, detector and IMU events."""
import os
from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve
from cone_motion_xr_smoke import BASE, STREET, XR_DEVICE

SENSOR = """
(() => {
  const orientation=new EventTarget()
  Object.assign(orientation,{angle:0,type:'portrait-primary'})
  Object.defineProperty(screen,'orientation',{value:orientation})
  const counters=window.testIMU={requests:0,listeners:0,physicalPitch:0}
  Object.defineProperty(window,'DeviceMotionEvent',{value:class{
    static async requestPermission(){counters.requests++;return 'granted'}
  }})
  const add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window)
  window.addEventListener=(kind,...rest)=>{if(kind==='devicemotion')counters.listeners++;return add(kind,...rest)}
  window.removeEventListener=(kind,...rest)=>{if(kind==='devicemotion')counters.listeners--;return remove(kind,...rest)}
  counters.emit=time=>{
    const event=new Event('devicemotion'),p=counters.physicalPitch
    const values={timeStamp:time,accelerationIncludingGravity:{x:0,y:9.81*Math.cos(p),z:-9.81*Math.sin(p)},
      acceleration:{x:0,y:0,z:0},rotationRate:{alpha:0,beta:0,gamma:0}}
    for(const [k,v] of Object.entries(values))Object.defineProperty(event,k,{value:v})
    window.dispatchEvent(event)
  }
})();
"""

def check(page):
    page.route("**/*",serve)
    page.route("http://localhost/live-detector.mjs",lambda r:r.fulfill(body=BASE,content_type="text/javascript"))
    page.route("http://localhost/mobile-detector.mjs",lambda r:r.fulfill(body=STREET,content_type="text/javascript"))
    page.add_init_script(XR_DEVICE)
    page.add_init_script(SENSOR)
    page.goto("http://localhost/")
    page.click("#auto")
    expect(page.locator("#imuEnable")).to_have_attribute("aria-pressed","false")
    assert page.evaluate("testIMU.requests===0 && testIMU.listeners===0")
    page.click("#imuEnable")
    expect(page.locator("#imuEnable")).to_have_attribute("aria-pressed","true")
    assert page.evaluate("testIMU.requests===1 && testIMU.listeners===0")
    page.check("#streetLive")
    page.select_option("#streetLiveMode","street15")
    page.click("#autoXR")
    page.wait_for_function("testXR.ready && testIMU.listeners===1")
    expect(page.locator("#xrAutoStatus")).to_contain_text("Cone test")
    page.evaluate("testXR.boxes=[];testXR.beforeFrame=t=>[t-166,t-83,t].forEach(v=>testIMU.emit(v))")

    def step(count,pitch=0,roll=0,physical=0,ms=250,depth=4):
        for _ in range(count):
            page.evaluate("""({pitch,roll,physical,ms,depth})=>{
              testIMU.physicalPitch=physical;testXR.step({depth,pitch,roll,ms})
            }""",dict(pitch=pitch,roll=roll,physical=physical,ms=ms,depth=depth))
            page.wait_for_timeout(100)
    # Two independently stationary physical inclinations verify device axes.
    step(3,depth=None)
    step(3,pitch=.28,physical=.28,depth=None)
    expect(page.locator("#xrImuStatus")).to_contain_text("ölçümü hazır")
    step(3,depth=None)
    page.evaluate("""testXR.boxes=[
        {label:'entrance',score:.99,box:[.08,.28,.10,.14]},
        {label:'storefront',score:.97,box:[.32,.48,.10,.14]},
        {label:'entrance',score:.95,box:[.57,.18,.10,.14]},
        {label:'storefront',score:.93,box:[.82,.40,.10,.14]},
        {label:'trash can',score:.92,box:[.45,.70,.10,.14]}
    ]""")
    # Three independent IMU events per XR frame. Depth/box analysis runs
    # at the lower 250 ms camera cadence.
    step(6)
    rows=page.locator("#xrList li")
    expect(rows).to_have_count(5)
    ids=rows.evaluate_all("els=>els.map(el=>el.textContent.split('.')[0])")
    # Inject a pose-only error: real camera and physical phone remain still.
    step(5,pitch=.037,roll=-.025)
    expect(page.locator("#xrAutoStatus")).to_contain_text("Yerçekimi doğrulamalı 3B dönüş")
    expect(page.locator("#xrAutoStatus")).to_contain_text("Eğim -2,1°")
    expect(page.locator("#xrAutoStatus")).to_contain_text("Yatış 1,4°")
    expect(rows).to_have_count(5)
    expect(rows.filter(has_text="Son görülen konum")).to_have_count(0)
    assert rows.evaluate_all("els=>els.map(el=>el.textContent.split('.')[0])")==ids
    # Losing fresh samples must not silently revert the prior 3-axis frame.
    page.evaluate("testXR.beforeFrame=null")
    step(3,pitch=.037,roll=-.025)
    expect(page.locator("#xrAutoStatus")).to_contain_text("Güvenilir sensör ölçümü bekleniyor")
    expect(rows.locator("button")).to_have_count(0)
    page.evaluate("testXR.reset()")
    expect(rows).to_have_count(0)
    page.click("#xrExit")
    page.wait_for_function("testXR.ended && testIMU.listeners===0")
    assert page.evaluate("testIMU.requests===1 && localStorage.length+sessionStorage.length===0")

if __name__=="__main__":
    with sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv("CHROMIUM"),
            args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"])
        try:
            page=browser.new_page(viewport={"width":390,"height":844},reduced_motion="reduce")
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            check(page)
            assert not errors,errors
            print("XR IMU permission, two-pose calibration, three-axis correction, loss and teardown passed.")
        finally:browser.close()
