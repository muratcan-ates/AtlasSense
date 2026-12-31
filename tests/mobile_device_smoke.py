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
              }
              // Count actual secondary inputs. Timing a single pass with the
              // new label would otherwise pass all the shape and text checks.
              window.cropInputs=[]
              const draw=CanvasRenderingContext2D.prototype.drawImage
              CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
                if([256,320,384].includes(this.canvas.width) && this.canvas.height===this.canvas.width &&
                   source instanceof HTMLCanvasElement &&
                   args.length===8 && args[2]<source.width && args[6]===this.canvas.width){
                  const [x,y,w,h]=args
                  cropInputs.push([x/source.width,y/source.height,w/source.width,h/source.height])
                }
                return draw.call(this,source,...args)
              }""")
            page.goto(args.html.as_uri() if args.html else LOCAL)
            page.click("#auto")
            assert not page.is_checked("#streetLive")
            assert page.input_value("#streetLiveMode") == "detail"
            assert page.input_value("#timeMode") == "compact"
            assert not any(url.startswith(ORT) or url.endswith("-weights.mjs") for url in requests)
            assert page.locator("#sampleResults").is_hidden()
            titles = {"compact": "Mobil 0.10", "mobile": "Mobil 0.9", "cones": "Mobil 0.11",
                      "adaptive": "Mobil 0.12", "street13": "Mobil 0.13", "street14": "Mobil 0.14",
                      "street15": "Mobil 0.15", "strict15": "Mobil 0.15 Sıkı"}
            selective = {"adaptive", "street13", "street14", "street15", "strict15"}
            for trial, (mode, title) in enumerate(titles.items()):
                page.select_option("#timeMode", mode)
                assert page.locator("#sampleResults").is_hidden()
                before = len(requests)
                page.evaluate("cropInputs.length = 0")
                page.click("#timeMobile")
                page.wait_for_function("!document.querySelector('#timeMobile').disabled", timeout=120000)
                result = page.inner_text("#timeStatus")
                assert "10 denemede" in result and " ms." in result, (result, errors)
                assert title in result, result
                if not args.html:
                    requested = [url for url in requests[before:] if url.endswith("-weights.mjs")]
                    # v0.11 and v0.12 reuse v0.9. v0.14 and v0.15 reuse v0.13.
                    shared = mode in {"cones", "adaptive", "street14"}
                    # The optional local verifier has separate coefficients.
                    # No second copy of the shared detector should be fetched.
                    if mode in {"street15", "strict15"}:
                        assert requested == ([LOCAL+"cone15-weights.mjs"] if mode == "street15" else []), requested
                        assert requests.count(LOCAL+"street15.mjs") == 1
                        assert requests.count(LOCAL+"cone15-weights.mjs") == 1
                    else:
                        assert LOCAL+"street15.mjs" not in requests
                        assert requested == ([] if shared else [LOCAL+mode+"-weights.mjs"]), requested
                    assert (LOCAL+"mobile-cones.mjs" in requests) == (mode == "cones" or mode in selective)
                    assert (LOCAL+"adaptive-focus.mjs" in requests) == (mode in selective)
                    if mode in {"street14", "street15", "strict15"}:
                        assert requests.count(LOCAL+"street13-weights.mjs") == 1
                expected = [[0, .30, .50, .50], [.50, .30, .50, .50]]*11 if mode == "cones" else []
                if mode in selective:
                    extra = page.evaluate("cropInputs")
                    assert len(extra) in (0, 11)
                    if extra:
                        assert extra[0] in [[x, .30, .50, .50] for x in (0, .25, .50)]
                        assert extra == extra[:1]*11
                    assert f"10 denemenin {10 if extra else 0} tanesinde" in result
                else:
                    assert page.evaluate("cropInputs") == expected
                if not page.locator("#sampleResults").evaluate("el=>el.open"):
                    page.click("#sampleResults summary")
                assert page.locator("#timeHistory").is_visible() == bool(trial)
                if trial:
                    for key in list(titles)[:trial+1]:
                        assert titles[key] in page.inner_text("#"+key+"Time")
                review = page.locator("#sampleReview")
                assert review.locator("canvas").is_visible(), (result, errors)
                assert review.locator("canvas").get_attribute("width") == "640"
                counts = review.locator("tbody tr").evaluate_all(
                    "rows => rows.map(r=>[...r.querySelectorAll('td')].map(el=>Number(el.textContent)))")
                assert [tp+fn for tp, fp, fn in counts] == [2, 1, 6, 2]
                assert all(n >= 0 for row in counts for n in row)
                tp, fp, fn = map(sum, zip(*counts, strict=True))
                history = page.locator("#"+mode+"Time").text_content()
                assert f"{tp} doğru, {fp} yanlış, {fn} kaçan" in history, history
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
            pairs = [("compact", "0.10", "0.9", (0,)), ("cones", "0.11", "0.9", (2,)),
                     ("adaptive", "0.12", "0.9", (0, 1)), ("adaptive-cones", "0.12", "0.11", (2, 3)),
                     ("street13-adaptive", "0.13", "0.12", (0, 1, 2)),
                     ("street14-street13", "0.14", "0.13", (0, 1, 2)),
                     ("street15-street14", "0.15", "0.14", (0, 1, 2)),
                     ("street15-street13", "0.15", "0.13", (0, 1, 2)),
                     ("strict15-street14", "0.15 Sıkı", "0.14", (0, 1, 2)),
                     ("strict15-street15", "0.15 Sıkı", "0.15", (0, 1, 2))]
            for mode, model, reference, expected in pairs:
                page.evaluate("cropInputs.length = 0")
                page.select_option("#reviewProfile", mode)
                assert not page.locator("#reviewComparison table").count()
                assert not page.locator("#reviewSmallCones").count()
                page.click("#reviewCompare")
                page.wait_for_function("!document.querySelector('#reviewCompare').disabled", timeout=120000)
                result = page.locator("#reviewComparison tbody tr").evaluate_all(
                    "rows=>rows.map(r=>Array.from(r.querySelectorAll('td'),cell=>Number(cell.textContent)))")
                assert len(result) == 2 and all(tp+fn == 2 and fp >= 0 for tp, fp, fn in result), (result, errors)
                assert f"Mobil {model}" in page.inner_text("#reviewComparison")
                summary = page.locator("#reviewPairSummary")
                assert summary.is_visible()
                assert page.locator("#reviewComparison table").get_attribute("aria-describedby") == "reviewPairSummary"
                assert "2 etiketten" in summary.inner_text()
                small = summary.locator("#reviewSmallCones")
                assert "2 küçük koni işaretledin" in small.inner_text()
                assert f"yalnızca Mobil {model}" in small.inner_text()
                assert f"yalnızca Mobil {reference}" in small.inner_text()
                wrong = f"Mobil {model} ile {result[0][1]}, Mobil {reference} ile {result[1][1]} yanlış işaret"
                assert wrong in summary.inner_text()
                assert page.evaluate("cropInputs.length") in expected
                preview = page.locator("#reviewComparison canvas")
                assert preview.is_visible()
                menus = page.locator("#reviewComparison select")
                assert menus.count() == 2
                menus.nth(1).select_option("0")
                assert "Sol %" in preview.get_attribute("aria-label")
                menus.first.select_option(index=1)
                assert f"Mobil {reference}" in preview.get_attribute("aria-label")
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                print("Paired photo", mode, result)
            if not args.html:
                assert requests.count(LOCAL+"cone15-weights.mjs") == 1
                assert requests.count(LOCAL+"street13-weights.mjs") == 1
            page.click("#discard")
            assert not page.locator("#reviewComparison table").count()
            assert not page.locator("#reviewPairSummary").count()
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
