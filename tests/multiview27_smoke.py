"""Camera-free multi-view comparison. Exercise source or standalone release."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve

def check(page,html):
    requests=[]
    page.on("request",lambda r:requests.append(r.url))
    page.add_init_script("""window.cameraRequests=0;
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
        window.cameraRequests++;throw Error('Camera must stay closed')
      }""")
    if html:
        page.route("http*://**/*",lambda route:route.abort())
    else:
        page.route("**/*",serve)
    page.goto(Path(html).resolve().as_uri() if html else "http://localhost/")
    page.click("#auto")
    expect(page.locator("#multiviewEnable")).not_to_be_checked()
    page.locator("#multiview27 summary").click()
    expect(page.locator("#multiviewStatus")).to_contain_text("Adım 1 / 8")
    def cm(id):
        return float(page.locator(id).inner_text().split(" ")[0].replace(",","."))
    for mode in ["bias","rotation","conflict","alias"]:
        page.select_option("#multiviewMode",mode)
        page.locator("#multiviewReturn").press("Enter")
        expect(page.locator("#multiviewAcceptedNew")).to_have_text("0")
        for _ in range(3):page.locator("#multiviewNext").press("Enter")
        expect(page.locator("#multiviewStatus")).to_contain_text("Adım 8 / 8")
        expect(page.locator("#multiviewAcceptedNew")).to_have_text("1")
        expect(page.locator("#multiviewList li")).to_have_count(8)
        expect(page.locator("#multiviewReference option")).to_have_count(8)
        assert cm("#multiviewCameraNew")==cm("#multiviewCameraOld")
        if mode=="bias":
            expect(page.locator("#multiviewApplied")).to_have_text("8")
            assert cm("#multiviewRefNew")<cm("#multiviewRefOld")*.5
            expect(page.locator("#multiviewSelected")).to_contain_text("Paralaks")
        elif mode=="rotation":
            expect(page.locator("#multiviewApplied")).to_have_text("0")
            assert cm("#multiviewRefNew")==cm("#multiviewRefOld")
        elif mode=="conflict":
            page.select_option("#multiviewReference","1:1")
            expect(page.locator("#multiviewSelected")).to_contain_text("yetersiz veya çelişkili")
        elif mode=="alias":
            assert cm("#multiviewCameraNew")>90
            expect(page.locator("#multiviewStatus")).to_contain_text("Yanlış eşleşme")
        assert page.locator("#multiviewPlot").evaluate("(el)=>el.width>0&&el.height>0")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not [r for r in requests if r.startswith(("http:","https:")) and (html or not r.startswith("http://localhost/"))]
    assert page.evaluate("cameraRequests")==0
    assert page.evaluate("localStorage.length + sessionStorage.length")==0

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--html");a=p.parse_args()
    with sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            for width in [320,1024]:
                page=browser.new_page(viewport={"width":width,"height":800})
                errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
                check(page,a.html);assert not errors,errors
                page.close();print(f"Multi-view route comparison, keyboard, offline at {width}: pass")
        finally:browser.close()
