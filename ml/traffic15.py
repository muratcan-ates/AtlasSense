"""Prepare the separate v0.15 traffic cone check. See traffic15.md.

The included manifest contains only source metadata and AI-assisted annotations.
Photos stay local. One explicitly held-out record per physical scene.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from features import read_rows

HERE = Path(__file__).resolve().parent
REFERENCE = HERE/"traffic15.jsonl"
REFERENCE_SHA = "29228530400a52e2cf50dcf91be13582e9f8e6ec2e73e1bef151beef6b4d26f8"
LIMIT = 8*1024*1024
AGENT = "AtlasSense/0.15 (https://github.com/muratcan-ates/AtlasSense; dataset evaluation)"


def _check_separation(rows, earlier):
    for key in ("id", "title", "sha256", "group"):
        values = [r[key] for r in rows]
        if len(set(values)) != len(rows) or set(values).intersection(r[key] for r in earlier):
            raise ValueError("Repeated scene, photo or ID in Commons cones v0.15")


def reference():
    data = REFERENCE.read_bytes()
    if sha256(data).hexdigest() != REFERENCE_SHA:
        raise ValueError("Commons cones v0.15 evaluation labels or credits changed")
    rows = list(map(json.loads, data.decode("utf-8").splitlines()))
    earlier = [json.loads(line) for file in ("turkiye.jsonl", "turkiye-external.jsonl", "turkiye14.jsonl")
               for line in (HERE/file).read_text(encoding="utf-8").splitlines()]
    _check_separation(rows, earlier)
    for r in rows:
        url = urlsplit(r["image"])
        if (r.get("reviewed") != ["traffic cone"] or any(b["label"] != "traffic cone" for b in r["boxes"])
                or not r["id"].isdecimal() or url.scheme != "https" or url.hostname not in
                {"thumb.wikimedia.org", "upload.wikimedia.org"} or r.get("external_test") is not True):
            raise ValueError("Expected a Commons image for evaluation only")
    return rows


def external_rows(path):
    """Verify the source bytes, annotations and credits before scoring."""
    expected = {r["id"]: r for r in reference()}
    rows = list(read_rows([Path(path)]))
    if not rows or len(rows) != len(expected):
        raise ValueError("Incomplete Commons cones v0.15 set")
    for row in rows:
        ref = expected.get(row["id"])
        if (not ref or row.get("source") != "Commons cones" or row["fold"] != "test"
                or row["digest"] != ref["sha256"] or row.get("external_test") is not True
                or any(row.get(k) != v for k, v in ref.items())):
            raise ValueError("Changed Commons cones v0.15 photo, label, split or credit")
    return rows


def prepare(folder, download=False):
    folder = Path(folder).resolve()
    images = folder/"images"
    images.mkdir(exist_ok=True, parents=True)
    records = []
    for row in reference():
        dest = images/(row["id"]+".jpg")
        if dest.exists():
            data = dest.read_bytes()
        elif download:
            request = Request(row["image"], headers={"User-Agent": AGENT})
            with urlopen(request, timeout=45) as response:
                data = response.read(LIMIT+1)
        else:
            raise FileNotFoundError(f"Missing {dest}. Use --download to fetch the photos.")
        if len(data) > LIMIT or sha256(data).hexdigest() != row["sha256"]:
            raise ValueError(f"Image changed. Recheck against {row['url']}")
        if not dest.exists():
            with dest.open("xb") as stream:
                stream.write(data)
        records.append(dict(row, path=str(dest), source="Commons cones"))
    output = folder/"traffic15.jsonl"
    with NamedTemporaryFile("w", dir=folder, encoding="utf-8", delete=False) as temp:
        pending = Path(temp.name)
        for record in records:
            print(json.dumps(record, ensure_ascii=False), file=temp)
    try:
        external_rows(pending)
        pending.replace(output)
    finally:
        pending.unlink(missing_ok=True)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--download", action="store_true", help="Fetch missing Commons photos")
    args = parser.parse_args()
    print(prepare(args.folder, args.download))
