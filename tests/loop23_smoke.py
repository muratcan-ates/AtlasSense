"""Camera-free v0.23 revisits, offline source and single-file HTML."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve

def check(page, html):
    requests=[]
    page.on("request",lambda request:requests.append(request.url))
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
    expect(page.locator("#loopEnable")).not_to_be_checked()
    page.locator("#loop23 summary").click()
    expect(page.locator("#loopStatus")).to_contain_text("Adım 1 / 32")
    for mode in ["same","changed","similar","alias"]:
        page.select_option("#loopMode",mode)
        page.locator("#loopReturn").press("Enter")
        expect(page.locator("#loopStatus")).to_contain_text("Dönüş")
        expect(page.locator("#loopAccepted")).to_have_text("0")
        for _ in range(5): page.locator("#loopNext").press("Enter")
        expect(page.locator("#loopStatus")).to_contain_text("Adım 32 / 32")
        expect(page.locator("#loopRaw")).to_have_text("0 cm" if mode=="alias" else "99 cm")
        expect(page.locator("#loopAccepted")).to_have_text("1" if mode in ("same","alias") else "0")
        expect(page.locator("#loopFixed")).to_have_text("0 cm" if mode=="same" else "105 cm" if mode=="alias" else "99 cm")
    expect(page.locator("#loopStatus")).to_contain_text("Yanlış eşleşme")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not [r for r in requests if r.startswith(("http:","https:")) and (html or not r.startswith("http://localhost/"))]
    assert page.evaluate("cameraRequests")==0
    assert page.evaluate("localStorage.length + sessionStorage.length")==0

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--html")
    args=p.parse_args()
    with sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            for width in [320,1024]:
                page=browser.new_page(viewport={"width":width,"height":800})
                errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                check(page,args.html)
                assert not errors,errors
                page.close()
                print(f"Loop closure demo, keyboard and offline checks passed at {width}")
        finally:browser.close()
