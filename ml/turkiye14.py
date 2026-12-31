"""Prepare the separate v0.14 Türkiye street check. See turkiye14.md.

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
REFERENCE = HERE/"turkiye14.jsonl"
REFERENCE_SHA = "e9cbaa0782fa0862b27ca36e1968ed3dfcf4e32ec9ead251321bf5c542e03954"
LIMIT = 8*1024*1024
AGENT = "AtlasSense/0.14 (https://github.com/muratcan-ates/AtlasSense; dataset evaluation)"


def _check_separation(rows, earlier):
    for key in ("id", "title", "sha256", "group"):
        values = [r[key] for r in rows]
        if len(set(values)) != len(rows) or set(values).intersection(r[key] for r in earlier):
            raise ValueError("Repeated scene, photo or ID in Türkiye v0.14")


def reference():
    data = REFERENCE.read_bytes()
    if sha256(data).hexdigest() != REFERENCE_SHA:
        raise ValueError("Türkiye v0.14 evaluation labels or credits changed")
    rows = list(map(json.loads, data.decode("utf-8").splitlines()))
    earlier = [json.loads(line) for file in ("turkiye.jsonl", "turkiye-external.jsonl")
               for line in (HERE/file).read_text(encoding="utf-8").splitlines()]
    _check_separation(rows, earlier)
    for r in rows:
        url = urlsplit(r["image"])
        if (not r["id"].isdecimal() or url.scheme != "https" or url.hostname not in
                {"thumb.wikimedia.org", "upload.wikimedia.org"} or r.get("external_test") is not True):
            raise ValueError("Expected a Commons image for evaluation only")
    return rows


def external_rows(path):
    """Verify the source bytes, annotations and credits before scoring."""
    expected = {r["id"]: r for r in reference()}
    rows = list(read_rows([Path(path)]))
    if not rows or len(rows) != len(expected):
        raise ValueError("Incomplete Türkiye v0.14 set")
    for row in rows:
        ref = expected.get(row["id"])
        if (not ref or row.get("source") != "Türkiye" or row["fold"] != "test"
                or row["digest"] != ref["sha256"] or row.get("external_test") is not True
                or any(row.get(k) != v for k, v in ref.items())):
            raise ValueError("Changed Türkiye v0.14 photo, label, split or credit")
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
        records.append(dict(row, path=str(dest), source="Türkiye"))
    output = folder/"external14.jsonl"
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
