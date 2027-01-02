"""Camera-free v0.22 interaction, source and standalone bundle."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from browser_smoke import serve

def check(page, html):
    requests=[]
    page.on("request",lambda req:requests.append(req.url))
    page.add_init_script("""window.cameraRequests=0
      if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
        window.cameraRequests++;throw Error('Camera must stay closed')
      }""")
    if html:
        # Block network, not the local file navigation itself.
        page.route("http*://**/*",lambda route:route.abort())
    else:
        page.route("**/*",serve)
    page.goto(Path(html).resolve().as_uri() if html else "http://localhost/")
    page.click("#auto")
    page.locator("#tilt22 summary").click()
    expect(page.locator("#tiltStatus")).to_contain_text("Adım 1 / 24")
    for _ in range(23):page.click("#tiltNext")
    expect(page.locator("#tiltStatus")).to_contain_text("Adım 24 / 24")
    expect(page.locator("#tiltRaw")).to_have_text("5,1°")
    expect(page.locator("#tiltFixed")).to_have_text("0,0°")
    expect(page.locator("#tiltRejected")).to_have_text("1")
    expect(page.locator("#tiltSupport")).to_have_text("3")
    for mode in ["missing","conflict"]:
        page.select_option("#tiltMode",mode)
        for _ in range(23):page.locator("#tiltNext").press("Enter")
        expect(page.locator("#tiltFixed")).to_have_text("5,1°")
        expect(page.locator("#tiltStatus")).to_contain_text("bekletiliyor")
        expect(page.locator("#tiltRejected")).to_have_text("0")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not [r for r in requests if r.startswith(("http:","https:")) and (html or not r.startswith("http://localhost/"))]
    assert page.evaluate("cameraRequests")==0
    assert page.evaluate("localStorage.length + sessionStorage.length")==0

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--html")
    a=p.parse_args()
    with sync_playwright() as w:
        browser=w.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            for width in [320,1024]:
                page=browser.new_page(viewport={"width":width,"height":800})
                errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                check(page,a.html)
                assert not errors,errors
                page.close()
                print(f"Three-axis fusion demo, keyboard and offline checks passed at {width}")
        finally:browser.close()
