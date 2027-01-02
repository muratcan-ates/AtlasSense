"""Camera-free joint route lab. Exercise source or standalone release."""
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
    expect(page.locator("#jointEnable")).not_to_be_checked()
    page.locator("#joint25 summary").click()
    expect(page.locator("#jointStatus")).to_contain_text("Adım 1 / 8")
    def cm(id):
        return float(page.locator(id).inner_text().split(" ")[0].replace(",","."))
    for mode in ["same","single","changed","alias"]:
        page.select_option("#jointMode",mode)
        page.locator("#jointReturn").press("Enter")
        expect(page.locator("#jointAccepted")).to_have_text("0")
        expect(page.locator("#jointRefs")).to_have_text("0")
        for _ in range(3):page.locator("#jointNext").press("Enter")
        expect(page.locator("#jointStatus")).to_contain_text("Adım 8 / 8")
        accepted=mode in ("same","alias")
        expect(page.locator("#jointAccepted")).to_have_text("1" if accepted else "0")
        expect(page.locator("#jointRefs")).to_have_text("8" if accepted else "0")
        expect(page.locator("#jointList li")).to_have_count(8 if accepted else 0)
        expect(page.locator("#jointDynamic")).to_have_text("0")
        if mode=="same":
            assert cm("#jointPathFixed") < cm("#jointPathRaw")*.4
            assert cm("#jointFixed") < 6
        elif mode=="alias":
            assert cm("#jointFixed") > 90
            expect(page.locator("#jointStatus")).to_contain_text("Yanlış eşleşme")
        assert page.locator("#jointPlot").evaluate("(el)=>el.width>0&&el.height>0")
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
                page.close();print(f"Joint camera/landmark route demo, keyboard, offline at {width}: pass")
        finally:browser.close()
