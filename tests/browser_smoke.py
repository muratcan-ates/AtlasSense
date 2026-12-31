"""Optional end-to-end check. No external services, camera, photo or ML weights needed."""

from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import os

DEMO = Path(__file__).resolve().parents[1] / "demo"


def serve(route):
    req = urlsplit(route.request.url)
    path = (DEMO / (req.path[1:] or "index.html")).resolve()
    if req.netloc != "localhost" or not path.is_relative_to(DEMO) or not path.is_file():
        route.abort()
        return
    route.fulfill(path=path)


def make_image(page, dx, flat=False):
    """Draw deterministic textured backgrounds with an optional simulated camera shift."""
    page.evaluate("""async ({dx,flat})=>{
      const c=document.createElement('canvas')
      c.width=384;c.height=288
      const ctx=c.getContext('2d')
      ctx.fillStyle='#246788';ctx.fillRect(0,0,384,288)
      if(!flat)for(let y=0;y<144;y++)for(let x=0;x<192;x++){
        const value=127+90*Math.sin((x-dx+1)*1.71*y+.233*y*y+.137*(x-dx)**2)
        ctx.fillStyle='rgb('+value+',90,50)'
        ctx.fillRect(x*2,y*2,2,2)
      }
      const blob=await new Promise(resolve=>c.toBlob(resolve))
      const data=new DataTransfer()
      data.items.add(new File([blob],'observation.png',{type:'image/png'}))
      const photo=document.getElementById('photo')
      photo.files=data.files
      photo.dispatchEvent(new Event('change'))
    }""", {"dx": dx, "flat": flat})
    page.wait_for_selector("#mark:enabled")


def mark(page, kind, u, v):
    page.click("#mark")
    page.select_option("#kind", kind)
    page.locator("#u").fill(str(u))
    page.locator("#v").fill(str(v))
    page.click("#annotation button[type=submit], #annotation button:not([type])")


def check(page):
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    page.goto("http://localhost/")
    page.click('#list [data-key="arch"]')
    page.fill("#title", "Kapı A")
    page.click("#add")
    page.click('[data-step="2"]')
    assert page.locator("#events li").count() == 2
    assert "Kapı A" in page.inner_text("#events")
    assert "Bariyer" in page.inner_text("#route")
    assert page.locator("#ghosts line").count() == 1
    page.click("#tilt")
    page.locator("#events button").first.click()
    assert page.locator('#targets button[aria-pressed="true"]').count() == 1
    for width in (320, 390, 768, 1280):
        page.set_viewport_size({"width": width, "height": 920})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.click("#reset")
    assert not page.locator("#events li").count()
    page.click("#capture")
    make_image(page, 0)
    mark(page, "person", 20, 40)
    assert page.is_disabled("#pin")
    mark(page, "trash can", 40, 60)
    mark(page, "door", 30, 65)
    page.click("#confirm")
    page.fill("#title", "Taş kemer")
    page.click("#add")
    page.click("#pin")
    assert page.is_disabled("#compare")
    make_image(page, 4)
    mark(page, "trash can", 62, 60)
    mark(page, "door", 32, 65)
    mark(page, "barrier", 35, 65)
    page.click("#compare")
    assert "eşleşti" in page.inner_text("#visitStatus")
    assert "Konum farkı" in page.inner_text("#events")
    assert "daha sağda" in page.inner_text("#events")
    assert "Bariyer" in page.inner_text("#events")
    assert "Görüntüde aynı bölgede · Taş kemer" in page.inner_text("#events")
    assert "Fotoğrafta olası fark · Bariyer" in page.inner_text("#route")
    assert "Yaya" not in page.inner_text("#events")
    assert page.locator("#targets button").count()==0
    page.locator("#events button").first.click()
    assert page.evaluate("document.activeElement.id")=="image"
    assert page.evaluate("localStorage.length") == 0
    page.click("#mark")
    page.click("#undoMark")
    assert page.is_hidden("#review")
    assert "Bariyer" not in page.inner_text("#route")
    assert "Güncel kamera karesi" in page.get_attribute("#image","aria-label")
    assert page.is_visible("#annotation")
    make_image(page, 0, flat=True)
    mark(page, "trash can", 38, 62)
    page.click("#compare")
    assert "yapılmadı" in page.inner_text("#visitStatus")
    assert page.is_hidden("#review")
    page.click("#unpin")
    assert page.is_hidden("#compare")
    page.click("#pin")
    assert "ayırt edici" in page.inner_text("#visitStatus")
    assert page.is_hidden("#compare")
    make_image(page, 0)
    mark(page, "door", 30, 65)
    page.click("#pin")
    mark(page, "barrier", 35, 65)
    assert page.is_hidden("#compare")
    assert "yeniden seç" in page.inner_text("#visitStatus")
    page.click("#pin")
    page.click("#discard")
    assert page.is_hidden("#compare")
    assert page.is_disabled("#pin")


if __name__ == "__main__":
    with sync_playwright() as runner:
        browser=runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        session=browser.new_page(reduced_motion="reduce")
        errors=[]
        session.on("pageerror", lambda err: errors.append(str(err)))
        try:
            check(session)
            assert not errors,errors
            print("Browser comparison checks passed.")
        finally:
            browser.close()
