"""Opt-in offline test of the XR camera pass with a real software WebGL shader.

Only the XR device and detector predictions are simulated. The synthetic cone
exercises the map's label rules and does not imply support in a real model.
"""

import os

from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve

# This fixture needs a real WebGL context and per-frame depth, unlike the
# manual UI smoke test. It serves no external pages, code, models or images.
XR_DEVICE = """
(() => {
  let tick, clock=1000
  const local=new EventTarget(), viewer=new EventTarget(), session=new EventTarget()
  const device=window.testXR={
    ready:false, captures:[], released:false, ended:false,
    reset(){local.dispatchEvent(new Event('reset'))},
    release(){this.resume();this.resume=null},
    step({x=0,depth=2,ms=250,hit=false,yaw=0,pitch=0,roll=0}={}){
      const cb=tick
      tick=null
      const c=Math.cos(yaw),s=Math.sin(yaw),p=Math.cos(pitch),q=Math.sin(pitch)
      const r=Math.cos(roll),t=Math.sin(roll)
      const m=new Float32Array([c*r+s*q*t,p*t,-s*r+c*q*t,0,
        -c*t+s*q*r,p*r,s*t+c*q*r,0,s*p,-q,c*p,0,x,0,0,1])
      const projectionMatrix=new Float32Array([2,0,0,0, 0,1,0,0, 0,0,-1.002,-1, 0,0,-.1,0])
      const view={transform:{matrix:m},projectionMatrix,camera:{width:640,height:1280}}
      let active=true
      clock+=ms
      device.beforeFrame?.(clock)
      cb(clock,{
        getViewerPose(space){return space===local?{views:[view]}:null},
        getDepthInformation(current){
          if(current!==view || depth===null)return null
          return {width:160,height:320,getDepthInMeters(){
            if(!active)throw Error('XR depth must be consumed during capture')
            return depth
          }}
        },
        getHitTestResults(){return hit?[{
          getPose:()=>({transform:{position:{x:0,y:0,z:-2}}})
        }]:[]}
      })
      active=false
    }
  }
  Object.assign(session,{
    enabledFeatures:['camera-access','depth-sensing','hit-test','dom-overlay','local'],
    visibilityState:'visible',domOverlayState:{type:'screen'},depthUsage:'cpu-optimized',
    updateRenderState(){},
    async requestReferenceSpace(type){return type==='local'?local:viewer},
    async requestHitTestSource(){return {cancel(){device.released=true}}},
    requestAnimationFrame(fn){tick=fn;device.ready=true;return 1},
    cancelAnimationFrame(){tick=null},
    async end(){device.ended=true;session.dispatchEvent(new Event('end'))}
  })
  Object.defineProperty(navigator,'xr',{value:{
    async isSessionSupported(mode){return mode==='immersive-ar'},
    async requestSession(mode,options){
      if(mode!=='immersive-ar' || !options.optionalFeatures.includes('camera-access'))
        throw Error('Expected opt-in camera access')
      performance.now=()=>clock+(device.lag||0)
      return session
    }
  }})
  // Only bypass the physical-device handshake in the test adapter. The
  // framebuffer, camera texture, shaders and readPixels are real WebGL.
  const context=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(kind,options){
    if(kind!=='webgl' || !options?.xrCompatible)return context.call(this,kind,options)
    const gl=context.call(this,kind,{...options,xrCompatible:false})
    gl.makeXRCompatible=async()=>{}
    return gl
  }
  Object.defineProperty(window,'XRWebGLLayer',{value:class{constructor(){this.framebuffer=null}}})
  Object.defineProperty(window,'XRWebGLBinding',{value:class{
    constructor(session,gl){
      this.texture=gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D,this.texture)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      // WebGL row zero is at the bottom. The model should receive red at
      // the upper left, yellow at upper right and blue at lower left.
      const data=new Uint8Array(640*1280*4)
      for(let y=0;y<1280;y++)for(let x=0;x<640;x++){
        const i=4*(y*640+x)
        data[i]=y>=640?255:0
        data[i+1]=x>=320?255:0
        data[i+2]=y<640?255:0
        data[i+3]=255
      }
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,640,1280,0,gl.RGBA,gl.UNSIGNED_BYTE,data)
      gl.bindTexture(gl.TEXTURE_2D,null)
    }
    getCameraImage(){return device.noImage?null:this.texture}
  }})
})()
"""

