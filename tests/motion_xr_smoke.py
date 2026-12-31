"""Exercise the live AR controls with synthetic WebXR frames, without device permissions."""

import os

from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve

# Only the XR APIs and the private XR WebGL context are stubs. The app's map,
# DOM overlay, 2D canvases, projection, pin lifecycle and storage are unchanged.
XR_MOCK = """
(() => {
  const local = new EventTarget(), viewer = new EventTarget()
  const session = new EventTarget()
  let next, handle = 0, clock = 1000
  const mock = window.testXR = {fail:false, ended:false, cancelled:false, depth:false, reads:0}
  const source = {cancel(){ mock.cancelled = true }}
  Object.assign(session, {
    visibilityState:'visible', domOverlayState:{type:'screen'},depthUsage:'cpu-optimized',
    updateRenderState({baseLayer}){this.layer = baseLayer},
    async requestReferenceSpace(type){return {viewer,local}[type]},
    async requestHitTestSource({space}){
      if(space !== viewer)throw Error('Hit tests require the viewer space')
      return source
    },
    requestAnimationFrame(callback){next = callback; return ++handle},
    cancelAnimationFrame(id){if(id === handle)next = null},
    async end(){mock.ended = true; this.dispatchEvent(new Event('end'))}
  })
  Object.defineProperty(navigator,'xr',{value:{
    async isSessionSupported(mode){return mode === 'immersive-ar'},
    async requestSession(mode,options){
      if(mock.fail)throw new DOMException('Test failure','NotSupportedError')
      if(mode !== 'immersive-ar' || options.domOverlay.root.id !== 'xrOverlay')
        throw Error('Expected the live AR overlay')
      return session
    }
  }})
  Object.defineProperty(window,'XRWebGLLayer',{value:class {
    constructor(){this.framebuffer = {}}
  }})
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function(kind,options){
    if(kind === 'webgl' && options?.xrCompatible)
      return {clearColor(){},bindFramebuffer(){},clear(){}}
    return getContext.call(this,kind,options)
  }
  mock.ready = () => !!next
  mock.reset = () => local.dispatchEvent(new Event('reset'))
  // Use one deterministic time source for frame timestamps and the pin's age check.
  mock.begin = () => {performance.now = () => clock}
  mock.advance = ({x=0,away=false,hit=false,ms=40}={}) => {
    const callback = next
    next = null
    const sign = away ? -1 : 1
    const matrix = new Float32Array([sign,0,0,0, 0,1,0,0, 0,0,sign,0, x,0,0,1])
    const projectionMatrix = new Float32Array([2,0,0,0, 0,1,0,0, 0,0,-1.002,-1, 0,0,-.1,0])
    callback(clock += ms,{
      getViewerPose(space){
        if(space !== local)throw Error('Wrong camera reference')
        return {views:[{transform:{matrix},projectionMatrix}]}
      },
      getDepthInformation(){
        if(!mock.depth)return null
        return {width:256,height:192,getDepthInMeters(){mock.reads++;return 2}}
      },
      getHitTestResults(key){
        if(key !== source)throw Error('Wrong hit test source')
        return hit ? [{getPose(space){
          if(space !== local)throw Error('Wrong hit reference')
          return {transform:{position:{x:0,y:0,z:-2}}}
        }}] : []
      }
    })
  }
})()
"""


