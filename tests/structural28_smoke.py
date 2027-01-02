"""Camera-free structural lab and opt-in live panel lifecycle."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve
from recognition_xr_smoke import XR_DEVICE, DETECTOR

def check(page,html):
    requests=[]
    page.on("request",lambda r:requests.append(r.url))
    page.add_init_script("""window.cameraRequests=0;
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
        window.cameraRequests++;throw Error('Camera must stay closed')
      }""")
    if html: page.route("http*://**/*",lambda route:route.abort())
    else: page.route("**/*",serve)
    page.goto(Path(html).resolve().as_uri() if html else "http://localhost/")
    page.click("#auto")
    expect(page.locator("#structuralEnable")).not_to_be_checked()
    page.locator("#structural28 summary").click()
    expect(page.locator("#structuralStatus")).to_contain_text("Adım 1 / 10")
    expect(page.locator("#structuralPrev")).to_be_disabled()
    def count(id): return int(page.locator(id).inner_text())
    def cm(id): return float(page.locator(id).inner_text().split(" ")[0].replace(",","."))
    for mode in ["shift","rotation","repeat","moved","missing"]:
        page.select_option("#structuralMode",mode)
        expect(page.locator("#structuralStatus")).to_contain_text("Adım 1 / 10")
        expect(page.locator("#structuralValidated")).to_have_text("0")
        if mode=="missing":
            for _ in range(5): page.locator("#structuralNext").press("Enter")
            expect(page.locator("#structuralStatus")).to_contain_text("Derinlik yok")
            expect(page.locator("#structuralObserved")).to_have_text("0")
            expect(page.locator("#structuralCurrent")).to_have_text("0")
        page.locator("#structuralLast").press("Enter")
        expect(page.locator("#structuralStatus")).to_contain_text("Adım 10 / 10")
        assert count("#structuralObserved")>=count("#structuralCurrent")>=count("#structuralValidated")
        if mode=="shift":
            assert count("#structuralValidated")>0
            assert cm("#structuralCentreShift")>10
            assert cm("#structuralFeatureShift")<8.5
        if mode in ["rotation","repeat"]:
            expect(page.locator("#structuralValidated")).to_have_text("0")
        if mode=="moved":
            assert count("#structuralHeld")>0
            for li in page.locator("#structuralList li").all_inner_texts():
                if "Mağaza" in li and "Güncel değil" not in li:
                    assert "Çok görüşte tutarlı" not in li
        assert page.locator("#structuralPlot").evaluate("""el=>
          el.width>0&&el.height>0&&el.getContext('2d').getImageData(el.width>>1,el.height>>1,1,1).data[3]===255""")
        page.locator("#structuralPrev").press("Enter")
        expect(page.locator("#structuralStatus")).to_contain_text("Adım 9 / 10")
        page.locator("#structuralNext").press("Enter")
        expect(page.locator("#structuralStatus")).to_contain_text("Adım 10 / 10")
        page.locator("#structuralNext").press("Enter")
        expect(page.locator("#structuralStatus")).to_contain_text("Adım 1 / 10")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not [r for r in requests if r.startswith(("http:","https:")) and (html or not r.startswith("http://localhost/"))]
    assert page.evaluate("cameraRequests")==0
    assert page.evaluate("localStorage.length + sessionStorage.length")==0

def live_panel(page,opt_in):
    page.route("**/*",serve)
    page.route("http://localhost/live-detector.mjs",
               lambda route:route.fulfill(body=DETECTOR,content_type="text/javascript"))
    page.add_init_script(XR_DEVICE)
    page.goto("http://localhost/")
    page.click("#auto")
    expect(page.locator("#structuralEnable")).not_to_be_checked()
    if opt_in: page.check("#structuralEnable")
    page.click("#autoXR")
    page.wait_for_function("testXR.ready")
    panel=page.locator("#xrStructuralPanel")
    expect(page.locator("#structural28")).to_be_hidden()
    if opt_in:
        expect(panel).to_be_visible()
        panel.locator("summary").click()
        expect(page.locator("#xrStructuralCount")).to_contain_text("0 güncel")
    else: expect(panel).to_be_hidden()
    page.evaluate("testXR.step()")
    expect(page.locator("#xrList")).to_contain_text("Yaya")
    expect(page.locator("#xrStructuralList li")).to_have_count(0)
    page.evaluate("testXR.reset()")
    expect(page.locator("#xrStructuralList li")).to_have_count(0)
    page.click("#xrExit")
    expect(panel).to_be_hidden()
    expect(page.locator("#xrStructuralList li")).to_have_count(0)
    expect(page.locator("#xrStructuralCount")).to_have_text("")
    assert page.evaluate("localStorage.length + sessionStorage.length")==0

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--html");a=p.parse_args()
    with sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv("CHROMIUM"),
            args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        try:
            for width in [320,1024]:
                page=browser.new_page(viewport={"width":width,"height":800})
                errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
                check(page,a.html);assert not errors,errors
                page.close();print(f"Structural lab, keyboard, offline at {width}: pass")
            if not a.html:
                for opt_in in [False,True]:
                    page=browser.new_page(viewport={"width":390,"height":844})
                    errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
                    live_panel(page,opt_in);assert not errors,errors
                    page.close();print(f"Structural XR lifecycle, opt-in={opt_in}: pass")
        finally:browser.close()
