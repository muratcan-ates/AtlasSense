"""Run the real opt-in timing control on the built-in synthetic scene in Chromium.

Usage: python tests/mobile_device_smoke.py --ort DIR [--html path/to/AtlasSense.html]
DIR must hold the three WASM assets listed in tests/mobile_benchmark.py.
Offline Playwright routing blocks all other dependencies and camera access.
"""
import argparse
from base64 import b64decode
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
            assert not any(url.startswith(ORT) or url.endswith("-weights.mjs") for url in requests)
            assert page.locator("#sampleResults").is_hidden()
            for trial, mode in enumerate(("compact", "mobile")):
                page.select_option("#timeMode", mode)
                assert page.locator("#sampleResults").is_hidden()
                before = len(requests)
                page.click("#timeMobile")
                page.wait_for_function("!document.querySelector('#timeMobile').disabled", timeout=120000)
                result = page.inner_text("#timeStatus")
                assert "10 denemede" in result and " ms." in result, (result, errors)
                title = "Mobil 0.10" if not trial else "AtlasSense Mobil 0.9"
                assert title in result, result
                if not args.html:
                    requested = [url for url in requests[before:] if url.endswith("-weights.mjs")]
                    assert requested == [LOCAL+mode+"-weights.mjs"], requested
                if not page.locator("#sampleResults").evaluate("el=>el.open"):
                    page.click("#sampleResults summary")
                assert page.locator("#timeHistory").is_visible() == bool(trial)
                if trial:
                    assert "Mobil 0.10" in page.inner_text("#compactTime")
                    assert "0.9" in page.inner_text("#mobileTime")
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
            # Reopen the same local JPEG as a user-supplied file with two
            # hand-provided cone boxes. No YOLOS, depth or camera required.
            page.click("#capture")
            encoded = (DEMO/"street-sample.mjs").read_text().split("base64,", 1)[1].split('"', 1)[0]
            page.set_input_files("#photo", dict(name="test.jpg", mimeType="image/jpeg",
                                                 buffer=b64decode(encoded, validate=True)))
            page.click("#photoReview summary")
            for x, y, w, h in ((234, 346, 44, 75), (315, 368, 39, 71)):
                page.click("#reviewAdd")
                page.select_option("#reviewLabel", "traffic cone")
                for edge, value in zip(("Left", "Top", "Right", "Bottom"),
                                       (x/1008, y/672, (x+w)/1008, (y+h)/672)):
                    page.fill("#review"+edge, str(round(100*value, 4)))
                page.click("#reviewSave")
            page.check('#photoReview input[value="traffic cone"]')
            page.click("#reviewCompare")
            page.wait_for_function("!document.querySelector('#reviewCompare').disabled", timeout=120000)
            result = page.locator("#reviewComparison tbody tr").evaluate_all(
                "rows=>rows.map(r=>Array.from(r.querySelectorAll('td'),cell=>Number(cell.textContent)))")
            assert len(result) == 2 and all(tp+fn == 2 and fp >= 0 for tp, fp, fn in result), (result, errors)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            print("Paired photo, compact then mobile", result)
            page.click("#discard")
            assert not page.locator("#reviewComparison table").count()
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