def check(page):
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    page.add_init_script(XR_MOCK)
    page.goto("http://localhost/")
    page.click("#motion")
    expect(page.locator("#motionPanel")).to_be_visible()
    world = page.inner_text("#pinLocation")
    page.locator("#mf").fill("1")
    expect(page.locator("#pinOffset")).to_contain_text("4,0 m")
    page.locator("#myaw").fill("180")
    expect(page.locator("#pinTitle")).to_contain_text("Kadraj dışında")
    expect(page.locator("#pinOffset")).to_contain_text("Saat 6")
    expect(page.locator("#pinLocation")).to_have_text(world)
    page.click("#motionHome")
    expect(page.locator("#pinTitle")).to_contain_text("Kadrajda")
    expect(page.locator("#pinOffset")).to_contain_text("5,0 m")
    page.click("#motionPlay")
    expect(page.locator("#motionPlay")).to_have_text("Duraklat")
    page.click("#motionPlay")
    page.click("#motionHome")
    for width in (320, 390, 768, 1280, 390):
        page.set_viewport_size({"width":width, "height":844})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    overlay, pin = page.locator("#xrOverlay"), page.locator("#xrPin")
    markers = page.locator("#xrList")

    # A rejected request must leave the user in the ordinary UI, able to retry.
    status = page.locator("#xrStatus")
    initial = status.text_content()
    page.evaluate("testXR.fail = true")
    page.click("#xrStart")
    expect(status).not_to_have_text(initial)
    expect(overlay).to_be_hidden()
    page.evaluate("testXR.fail = false")
    page.click("#xrStart")
    expect(overlay).to_be_visible()
    page.wait_for_function("testXR.ready()")

    page.evaluate("testXR.begin(); testXR.advance({hit:true})")
    expect(pin).to_be_disabled()
    page.evaluate("for(let i=0;i<5;i++)testXR.advance({hit:true})")
    expect(pin).to_be_enabled()
    pin.click()
    expect(markers).to_contain_text("Giriş")
    expect(markers).to_contain_text("2,0 m")

    page.click("#xrCheck")
    expect(page.locator("#xrNotice")).to_contain_text("İki işaret arası 0,00 m")
    # Translate 25 cm right, turn 180 degrees, then look back. No new hits.
    for away in (False, True, False):
        page.evaluate("away => testXR.advance({x:.25,away,ms:250})", away)
        expect(pin).to_be_disabled()
        expect(markers).to_contain_text("Giriş")
        expect(markers).to_contain_text("2,0 m")
        expect(markers).to_contain_text("Kadraj dışında" if away else "Kadrajda")
    page.evaluate("testXR.advance({x:1,ms:250})")
    expect(markers).to_contain_text("2,2 m")
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0

    page.evaluate("testXR.reset()")
    expect(markers).not_to_contain_text("Giriş")
    expect(pin).to_be_disabled()
    # Optional sensor samples must survive a pair of distinct frames only.
    page.evaluate("testXR.depth=true;for(let i=0;i<6;i++)testXR.advance({hit:true,ms:60})")
    expect(page.locator("#xrCount")).to_contain_text("derinlik noktası")
    expect(page.locator("#xrNotice")).to_contain_text("Önceki işaretler silindi")
    assert page.evaluate("testXR.reads") > 0
    page.check("#xrKeep")
    pin.click()
    page.evaluate("testXR.reset()")
    expect(page.locator("#xrCount")).to_contain_text("0 yüzey noktası")
    page.click("#xrExit")
    expect(overlay).to_be_hidden()
    assert page.evaluate("testXR.ended && testXR.cancelled && !testXR.ready()")
    expect(page.locator("#route")).to_contain_text("Giriş")
    assert page.locator("#route li").count()==1
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0
    page.check("#persist")
    expect(page.locator("#privacy")).to_contain_text("Kayıt açık")
    data = page.evaluate("JSON.parse(localStorage.getItem('atlassense.palace.v1'))")
    assert set(data["loci"][0].keys()) == {"name","memo","relative","id","layer"}
    page.uncheck("#persist")
    expect(page.locator("#privacy")).to_contain_text("Cihazdaki kayıt silindi")
    page.click("#sample")
    expect(page.locator("#targets button")).to_have_count(6)
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0


if __name__ == "__main__":
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        session = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
        errors = []
        session.on("pageerror", lambda err: errors.append(str(err)))
        try:
            check(session)
            assert not errors, errors
            print("Browser WebXR checks passed with synthetic frames.")
        finally:
            browser.close()
