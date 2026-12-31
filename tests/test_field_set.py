"""Local-only field-set checks using generated fixtures."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

from PIL import Image
from PIL.PngImagePlugin import PngInfo

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"ml"))
from field_set import field_rows, prepare
from metrics import match


class FieldTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.src = root/"incoming"
        self.src.mkdir()
        self.output = root/"prepared"
        self.manifest = self.src/"pairs.jsonl"
        self.pairs = []
        for i, ext in enumerate(("jpg", "png", "webp")):
            folder = self.src/str(i)
            folder.mkdir()
            frame = Image.new("RGB", (1536, 20), (60*i, 10, 25))
            image = folder/("private-label."+ext)
            exif = Image.Exif()
            exif[274], exif[315] = 6, "private-caption"
            frame.save(image, exif=exif)
            labels = folder/"AtlasSense-etiketler.json"
            boxes = [dict(label="entrance", box=[.1, .2, .3, .4])] if i else []
            labels.write_text(json.dumps(dict(version=1, reviewed=["entrance"], boxes=boxes)))
            self.pairs.append(dict(path=image.relative_to(self.src).as_posix(),
                                   annotations=labels.relative_to(self.src).as_posix(),
                                   group="private-scene-"+str(i//2)))

    def build(self, rows):
        self.manifest.write_text("".join(json.dumps(r)+"\n" for r in rows), encoding="utf-8")
        return prepare(self.manifest, self.output)

    def test_images_are_oriented_metadata_free_and_no_names_leak(self):
        manifest = self.build(self.pairs)
        self.assertEqual(manifest, self.output/"data.jsonl")
        rows = field_rows(manifest)
        self.assertEqual([r["group"] for r in rows], ["g000001", "g000001", "g000002"])
        for p in self.output.iterdir():
            self.assertNotIn(b"private-", p.read_bytes())
            self.assertNotIn(str(self.src).encode(), p.read_bytes())
            self.assertNotIn("private", p.name)
        for r in rows:
            self.assertEqual(r["fold"], "test")
            self.assertIs(r["external_test"], True)
            self.assertEqual(r["reviewed"], ["entrance"])
            with Image.open(r["path"]) as image:
                self.assertEqual(image.mode, "RGB")
                self.assertEqual(image.size, (10, 768))
                self.assertEqual(image.info, {})
                self.assertFalse(image.getexif())
        self.assertEqual(rows[0]["boxes"], [])
        guess = dict(label="entrance", box=[.1, .2, .3, .4], score=.8)
        self.assertEqual(match(rows, [[guess], [], []], "entrance")["events"], [(.8, 0, 0)])
        self.assertEqual(match(rows, [[], [], []], "storefront")["images"], 0)

    def test_rejects_shared_files_or_same_pixels_with_different_metadata(self):
        a, b, c = self.pairs
        for pair in (dict(b, path=a["path"]), dict(b, annotations=a["annotations"])):
            with self.assertRaises(ValueError):
                self.build([a, pair])
            self.assertFalse(self.output.exists())
        meta = PngInfo()
        meta.add_text("Comment", "different")
        for index, item in enumerate((b, c)):
            Image.new("RGB", (10, 10)).save(self.src/item["path"], format="PNG", pnginfo=meta if index else None)
        with self.assertRaisesRegex(ValueError, "Repeated frame"):
            self.build([b, c])
        self.assertFalse(self.output.exists())

    def test_pair_paths_stay_inside_manifest_folder(self):
        item = self.pairs[0]
        image = self.src/item["path"]
        (self.src/"link").symlink_to(image)
        (self.src/"alias").hardlink_to(image)
        for bad in (str(image), "../incoming/"+item["path"], "link", "0/../link", "C:/x", "0", ""):
            with self.subTest(path=bad), self.assertRaises(ValueError):
                self.build([dict(item, path=bad)])
        with self.assertRaisesRegex(ValueError, "separate files"):
            self.build([item, dict(self.pairs[1], path="alias")])
        self.assertFalse(self.output.exists())

    def test_strict_schema_and_invalid_second_pair_leave_no_output(self):
        a, b, _ = self.pairs
        for records in ([], [dict(a, group=" ")], [dict(a, split="train")], [dict(path="x")]):
            with self.assertRaises(ValueError):
                self.build(records)
        (self.src/b["annotations"]).write_text('{"version":1,"reviewed":[],"boxes":[]}')
        with self.assertRaises(ValueError):
            self.build([a, b])
        self.assertFalse(self.output.exists())

    def test_existing_set_is_safe_and_swapped_labels_or_image_are_rejected(self):
        manifest = self.build(self.pairs)
        before = manifest.read_bytes()
        with self.assertRaises(FileExistsError):
            self.build(self.pairs[:1])
        self.assertEqual(manifest.read_bytes(), before)
        for filename in ("000001.png", "000001.json"):
            path = self.output/filename
            original = path.read_bytes()
            path.write_bytes((self.output/filename.replace("1", "2")).read_bytes())
            with self.assertRaises(ValueError):
                field_rows(manifest)
            path.write_bytes(original)
        manifest.write_bytes(before.replace(b"true", b"false"))
        with self.assertRaises(ValueError):
            field_rows(manifest)


if __name__ == "__main__":
    unittest.main()
