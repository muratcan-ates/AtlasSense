"""Prepare pinned Commons video samples for independent cone tracking checks."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen
from urllib.parse import urlsplit

from PIL import Image


REFERENCE = Path(__file__).with_name("video16.jsonl")
REFERENCE_SHA = "b554b33ed3977eb3b1d934bae5e9e1564c1b6b50fce16f264496edbbeeb281ad"
AGENT = "AtlasSense/0.16 (https://github.com/muratcan-ates/AtlasSense; dataset evaluation)"
LIMIT = 30_000_000


def reference():
    data = REFERENCE.read_bytes()
    if sha256(data).hexdigest() != REFERENCE_SHA:
        raise ValueError("Video sources or annotations changed")
    clips = list(map(json.loads, data.decode("utf-8").splitlines()))
    for key in ("url", "sha256", "sequence", "media"):
        if len({c[key] for c in clips}) != len(clips):
            raise ValueError("Repeated clip across video sources")
    hashes = [f["rgb"] for clip in clips for f in clip["frames"]]
    if len(hashes) != len(set(hashes)):
        raise ValueError("Repeated RGB frame in the video set")
    for clip in clips:
        url = urlsplit(clip["media"])
        if (url.scheme != "https" or url.hostname != "upload.wikimedia.org"
                or clip["fold"] not in ("train", "test") or not clip["sequence"].isalpha()
                or clip["step_ms"] != 500 or clip["start_ms"] % 500):
            raise ValueError("Unexpected video record")
    return clips


def expected(clip):
    w, h = clip["width"], clip["height"]
    for idx, frame in enumerate(clip["frames"]):
        boxes = []
        for b in frame["boxes"]:
            x, y, r, bottom = b["xyxy"]
            if not (0 <= x < r <= w and 0 <= y < bottom <= h):
                raise ValueError("Out-of-bounds annotation")
            boxes.append(dict(track_id=b["track_id"], label="traffic cone",
                              box=[x/w, y/h, (r-x)/w, (bottom-y)/h]))
        if len({b["track_id"] for b in boxes}) != len(boxes):
            raise ValueError("Duplicate track in a frame")
        yield dict(sequence=clip["sequence"], time_ms=clip["start_ms"]+idx*500,
                   fold=clip["fold"], external_test=clip["fold"] == "test",
                   width=w, height=h, reviewed=["traffic cone"], boxes=boxes, rgb=frame["rgb"])


def _rows(path, fold):
    rows = list(map(json.loads, Path(path).read_text(encoding="utf-8").splitlines()))
    refs = [row for clip in reference() if clip["fold"] == fold for row in expected(clip)]
    if not refs or len(rows) != len(refs):
        raise ValueError("Incomplete video samples")
    for row, ref in zip(rows, refs, strict=True):
        if not isinstance(row, dict) or not row.get("path") or row != dict(ref, path=row["path"]):
            raise ValueError("Changed split, order, time or annotation")
        with Image.open(row["path"]) as image:
            if (image.size != (row["width"], row["height"]) or image.mode != "RGB"
                    or sha256(image.tobytes()).hexdigest() != ref["rgb"]):
                raise ValueError("Unexpected RGB pixels")
    return rows


def development_rows(path):
    return _rows(path, "train")


def external_rows(path):
    return _rows(path, "test")


def images(path, start, count, width, height):
    """Return a slice of the 2 Hz sampling grid, keeping original pixel dimensions."""
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-threads", "1", "-filter_threads", "1",
           "-i", str(path), "-map", "0:v:0", "-an", "-sn", "-dn", "-vf",
           f"fps=2:start_time=0,trim=start_frame={start}:end_frame={start+count}",
           "-fps_mode", "passthrough", "-sws_flags", "accurate_rnd+bitexact", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    out = subprocess.run(cmd, check=True, stdout=subprocess.PIPE).stdout
    step = 3*width*height
    if len(out) != step*count:
        raise ValueError("Unexpected frame size or count")
    for i in range(count):
        yield Image.frombytes("RGB", (width, height), out[i*step:(i+1)*step])


def prepare(folder, fold, download=False):
    """Store local RGB frames and verify all samples before publishing their manifest."""
    if fold not in ("train", "test"):
        raise ValueError("Expected train or test")
    folder = Path(folder).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    rows = []
    for clip in reference():
        if clip["fold"] != fold:
            continue
        path = folder / (clip["sequence"]+".mov")
        if path.exists():
            data = path.read_bytes()
        elif download:
            with urlopen(Request(clip["media"], headers={"User-Agent": AGENT}), timeout=60) as source:
                data = source.read(LIMIT+1)
        else:
            raise FileNotFoundError(f"Missing {path}, use --download")
        if len(data) > LIMIT or sha256(data).hexdigest() != clip["sha256"]:
            raise ValueError(f"Changed video, recheck {clip['url']}")
        if not path.exists():
            with path.open("xb") as out:
                out.write(data)
        frames = images(path, clip["start_ms"]//500, len(clip["frames"]), clip["width"], clip["height"])
        for row, image in zip(expected(clip), frames, strict=True):
            if sha256(image.tobytes()).hexdigest() != row["rgb"]:
                raise ValueError("Unexpected decoded RGB, check FFmpeg version")
            dest = folder / f"{row['sequence']}-{row['time_ms']}.png"
            # On subsequent runs verify cached pixels in _rows, never silently
            # overwrite a local change or a file of the same name.
            if not dest.exists():
                with dest.open("xb") as out:
                    image.save(out, format="PNG")
            rows.append(dict(row, path=str(dest)))
    output = folder / ("train.jsonl" if fold == "train" else "data.jsonl")
    with NamedTemporaryFile("w", dir=folder, encoding="utf-8", delete=False) as out:
        temp = Path(out.name)
        for row in rows:
            print(json.dumps(row, ensure_ascii=False), file=out)
    try:
        _rows(temp, fold)
        temp.replace(output)
    finally:
        temp.unlink(missing_ok=True)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--download", action="store_true")
    parser.add_argument("--fold", choices=("train", "test"), required=True)
    args = parser.parse_args()
    print(prepare(args.folder, args.fold, args.download))
