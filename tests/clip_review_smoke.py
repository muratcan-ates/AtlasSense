"""Exercise the local clip UI with a silent synthetic WebM in offline Chromium.

Requires ffmpeg with libvpx. By default a stub supplies known cone detections.
Pass --ort DIR for a real detector, optionally with --html FILE for the bundle.
With --video data.jsonl the UI receives a silent excerpt of the cycling clip.
Otherwise the fixture is the built-in street example. This tests UI and
decoding, without reusing the annotations for re-encoded video accuracy.
"""
import argparse
from base64 import b64decode
import mimetypes
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from mobile_device_smoke import ASSETS, DEMO, LOCAL, ORT

MOCK = """export async function loadStreet15Detector(){
  return {
    lastFocus:{reason:'none',scanned:0},
    async detect(canvas,{photo,coneContext}){
      if(!photo||!coneContext||canvas.width!==640)throw Error('Wrong frame')
      return [
        {label:'traffic cone',score:.62,box:[.12,.52,.05,.09]},
        {label:'traffic cone',score:.93,box:[.6,.3,.16,.25]},
        {label:'storefront',score:.81,box:[.5,.1,.25,.1]}
      ]
    },
    dispose(){}
  }
}"""

INIT = """window.calls={media:0,played:0,times:[],opened:0,closed:0,writes:0}
  if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
    calls.media++; throw Error('No camera')
  }
  HTMLMediaElement.prototype.play=async()=>{calls.played++;throw Error('No playback')}
  const put=Storage.prototype.setItem
  Storage.prototype.setItem=function(...args){calls.writes++;return put.apply(this,args)}
  const create=URL.createObjectURL, revoke=URL.revokeObjectURL, files=new Set()
  URL.createObjectURL=function(blob){
    const url=create.call(this,blob)
    if(blob instanceof File){files.add(url);calls.opened++}
    return url
  }
  URL.revokeObjectURL=function(url){
    if(files.delete(url))calls.closed++
    return revoke.call(this,url)
  }
  const draw=CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
    if(source instanceof HTMLVideoElement){
      if(!source.paused||!source.muted||!source.src.startsWith('blob:'))throw Error('Nonlocal or playing')
      calls.times.push(source.currentTime)
      if(window.cancelNext){
        window.cancelNext=false
        queueMicrotask(()=>document.querySelector('#clipClear').click())
      }
    }
    return draw.call(this,source,...args)
  }
"""


def video_clip(path):
    """Silent four-frame VP8 fixture from the sampled cycling test clip."""
    from video16 import external_rows
    frames = [r for r in external_rows(path) if r['sequence'] == 'rutas'][:4]
    if len(frames) != 4:
        raise ValueError("Missing annotated sequence")
    data = b"".join(Path(row["path"]).read_bytes() for row in frames)
    with TemporaryDirectory() as tmp:
        output = Path(tmp) / "street.webm"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "image2pipe", "-framerate", "2",
                        "-i", "pipe:0", "-an", "-c:v", "libvpx", "-pix_fmt", "yuv420p",
                        "-threads", "1", "-deadline", "realtime", "-b:v", "2M", str(output)],
                       input=data, check=True, timeout=45)
        return dict(name=output.name, mimeType="video/webm", buffer=output.read_bytes())


def synthetic_clip():
    encoded = (DEMO/"street-sample.mjs").read_text().split("base64,", 1)[1].split('"', 1)[0]
    image = b64decode(encoded, validate=True)
    with TemporaryDirectory() as folder:
        output = Path(folder)/"sample.webm"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "image2pipe", "-framerate", "4",
                        "-i", "pipe:0", "-an", "-c:v", "libvpx", "-pix_fmt", "yuv420p",
                        "-threads", "1", "-deadline", "realtime", "-b:v", "2M", str(output)],
                       input=image*8, check=True, timeout=45)
        return dict(name=output.name, mimeType="video/webm", buffer=output.read_bytes())


