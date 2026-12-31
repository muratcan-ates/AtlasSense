"""Select local traffic cones and waste bins from LVIS v1 / COCO 2017.

Install ijson (tested with 3.6.0) to stream the large annotation files.
Put lvis_v1_train.json.zip and lvis_v1_val.json.zip from
https://www.lvisdataset.org/dataset in DATA. Plain JSON is accepted too.
Run python ml/prepare_objects.py DATA --list-urls to print selected JPEG URLs.
Place the corresponding COCO files under DATA/train2017 and DATA/val2017.
Run python ml/prepare_objects.py DATA to write DATA/data.jsonl.

LVIS annotations by Agrim Gupta, Piotr Dollár and Ross Girshick (CC BY 4.0).
Changes: subset, renamed classes, clipped and normalized bounding boxes.
The images retain individual Flickr licenses. Keep the attribution links.
The LVIS split is provenance, separate from AtlasSense's own grouped split.
"""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
from zipfile import ZipFile

import ijson


LABELS = {298: 'traffic cone', 23: 'trash can'}
LICENSES = {4: 'BY', 5: 'BY-SA'}
# Street-scene cues: bus, taxi, car, parking meter, pickup, school bus,
# stop/street sign, streetlight, traffic light, truck.
STREET = {173, 178, 207, 766, 800, 922, 1019, 1026, 1027, 1112, 1123}
COCO = 'https://s3.amazonaws.com/images.cocodataset.org'


def items(folder, split, section):
    name = f'lvis_v1_{split}.json'
    if (folder / name).is_file():
        with (folder / name).open('rb') as src:
            yield from ijson.items(src, section + '.item', use_float=True)
    else:
        with ZipFile(folder / (name + '.zip')) as archive, archive.open(name) as src:
            yield from ijson.items(src, section + '.item', use_float=True)


def record(folder, split, image, annotations):
    w, h = image['width'], image['height']
    boxes = []
    for category, (x, y, width, height) in annotations:
        left, top = max(x/w, 0), max(y/h, 0)
        right, bottom = min((x+width)/w, 1), min((y+height)/h, 1)
        if right <= left or bottom <= top:
            raise ValueError(f"Empty box in COCO image {image['id']}")
        boxes.append({'label': LABELS[category], 'box': [left, top, right-left, bottom-top]})

    # LVIS does not annotate every class in every image. Missing is not negative.
    covered = set(image['neg_category_ids']) - set(image['not_exhaustive_category_ids'])
    covered.update(category for category, _ in annotations)
    reviewed = [label for category, label in LABELS.items() if category in covered]
    stem = f"{image['id']:012d}"
    subset = image['coco_url'].split('/')[-2]
    if subset not in ('train2017', 'val2017'):
        raise ValueError(f'Unexpected COCO directory for {stem}')
    path = f'{subset}/{stem}.jpg'
    license_code = LICENSES[image['license']]
    flickr_id = image['flickr_url'].split('/')[-1].split('_')[0]
    return {
        'path': str(folder / path), 'source': 'LVIS v1', 'id': stem,
        'url': f'{COCO}/{path}', 'lvis_split': split,
        'license': f'CC {license_code} 2.0',
        'license_url': f'https://creativecommons.org/licenses/{license_code.lower()}/2.0/',
        'flickr_page': f'https://www.flickr.com/photo.gne?id={flickr_id}',
        'flickr_url': image['flickr_url'], 'reviewed': reviewed, 'boxes': boxes,
    }


def size(row, label):
    # Prefer examples with both enough width and height to survive downsampling.
    return max((min(b['box'][2]/.08, b['box'][3]/.14)
                for b in row['boxes'] if b['label'] == label), default=0)


def select(folder, split, positives, negatives):
    boxes = defaultdict(list)
    street = set()
    for annotation in items(folder, split, 'annotations'):
        category, key = annotation['category_id'], annotation['image_id']
        if category in LABELS:
            boxes[key].append((category, annotation['bbox']))
        if category in STREET:
            street.add(key)
    candidates, background, selected = [], [], {}
    for image in items(folder, split, 'images'):
        key = image['id']
        if image['license'] not in LICENSES:
            continue
        if key not in boxes and LABELS.keys().isdisjoint(image['neg_category_ids']):
            continue
        row = record(folder, split, image, boxes.get(key, []))
        if row['boxes']:
            candidates.append(row)
        else:
            if len(row['reviewed']) == len(LABELS):
                selected[row['id']] = row
            if key in street:
                background.append(row)
    for label in LABELS.values():
        ranked = sorted((r for r in candidates if size(r, label)),
                        key=lambda r: (-size(r, label), r['id']))
        empty = sorted((r for r in background if label in r['reviewed']), key=lambda r: r['id'])
        for row in ranked[:positives] + empty[:negatives]:
            selected[row['id']] = row
    return list(selected.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--list-urls', action='store_true')
    args = parser.parse_args()
    folder = args.folder.resolve()
    rows = select(folder, 'train', 320, 16) + select(folder, 'val', 80, 4)
    rows.sort(key=lambda r: r['id'])
    if args.list_urls:
        for row in rows:
            print(row['url'])
        return
    for row in rows:
        if not Path(row['path']).is_file():
            raise FileNotFoundError(f"Missing {row['path']} from {row['url']}")
    output = args.output or folder / 'data.jsonl'
    output.write_text(''.join(json.dumps(row) + '\n' for row in rows), encoding='utf-8')
    counts = Counter(b['label'] for row in rows for b in row['boxes'])
    print(f'{output}: {len(rows)} images, {dict(counts)}')


if __name__ == '__main__':
    main()