DETECTOR = """
export async function loadDetector(){
  const device=window.testXR
  return {
    name:'Synthetic test',dispose(){device.disposed=true},
    async detect(canvas){
      const context=canvas.getContext('2d'),w=canvas.width,h=canvas.height
      const rgb=(x,y)=>Array.from(context.getImageData(x,y,1,1).data).slice(0,3)
      device.lag=device.nextLag||0
      device.captures.push([w,h,rgb(0,0),rgb(w-1,0),rgb(0,h-1)])
      if(device.hold)await new Promise(resolve=>device.resume=resolve)
      if(device.empty)return []
      if(device.structures)return [
        {label:'entrance',score:.94,box:[.08,.4,.2,.2]},
        {label:'bench',score:.94,box:[.4,.4,.2,.2]},
        {label:'storefront',score:.94,box:[.72,.4,.2,.2]}
      ]
      if(device.narrow)return [{label:'entrance',score:.84,box:[.26,.89,.04,.10]}]
      return [
        {label:'person',score:.96,box:[.08,.4,.2,.2]},
        {label:'traffic cone',score:.92,box:[.4,.4,.2,.2]},
        {label:'stop sign',score:.94,box:[.72,.4,.2,.2]}
      ]
    }
  }
}
"""


def stale_approval(page, markers, status):
    """A missing frame must revoke even a click already waiting on the UI."""
    buttons = markers.locator("button")
    page.evaluate("testXR.structures=true")
    for loss in ("detections", "depth", "image"):
        page.evaluate("testXR.step()")
        expect(status).to_contain_text("ikinci ölçümü bekliyor")
        expect(buttons).to_have_count(0)
        page.evaluate("testXR.step()")
        expect(buttons).to_have_count(3)
        expect(markers).not_to_contain_text("Son görülen konum")
        buttons.nth(1).focus()
        page.evaluate("testXR.previous = [...document.querySelectorAll('#xrList button')]")
        if loss == "image":
            page.evaluate("testXR.noImage=true;testXR.step();testXR.noImage=false")
            expect(status).to_contain_text("Yeni kamera görüntüsü")
        elif loss == "depth":
            # Do not wait until a slow model has returned to revoke the button.
            page.evaluate("testXR.hold=true;testXR.step({depth:null})")
            page.wait_for_function("!!testXR.resume")
        else:
            page.evaluate("testXR.empty=true;testXR.step()")
            expect(status).to_contain_text("0 tespit")
            page.evaluate("testXR.empty=false")
        expect(buttons).to_have_count(0)
        expect(markers.locator("li").filter(has_text="Son görülen konum")).to_have_count(3)
        expect(markers).not_to_contain_text("Kadrajda")
        expect(page.locator("#xrExit")).to_be_focused()
        page.evaluate("testXR.previous.forEach(el=>el.click())")
        expect(page.locator("#xrNotice")).to_contain_text("artık doğrulanamıyor")
        expect(page.locator("#route li")).to_have_count(1)
        if loss == "depth":
            page.evaluate("testXR.hold=false;testXR.release()")
            expect(status).to_contain_text("derinlik yok")
    # Re-observing exactly the old coordinates must not reauthorize old controls.
    page.evaluate("testXR.step()")
    expect(status).to_contain_text("ikinci ölçümü bekliyor")
    expect(buttons).to_have_count(0)
    page.evaluate("testXR.step()")
    expect(buttons).to_have_count(3)
    page.evaluate("testXR.previous.forEach(el=>el.click());testXR.structures=false;testXR.reset()")
    expect(page.locator("#route li")).to_have_count(1)
    expect(markers.locator("li")).to_have_count(0)


