"""Build the offline sample and manual photo workflow as one HTML file."""

import argparse
import os
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def bundle():
    js = subprocess.check_output(
        [os.getenv("ESBUILD", "esbuild"), "demo/app.mjs", "--bundle",
         "--format=iife", "--target=es2022", "--charset=utf8"],
        cwd=ROOT, encoding="utf-8",
    )
    css = (ROOT / "demo/style.css").read_text(encoding="utf-8")
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8")
    # The mobile module embeds a transformed prefix of TorchVision MobileNetV3.
    license_text += "\nTorchVision MobileNetV3 Small\n" + (ROOT / "ml/torchvision-LICENSE").read_text(encoding="utf-8")
    license_text += ("\nAtlasSense detection heads by Muratcan Ateş, CC BY-SA 4.0\n"
                     "https://creativecommons.org/licenses/by-sa/4.0/\n"
                     "https://github.com/muratcan-ates/AtlasSense/tree/main/ml\n")
    html = (ROOT / "demo/index.html").read_text(encoding="utf-8")
    if "-->" in license_text or "</script" in js.lower() or "</style" in css.lower():
        raise ValueError("Unsafe inline content")
    for tag, inline in [
        ('<html lang="tr">', '<html lang="tr">\n<!--\n' + license_text + '-->'),
        ('<link rel="stylesheet" href="./style.css">', '<style>' + css + '</style>'),
        ('<script type="module" src="./app.mjs"></script>', '<script>' + js + '</script>'),
    ]:
        if html.count(tag) != 1:
            raise ValueError(f"Expected one {tag} in demo/index.html")
        html = html.replace(tag, inline)
    return html


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, nargs="?", default=ROOT / "dist/AtlasSense.html")
    output = parser.parse_args().output.resolve()
    if output.suffix.lower() != ".html" or output == ROOT / "demo/index.html":
        parser.error("Choose a separate .html output file")
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text(bundle(), encoding="utf-8")
    print(output)
