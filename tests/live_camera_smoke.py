"""Offline check for Canlı tanıma. Substitute camera input and ML, keep real video frames."""

import os
import re

from playwright.sync_api import expect, sync_playwright

from browser_smoke import serve


CAMERA = """
window.cam = {deny:true, depth:true, requests:[], tracks:[], frames:0, closed:0}
Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {value: async options => {
  cam.requests.push(options)
  if (cam.deny) throw new DOMException('Denied', 'NotAllowedError')
  const canvas = document.createElement('canvas')
  canvas.width = 800
  canvas.height = 600
  const ctx = canvas.getContext('2d')
  const stream = canvas.captureStream(20)
  cam.tracks.push(stream.getVideoTracks()[0])
  let n = 0
  const timer = setInterval(() => {
    if (!stream.active) return clearInterval(timer)
    ctx.fillStyle = ++n % 2 ? '#247185' : '#386f69'
    ctx.fillRect(0, 0, 800, 600)
  }, 50)
  return stream
}})
"""

MODELS = """
export function localModels({relative}) {
  return {
    name: 'Test',
    async open() { cam.relative = relative },
    async detect(canvas) {
      cam.frames++
      cam.size = [canvas.width, canvas.height]
      cam.green = canvas.getContext('2d').getImageData(0, 0, 1, 1).data[1]
      if (cam.hold) await new Promise(resolve => { cam.release = resolve })
      return [
        {label:'person', score:.93, box:[.1,.2,.2,.6], depth:cam.depth ? .9 : null},
        {label:'car', score:.82, box:[.4,.45,.2,.25], depth:cam.depth ? .6 : null},
        {label:'traffic light', score:.78, box:[.8,.2,.1,.3], depth:cam.depth ? .2 : null},
        {label:'chair', score:.55, box:[.3,.3,.1,.2]}
      ]
    },
    close() { cam.closed++ }
  }
}
"""


def check(page):
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    page.route("**/live-models.mjs", lambda r: r.fulfill(content_type="text/javascript", body=MODELS))
    page.add_init_script(CAMERA)
    page.goto("http://localhost/")
    page.click("#auto")
    page.fill("#scanPosition", "35")
    expect(page.locator("#scanOffset")).to_have_text("35 cm sağ")
    assert page.evaluate("cam.requests.length") == 0

    page.click("#autoStart")
    expect(page.locator("#autoStatus")).to_contain_text("Kamera açılamadı")
    expect(page.locator("#scanSource")).to_have_text("Kamera kapalı")
    expect(page.locator("#scanList li")).to_have_count(0)
    expect(page.locator("#scanList")).to_have_attribute("aria-label", "Kamera kapalı. Canlı ölçüm yok.")
    expect(page.locator("#autoStart")).to_be_focused()
    expect(page.locator("#scanExample")).to_be_hidden()
    page.click("#openExample")
    expect(page.locator("#scanList")).to_have_attribute("aria-label", "Örnek sahnedeki nesneler")
    expect(page.locator("#scanList li")).to_have_count(3)
    page.evaluate("cam.deny = false")
    page.click("#autoStart")
    expect(page.locator("#scanTiming")).to_have_text(re.compile(r"Test .* Kare (?:[2-9]|\d{2,})$"))
    assert page.evaluate("cam.requests.length === 2 && cam.requests.every(r => "
                         "r.audio === false && r.video.facingMode.ideal === 'environment')")
    assert page.evaluate("cam.relative && cam.frames >= 2 && cam.green > 70")
    assert page.evaluate("cam.size") == [640, 480]
    expect(page.locator("#scanScale")).to_contain_text("Ölçeksiz")
    expect(page.locator("#scanList strong")).to_have_text([
        "Yaya · Anlık", "Otomobil · Değişken", "Trafik ışığı · Sabit adayı"
    ])
    expect(page.locator("#scanList .sub")).to_have_text([
        re.compile("Görece yakın"), re.compile("Orta"), re.compile("Görece uzak")
    ])
    assert not re.search(r"\d\s*m\b", page.inner_text("#scanList"))

    for layer in range(3):
        button = page.locator(f'#scanFilters [data-layer="{layer}"]')
        button.click()
        expect(button).to_have_attribute("aria-pressed", "false")
        expect(page.locator(f'#scanList [data-layer="{layer}"]')).to_have_count(0)
        expect(page.locator("#scanCount")).to_have_text("2 / 3 görünür")
        button.click()
        expect(page.locator("#scanCount")).to_have_text("3 / 3 görünür")

    page.evaluate("cam.depth = false")
    expect(page.locator("#scanList .sub")).to_have_text([
        "Sol · Derinlik yok", "Orta · Derinlik yok", "Sağ · Derinlik yok"
    ])
    expect(page.locator("#scanScale")).to_contain_text("derinlik bekleniyor")
    assert not re.search(r"\d\s*m\b|Saat", page.inner_text("#scanList"))
    # Transfer the last published frame, never the overlaid canvas or a live stream.
    page.click("#scanFreeze")
    expect(page.locator("#capture")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#image")).to_have_attribute("width", "640")
    expect(page.locator("#streetPhoto")).not_to_be_checked()
    expect(page.locator("#detect")).to_be_focused()
    expect(page.locator("#list button")).to_have_count(0)
    assert page.evaluate("document.querySelector('#image').getContext('2d').getImageData(0,0,1,1).data[1]>70")
    page.click("#auto")
    expect(page.locator("#scanFreeze")).to_be_hidden()
    expect(page.locator("#scanSource")).to_have_text("Kamera kapalı")
    expect(page.locator("#scanList li")).to_have_count(0)
    expect(page.locator("#scanList")).to_have_attribute("aria-label", "Kamera kapalı. Canlı ölçüm yok.")
    expect(page.locator("#autoStart")).to_be_focused()
    expect(page.locator("#scanExample")).to_be_hidden()
    assert page.evaluate("cam.closed === 1 && cam.tracks[0].readyState === 'ended' && !document.querySelector('#liveFeed').srcObject")

    # A late result from the second stream must not repopulate a hidden panel.
    page.evaluate("cam.hold = true")
    page.click("#autoStart")
    page.wait_for_function("typeof cam.release === 'function'")
    page.click("#sample")
    page.evaluate("cam.release()")
    assert page.evaluate("cam.closed === 2 && cam.tracks[1].readyState === 'ended' && !document.querySelector('#liveFeed').srcObject")
    expect(page.locator("#scanList li")).to_have_count(0)
    assert page.evaluate("localStorage.length === 0 && sessionStorage.length === 0")
    assert page.evaluate("indexedDB.databases()") == []
    assert page.evaluate("caches.keys()") == []


if __name__ == "__main__":
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            check(page)
            assert not errors, errors
            print("Canlı tanıma camera smoke passed")
        finally:
            browser.close()