def check(page):
    page.set_default_timeout(6500)
    page.route("**/*", serve)
    page.route("http://localhost/live-detector.mjs",
               lambda route: route.fulfill(body=DETECTOR, content_type="text/javascript"))
    page.add_init_script(XR_DEVICE)
    page.goto("http://localhost/")
    page.click("#auto")
    page.click("#autoXR")
    page.wait_for_function("testXR.ready")
    overlay = page.locator("#xrOverlay")
    status = page.locator("#xrAutoStatus")
    markers = page.locator("#xrList")
    expect(overlay).to_be_visible()
    page.evaluate("testXR.nextLag=195;testXR.step()")
    page.wait_for_function("testXR.captures.length === 1")
    assert page.evaluate("testXR.captures[0]") == [
        320, 640, [255, 0, 0], [255, 255, 0], [0, 0, 255]
    ]
    expect(status).to_contain_text("3 konum ölçümü")
    expect(markers).to_contain_text("Yaya")
    expect(markers).to_contain_text("Koni")
    expect(markers).to_contain_text("Sabit adayı")
    expect(markers.locator("li").filter(has_text="Koni")).to_contain_text("2,0 m")

    # A delayed analysis can finish later than the next XR timestamp.
    # Simulate the next callback arriving 185 ms along the XR clock after
    # the previous result was painted at an estimated offset of 195 ms.
    page.evaluate("testXR.lag=0;testXR.nextLag=0;testXR.step({ms:185})")
    expect(markers.locator("li")).to_have_count(3)

    # Only a repeatedly observed landmark can be explicitly confirmed.
    expect(markers.locator("button")).to_have_count(0)
    page.evaluate("testXR.step()")
    expect(markers.locator("button")).to_have_count(1)
    markers.locator("button").click()
    expect(markers).not_to_contain_text("Sabit adayı")
    expect(markers.locator("li")).to_have_count(3)
    expect(page.locator("#xrNotice")).to_contain_text("doğrulandı")

    # Delay the model, then move 1 m and change depth before the result
    # arrives. The 2 m capture must project to sqrt(5), never the new 4 m.
    page.evaluate("testXR.reset();testXR.hold=true;testXR.step()")
    page.wait_for_function("!!testXR.resume")
    page.evaluate("testXR.step({x:1,depth:4});testXR.release()")
    expect(markers.locator("li").filter(has_text="Koni")).to_contain_text("2,2 m")
    assert page.evaluate("testXR.captures.length") == 3

    # A confirmed reset must also discard the result of any in-flight model.
    page.evaluate("testXR.step({x:1})")
    page.wait_for_function("!!testXR.resume")
    page.evaluate("testXR.reset();testXR.hold=false;testXR.release()")
    page.evaluate("() => new Promise(resolve=>setTimeout(resolve,0))")
    expect(markers.locator("li")).to_have_count(0)

    # The first narrow box only schedules depth reads. Confirmation still
    # requires two independently measured observations of the entrance.
    page.evaluate("testXR.narrow=true;testXR.step()")
    expect(status).to_contain_text("0 konum ölçümü")
    expect(markers.locator("li")).to_have_count(0)
    page.evaluate("testXR.step()")
    expect(status).to_contain_text("1 konum ölçümü")
    expect(markers).to_contain_text("Giriş")
    expect(markers.locator("button")).to_have_count(0)
    page.evaluate("testXR.step()")
    expect(markers.locator("button")).to_have_count(1)
    page.evaluate("testXR.narrow=false;testXR.reset()")
    expect(markers.locator("li")).to_have_count(0)

    stale_approval(page, markers, status)

    # A missing depth frame can list predictions but cannot inherit a prior
    # measurement. A manual surface hit in the same session still works.
    page.evaluate("testXR.step({depth:null,hit:true})")
    expect(status).to_contain_text("derinlik yok")
    expect(markers.locator("li")).to_have_count(0)
    page.evaluate("for(let i=0;i<4;i++)testXR.step({depth:null,hit:true,ms:40})")
    page.click("#xrPin")
    expect(markers).to_contain_text("Giriş")
    expect(markers).not_to_contain_text("Koni")
    page.click("#xrExit")
    expect(overlay).to_be_hidden()
    page.wait_for_function("testXR.ended && testXR.released && testXR.disposed")
    expect(page.locator("#autoXR")).to_be_focused()
    expect(page.locator("#autoStatus")).to_contain_text("Geçici 3B harita temizlendi")
    expect(page.locator("#scanList li")).to_have_count(0)
    expect(page.locator("#openExample")).to_be_visible()
    expect(page.locator("#scanExample")).to_be_hidden()
    expect(page.locator("#scanSource")).to_contain_text("Kamera kapalı")
    expect(page.locator("#route li")).to_have_count(1)
    expect(page.locator("#route")).to_contain_text("Dur levhası")
    expect(page.locator("#route")).not_to_contain_text("Yaya")
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0



def check_joint_option(page,option):
    # The new option alone must enable the historical joint graph and panel,
    # without turning a dynamic object into a structural reference.
    page.set_default_timeout(6500)
    page.route("**/*", serve)
    page.route("http://localhost/live-detector.mjs",
               lambda route: route.fulfill(body=DETECTOR, content_type="text/javascript"))
    page.add_init_script(XR_DEVICE)
    page.goto("http://localhost/")
    page.click("#auto")
    expect(page.locator("#uncertaintyEnable")).not_to_be_checked()
    expect(page.locator("#multiviewEnable")).not_to_be_checked()
    page.check(option)
    expect(page.locator("#jointEnable")).not_to_be_checked()
    page.click("#autoXR")
    page.wait_for_function("testXR.ready")
    panel=page.locator("#xrJointPanel")
    expect(panel).to_be_visible()
    panel.locator("summary").click()
    expect(page.locator("#xrJointCount")).to_contain_text("0 geçmiş sabit referans")
    page.evaluate("testXR.step()")
    expect(page.locator("#xrAutoStatus")).to_contain_text("rota düğümü")
    expect(page.locator("#xrList")).to_contain_text("Yaya")
    expect(page.locator("#xrJointList li")).to_have_count(0)
    page.evaluate("testXR.reset()")
    expect(page.locator("#xrJointList li")).to_have_count(0)
    page.click("#xrExit")
    expect(panel).to_be_hidden()
    expect(page.locator("#xrJointList li")).to_have_count(0)
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0


if __name__ == "__main__":
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"),
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        try:
            check(page)
            page.close()
            for option in ("#uncertaintyEnable","#multiviewEnable"):
                page=browser.new_page(viewport={"width":390,"height":844}, reduced_motion="reduce")
                page.on("pageerror", lambda err: errors.append(str(err)))
                check_joint_option(page,option)
                page.close()
            assert not errors, errors
            print("WebGL camera, synthetic detections, XR depth and lifecycle checks passed.")
        finally:
            browser.close()
