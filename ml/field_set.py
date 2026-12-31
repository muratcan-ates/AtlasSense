"""Prepare a private evaluation-only photo set. See field-set.md for consent and limits."""
import argparse
from hashlib import sha256
import json
from pathlib import Path, PureWindowsPath
from tempfile import TemporaryDirectory

from PIL import Image

from review_eval import annotations, photo, unique_fields

SOURCE = "AtlasSense field"


def _records(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected a local manifest")
    with path.open("rb") as stream:
        for i, line in enumerate(iter(lambda: stream.readline(65537), b""), 1):
            if len(line) > 65536:
                raise ValueError("Oversized manifest record")
            record = json.loads(line.decode("utf-8"), object_pairs_hook=unique_fields)
            if not isinstance(record, dict) or not isinstance(record.get("group"), str) or not record["group"].strip():
                raise ValueError("Expected an explicit scene group")
            yield f"{i:06d}", record


def _file(root, name, used):
    if (not isinstance(name, str) or not name or "\\" in name or ":" in name or
            PureWindowsPath(name).anchor or any(p in ("", ".", "..") for p in name.split("/"))):
        raise ValueError("Expected a relative file inside the manifest folder")
    path = root
    for part in name.split("/"):
        path /= part
        if path.is_symlink():
            raise ValueError("Symlinks are not supported")
    if not path.is_file() or not path.resolve().is_relative_to(root):
        raise ValueError("Missing or nonlocal file")
    stat = path.stat()
    key = stat.st_dev, stat.st_ino
    if key in used:
        raise ValueError("Each pair must use separate files")
    used.add(key)
    return path


def _record(index, group, image, labels):
    return dict(source=SOURCE, id=index, group=group, external_test=True,
                path=index+".png", annotations=index+".json",
                sha256=sha256(image.read_bytes()).hexdigest(),
                labels_sha256=sha256(labels.read_bytes()).hexdigest())


def prepare(manifest, output):
    """Validate original pairs and publish a new local directory only on success."""
    manifest, output = Path(manifest), Path(output)
    if output.exists() or output.is_symlink():
        raise FileExistsError("Choose a new output folder")
    root = manifest.parent.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    used, seen, groups = set(), set(), {}
    with TemporaryDirectory(dir=output.parent) as folder:
        temp = Path(folder)
        with (temp/"data.jsonl").open("x", encoding="utf-8") as stream:
            for index, src in _records(manifest):
                if set(src) != {"path", "annotations", "group"}:
                    raise ValueError("Expected path, annotations and group")
                original = _file(root, src["path"], used)
                doc = annotations(_file(root, src["annotations"], used))
                group = groups.setdefault(src["group"].strip(), f"g{len(groups)+1:06d}")
                image, labels = temp/(index+".png"), temp/(index+".json")
                with photo(original) as frame:
                    # Recreate from RGB pixels so no input metadata reaches the PNG.
                    Image.frombytes("RGB", frame.size, frame.tobytes()).save(image, format="PNG")
                labels.write_text(json.dumps(dict(version=1, **doc)), encoding="utf-8")
                row = _record(index, group, image, labels)
                if row["sha256"] in seen:
                    raise ValueError("Repeated frame after orientation and resizing")
                seen.add(row["sha256"])
                stream.write(json.dumps(row)+"\n")
        if not seen:
            raise ValueError("Empty manifest")
        temp.rename(output)
    return output/"data.jsonl"


def field_rows(path):
    """Read a prepared evaluation set, verifying the pair, labels and test-only flag."""
    path = Path(path)
    root = path.parent.resolve()
    rows, seen, used, groups = [], set(), set(), {}
    for index, record in _records(path):
        image = _file(root, index+".png", used)
        labels = _file(root, index+".json", used)
        group = groups.setdefault(record["group"], f"g{len(groups)+1:06d}")
        if image.stat().st_size > 20_000_000 or labels.stat().st_size > 65536:
            raise ValueError("Oversized prepared pair")
        if record.get("external_test") is not True or record != _record(index, group, image, labels):
            raise ValueError("Changed field pair or invalid evaluation manifest")
        if record["sha256"] in seen:
            raise ValueError("Repeated field photo")
        seen.add(record["sha256"])
        rows.append(dict(source=SOURCE, id=index, key=SOURCE+"/"+index, path=str(image),
                         group=group, digest=record["sha256"], fold="test", external_test=True,
                         **annotations(labels)))
    if not rows:
        raise ValueError("Empty field set")
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    try:
        data = field_rows(prepare(args.manifest, args.output))
    except Exception:
        # Pillow errors and filesystem exceptions can reveal the original names.
        parser.error("Saha seti hazırlanamadı. Dosya çiftlerini, tekrarları ve yeni çıktı klasörünü kontrol edin.")
    print(json.dumps({"frames": len(data), "groups": len({r["group"] for r in data})}))
