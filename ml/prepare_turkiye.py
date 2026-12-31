"""Prepare the AtlasSense Türkiye sample from Wikimedia Commons.

Run python ml/prepare_turkiye.py /path/to/local-data --download once. Omit
--download to verify an existing images/<Commons page ID>.jpg collection.
The adjacent turkiye.jsonl provides author, file page, image URL, license
and hash for each photo. Keep those credits and each file's original terms
when reusing the images. The photos are not distributed with the MIT code.

Boxes were manually drawn on uncropped previews. They use normalized left,
top, width, height. Storefront covers visible shop signs, ads and display
windows, following CMP. Entrance means a visible exterior doorway, without
any assumption of accessibility. Small or occluded details may be missed.
Only classes listed in 'reviewed' have been checked. Empty boxes are valid
negatives for those classes. Keep related street views in the same group.
"""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

LABELS = Path(__file__).with_name('turkiye.jsonl')
AGENT = 'AtlasSense/0.6 (https://github.com/muratcan-ates/AtlasSense; training data)'


def prepare(folder, download, external=False):
    images = folder / 'images'
    images.mkdir(parents=True, exist_ok=True)
    source = LABELS.with_name("turkiye-external.jsonl") if external else LABELS
    for line in source.read_text(encoding='utf-8').splitlines():
        row = json.loads(line)
        url = urlsplit(row['image'])
        if not row['id'].isdecimal() or url.scheme != 'https' or url.hostname not in {
                'thumb.wikimedia.org', 'upload.wikimedia.org'}:
            raise ValueError(f"Unexpected Commons record: {row['id']}")
        path = images / (row['id'] + '.jpg')
        if path.exists():
            data = path.read_bytes()
        elif download:
            request = Request(row['image'], headers={'User-Agent': AGENT})
            with urlopen(request, timeout=45) as response:
                data = response.read(8 * 1024 * 1024)
        else:
            raise FileNotFoundError(f'Missing {path}. Use --download to fetch the photos.')
        if sha256(data).hexdigest() != row['sha256']:
            raise ValueError(f"Image changed. Recheck the annotations against {row['url']}")
        if not path.exists():
            path.write_bytes(data)
        if external:
            row["external_test"] = True
        yield dict(row, path=str(path), source='Türkiye')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, help='Local dataset directory')
    parser.add_argument('--download', action='store_true', help='Fetch missing images from Commons')
    parser.add_argument('--external', action='store_true', help='Independent evaluation photos only')
    args = parser.parse_args()
    rows = list(prepare(args.folder.resolve(), args.download, args.external))
    output = args.folder / ('external.jsonl' if args.external else 'data.jsonl')
    output.write_text(''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows),
                      encoding='utf-8')
    counts = Counter(obj['label'] for row in rows for obj in row['boxes'])
    print(f'{output}: {len(rows)} images, {dict(counts)}')


if __name__ == '__main__':
    main()