def run(args):
    fixture = video_clip(args.video) if args.video else synthetic_clip()
    files = {ORT+name: args.ort/name for name in ASSETS} if args.ort else {}
    if not args.html:
        files[LOCAL] = DEMO/"index.html"
        for suffix in ("mjs", "js", "css"):
            files.update({LOCAL+p.name: p for p in DEMO.glob("*."+suffix)})
    errors, requests = [], []

    def serve(route):
        url = route.request.url
        if args.html and url == args.html.as_uri():
            return route.continue_()
        requests.append(url)
        if route.request.method != "GET" or url not in files:
            errors.append("Unexpected request "+url[:140])
            return route.abort()
        if not args.ort and url == LOCAL+"mobile-detector.mjs":
            return route.fulfill(content_type="text/javascript", body=MOCK)
        path = files[url]
        mime = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        route.fulfill(path=path, content_type=mime, headers={"Access-Control-Allow-Origin": "*"})

    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            context = browser.new_context(viewport={"width": 320, "height": 740},
                                          offline=True, service_workers="block", reduced_motion="reduce")
            context.route("**/*", serve)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.add_init_script(INIT)
            page.goto(args.html.as_uri() if args.html else LOCAL)
            page.click("#auto")
            page.click("#clipReview summary")
            upload, start = page.locator("#clipFile"), page.locator("#clipStart")
            status, results = page.locator("#clipStatus"), page.locator("#clipResults")
            expect(start).to_be_disabled()
            upload.set_input_files(dict(name="bad.mp4", mimeType="video/mp4", buffer=b"#EXTM3U"))
            start.click()
            expect(status).to_contain_text("Video okunamadı")
            expect(results).to_be_hidden()
            upload.set_input_files(fixture)
            expect(start).to_be_enabled()
            assert not any(url.startswith(ORT) or url.endswith("-weights.mjs") for url in requests)
            assert page.evaluate("calls.opened===0")
            assert not page.is_checked("#streetLive")
            start.click()
            expect(status).to_contain_text("tamamlandı", timeout=90000)
            expect(results).to_be_visible()
            expect(page.locator('#clipSummary')).to_be_focused()
            expect(page.locator('#clipSummary')).to_be_in_viewport()
            if args.ort:
                assert any(url.startswith(ORT) for url in requests)
            summary = page.inner_text("#clipSummary")
            assert "4 karede" in summary and "0.15 tekrar" in summary and "0.16 takip" in summary
            assert page.evaluate("calls.times") == [0, .5, 1, 1.5]
            assert page.evaluate("calls.opened===1 && calls.closed===1")
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            expect(page.locator("#clipImage")).to_have_attribute("width", "640")
            expect(page.locator("#clipBack")).to_be_disabled()
            if not args.ort:
                assert "0.15 ham 8" in summary and "0.15 tekrar 7" in summary
                expect(page.locator("#clipBoxes li")).to_have_count(2)
                expect(page.locator("#clipBoxes li").last).to_contain_text("gösterildi")
            page.locator("#clipNext").press("Enter")
            expect(page.locator("#clipCounts")).to_contain_text("2. kare · 0,5 sn")
            page.select_option("#clipFrame", "3")
            expect(page.locator("#clipNext")).to_be_disabled()
            page.click("#clipBack")
            expect(page.locator("#clipCounts")).to_contain_text("3. kare")
            assert page.evaluate("calls.times.length===4")
            page.click("#clipReview summary")
            expect(upload).to_have_value("")
            expect(results).to_be_hidden()
            expect(page.locator("#clipImage")).to_have_attribute("width", "1")
            page.click("#clipReview summary")
            upload.set_input_files(fixture)
            page.evaluate("window.cancelNext=true")
            start.click()
            expect(status).to_contain_text("temizlendi", timeout=90000)
            expect(results).to_be_hidden()
            expect(upload).to_have_value("")
            assert page.evaluate("calls.times.length===5 && calls.opened===2 && calls.closed===2")
            upload.set_input_files(fixture)
            page.click("#sample")
            expect(upload).to_have_value("")
            assert page.evaluate("!calls.media && !calls.played && !calls.writes")
            assert not errors, errors
            print(summary)
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ort", type=Path)
    parser.add_argument("--html", type=Path)
    parser.add_argument("--video", type=Path, help="Use four frames from the prepared video16 test split")
    options = parser.parse_args()
    if options.video and not options.ort:
        parser.error("Use --ort with --video")
    if options.html:
        if not options.ort:
            parser.error("Use --ort with --html")
        options.html = options.html.resolve()
    run(options)
