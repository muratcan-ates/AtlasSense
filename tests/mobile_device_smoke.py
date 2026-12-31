"""Run the real opt-in timing control on the built-in synthetic scene in Chromium.

Usage: python tests/mobile_device_smoke.py --ort DIR [--html path/to/AtlasSense.html]
DIR must hold the three WASM assets listed in tests/mobile_benchmark.py.
Offline Playwright routing blocks all other dependencies and camera access.
"""
import argparse
import mimetypes
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

DEMO = Path(__file__).resolve().parents[1]/"demo"
LOCAL = "http://localhost/"
ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/"
ASSETS = ("ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm")


def run(args):
    files = {ORT + name: args.ort/name for name in ASSETS}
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
            errors.append("Unexpected request "+url[:150])
            return route.abort()
        path = files[url]
        mime = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        route.fulfill(path=path, content_type=mime, headers={"Access-Control-Allow-Origin": "*"})

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            context = browser.new_context(viewport={"width": 320, "height": 740},
                                          offline=True, service_workers="block")
            context.route("**/*", serve)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.add_init_script("""window.cameraRequests=0
              if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
                window.cameraRequests++; throw Error('No camera')
              }""")
            page.goto(args.html.as_uri() if args.html else LOCAL)
            page.click("#auto")
            assert not page.is_checked("#streetLive")
            assert not any(url.startswith(ORT) or "mobile-weights" in url for url in requests)
            assert page.locator("#sampleResults").is_hidden()
            for trial in range(2):
                page.click("#timeMobile")
                page.wait_for_function("!document.querySelector('#timeMobile').disabled", timeout=120000)
                result = page.inner_text("#timeStatus")
                assert "10 denemede" in result and " ms." in result, (result, errors)
                if not trial:
                    page.click("#sampleResults summary")
                review = page.locator("#sampleReview")
                assert review.locator("canvas").is_visible(), (result, errors)
                assert review.locator("canvas").get_attribute("width") == "640"
                counts = review.locator("tbody tr").evaluate_all(
                    "rows => rows.map(r=>[...r.querySelectorAll('td')].map(el=>Number(el.textContent)))")
                assert [tp+fn for tp, fp, fn in counts] == [2, 1, 6, 2]
                assert all(n >= 0 for row in counts for n in row)
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                print(result, counts)
            assert not page.is_checked("#streetLive")
            assert not page.evaluate("window.cameraRequests")
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert all(url in requests for url in (ORT+name for name in ASSETS))
            assert not any("street-detector" in url for url in requests)
            assert not errors, errors
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ort", type=Path, required=True)
    parser.add_argument("--html", type=lambda path: Path(path).resolve())
    run(parser.parse_args())
