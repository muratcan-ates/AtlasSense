"""Prepare real cone views from Zandi et al., ROD-Dataset, Kaggle version 4.

Unpack https://www.kaggle.com/datasets/abtinzandi/obstacle-detection-dataset/versions/4
into DATA and run python ml/prepare_cones.py DATA. Use only the camera sequences
corresponding to A. Zandi's Traffic Cone collection (CC BY 4.0), referenced by
the release's citations.txt [49]. Retain that credit and the original terms
independently of the compiled dataset's MIT listing. The photos stay local.
Conversion: select non-consecutive views, map class 18, change YOLO centers to
top-left relative coordinates, and group repeated views before splitting.

For additional training-only composites run:
python ml/prepare_cones.py LVIS_DATA --paste-to COMPOSITE_DATA
Use LVIS_DATA prepared by prepare_objects.py with the LVIS v1 annotations.
These composites are approximate placements, never evaluation examples.
The donor and background links retain their CC BY or BY-SA 2.0 licenses.
The original LVIS segmentation annotations are CC BY 4.0, Gupta et al.
"""

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

SOURCE = 'ROD v4'
URL = 'https://universe.roboflow.com/abtin-zandi-fsruj/traffic-cone-cg3c7'
DATASET = 'https://www.kaggle.com/datasets/abtinzandi/obstacle-detection-dataset/versions/4'

# Reviewed ROD frame IDs from rename_map.csv. Each tuple groups a
# physical cone or related sequence, even across the original split folders.
# Exclude stock-library, product and untraceable images in the larger archive.
SCENES = [
    (8163, 19906, 8185, 8192, 8201, 8205),
    (8193, 8195, 8200),
    (8210, 8214, 8217, 8220),
    (8234, 8239, 8243),
    (8249, 8254, 8261),
    (8264, 8279, 8286, 8290, 8295),
    (8306, 8311, 8315),
    (8317, 8325, 19925, 8333, 19926),
    (9430,),
    (9658, 9660, 9662),
    (9693, 9697, 9702, 9706),
    (9872, 9877, 9881, 9883),
    (10586, 10587),
    (22675, 10595, 10599, 10601),
]


def boxes(path):
    for line in path.read_text(encoding='utf-8').splitlines():
        if not line.strip():
            continue
        category, cx, cy, w, h = map(float, line.split())
        if category != 18:
            continue
        x, y = max(cx - w / 2, 0), max(cy - h / 2, 0)
        right, bottom = min(cx + w / 2, 1), min(cy + h / 2, 1)
        if not (0 <= x < right <= 1 and 0 <= y < bottom <= 1):
            raise ValueError(f'Bad cone bounds in {path}')
        yield {'label': 'traffic cone', 'box': [x, y, right - x, bottom - y]}


def records(folder):
    data = folder / 'ROD-Dataset' / 'dataset'
    groups = {f'IMG_{n:05d}': scene[0] for scene in SCENES for n in scene}
    found = set()
    with (data / 'rename_map.csv').open(newline='', encoding='utf-8') as stream:
        for row in csv.DictReader(stream):
            key = row['new_stem']
            if key not in groups:
                continue
            split = row['split']
            if split not in ('train', 'valid', 'test'):
                raise ValueError(f'Unexpected ROD identifier {split}/{key}')
            path = data / split / 'images' / (key + '.jpg')
            labels = list(boxes(data / split / 'labels' / (key + '.txt')))
            if not labels:
                continue
            if not path.is_file():
                raise FileNotFoundError(path)
            if key in found:
                raise ValueError(f'Repeated camera frame {key}')
            found.add(key)
            yield {
                'path': str(path),
                'id': key,
                'source': SOURCE,
                'group': f'{SOURCE}/sequence-{groups[key]}',
                'url': URL,
                'release': DATASET,
                'original': row['old_stem'],
                'credit': 'Abtin Zandi, Traffic Cone. ROD-Dataset, Zandi et al. (2026).',
                'license': 'CC BY 4.0',
                'license_url': 'https://creativecommons.org/licenses/by/4.0/',
                'reviewed': ['traffic cone'],
                'boxes': labels,
            }
    if missing := groups.keys() - found:
        raise ValueError(f'Missing camera frames. Check ROD v4: {sorted(missing)}')


# Manually selected full cone masks as (LVIS annotation ID, COCO image ID).
# Ground images expose a road or path. Reject placements intersecting any
# annotated object, including earlier inserts into the same background.
# fmt: off
MASKS = [
    (87193, 394251), (87195, 394251), (87199, 394251), (87206, 394251), (120920, 418701),
    (145710, 232262), (169440, 111030), (169441, 111030), (208311, 126046), (213455, 334743),
    (213456, 334743), (229309, 477846), (273071, 176278), (273073, 176278), (307123, 276009),
    (341195, 416729), (346374, 96894), (346375, 96894), (387709, 411705), (387710, 411705),
    (387711, 411705), (407903, 116771), (407904, 116771), (407906, 116771), (407907, 116771),
    (416309, 34820), (431676, 246700), (456311, 526441), (471465, 364491), (480946, 313786),
    (480947, 313786), (504002, 373128), (504003, 373128), (504004, 373128), (658502, 218649),
    (658506, 218649), (690874, 397599), (712891, 17183), (734756, 256576), (745814, 481571),
    (745817, 481571), (755695, 376084), (812046, 469781), (812047, 469781), (843606, 570852),
    (848491, 42578), (897053, 31057), (897054, 31057), (897055, 31057), (897056, 31057),
    (897057, 31057), (978420, 265557), (1030821, 249804), (1033320, 23695), (1033321, 23695),
    (1035333, 269103), (1035337, 269103), (1040700, 346653), (1040704, 346653), (1040709, 346653),
    (1072501, 151587), (1072503, 151587), (1083918, 131952), (1118688, 222036), (1143108, 496362),
    (1156760, 156682), (1221421, 440015), (1246853, 435929), (1246854, 435929), (28703, 577976),
    (28704, 577976), (28705, 577976), (28710, 577976), (97867, 252811), (120951, 21786),
    (120952, 21786), (171728, 500900), (171730, 500900), (208629, 36939), (214514, 534034),
    (214519, 534034),
]
GROUNDS = [
    761, 11004, 17183, 23695, 53956, 56963, 73163, 83624, 96303, 107884, 116771, 123770,
    126822, 131952, 151587, 152711, 156682, 157019, 176278, 215481, 218649, 227205, 235644, 240586,
    242592, 252811, 253538, 256576, 265584, 276009, 307182, 317687, 347496, 354131, 376084, 378747,
    382342, 388818, 397599, 411705, 412011, 418701, 423052, 423776, 430192, 435929, 441720, 454776,
    454864, 457725, 464092, 473222, 477846, 496362, 500900, 506126, 506664, 519347, 520326, 523957,
    551907, 562863, 563947, 572439, 573085, 573930, 577976,
]
# fmt: on


def overlap(a, b):
    x, y, w, h = a
    u, v, s, t = b
    return x < u + s + 2 and u < x + w + 2 and y < v + t + 2 and v < y + h + 2


def cutout(row, annotation):
    with Image.open(row['path']) as source:
        image = source.convert('RGB')
    alpha = Image.new('L', image.size)
    draw = ImageDraw.Draw(alpha)
    for part in annotation['segmentation']:
        draw.polygon(part, fill=255)
    image.putalpha(alpha)
    return image.crop(alpha.getbbox())


def composite(image, obstacles, patch, random):
    w, h = image.size
    # Sample the lower part of a road scene. Scale up toward the viewer.
    for _ in range(45):
        base = random.uniform(0.72, 0.96)
        height = round(h * random.uniform(0.046, 0.124) * (base - 0.40) / 0.46)
        width = round(patch.width * height / patch.height)
        if width < 6 or height < 12 or width > w * 0.14:
            continue
        x, y = random.randrange(4, w - width - 3), round(h * base) - height
        rect = [x, y, width, height]
        if any(overlap(rect, box) for box in obstacles):
            continue
        obj = patch.resize((width, height), Image.Resampling.LANCZOS)
        if random.random() < 0.5:
            obj = ImageOps.mirror(obj)
        obj = ImageEnhance.Brightness(obj).enhance(random.uniform(0.83, 1.12))
        # Soften the contact shadow and antialias the alpha boundary.
        shadow = Image.new('L', (width + 8, 10))
        ImageDraw.Draw(shadow).ellipse((2, 3, width + 6, 7), fill=92)
        image.paste(
            (18, 17, 16),
            (x - 4, y + height - 5, x + width + 4, y + height + 5),
            shadow.filter(ImageFilter.GaussianBlur(1.3)),
        )
        image.paste(obj, (x, y), obj.getchannel('A').filter(ImageFilter.GaussianBlur(0.4)))
        obstacles.append(rect)
        return [x / w, y / h, width / w, height / h]


def credit(row):
    return {k: row[k] for k in ('id', 'url', 'license', 'license_url', 'flickr_page')}


def create_paste(folder, output):
    from features import read_rows
    from prepare_objects import items

    if folder == output:
        raise ValueError('Use a separate destination for training composites')
    annotations = (a for split in ('train', 'val') for a in items(folder, split, 'annotations'))
    rows = {
        int(r['id']): r
        for r in read_rows([folder / 'data.jsonl'])
        if r['fold'] == 'train' and r['source'] == 'LVIS v1' and 'traffic cone' in r['reviewed']
    }
    targets = set(MASKS)
    masks, occupied = {}, defaultdict(list)
    for a in annotations:
        key = a['image_id']
        if key not in rows:
            continue
        occupied[key].append(a['bbox'])
        pair = a['id'], key
        if pair in targets and a['category_id'] == 298:
            masks[pair] = cutout(rows[key], a)
    if targets != masks.keys() or not set(GROUNDS) <= rows.keys():
        raise ValueError('LVIS split or annotations differ. Training sources required.')
    rng = Random(601)
    output.mkdir(exist_ok=True, parents=True)
    records = []
    for attempt in range(len(GROUNDS) * 12):
        key = GROUNDS[attempt % len(GROUNDS)]
        background = rows[key]
        with Image.open(background['path']) as source:
            image = source.convert('RGB')
        occupied_boxes = occupied[key].copy()
        pasted = []
        additions = []
        for _ in range(rng.randint(1, 3)):
            mask = rng.choice(MASKS)
            if mask[1] == key:
                continue
            box = composite(image, occupied_boxes, masks[mask], rng)
            if box is not None:
                pasted.append(dict(annotation=mask[0], **credit(rows[mask[1]])))
                additions.append({'label': 'traffic cone', 'box': box})
        if not additions:
            continue
        name = f'{key:012d}-{attempt:04d}'
        path = output / (name + '.jpg')
        image.save(path, quality=95, subsampling=0)
        # Reuse the background's original group key. All donors were likewise
        # verified as training rows before their pixels were read.
        records.append(
            {
                'path': str(path),
                'id': name,
                'source': 'LVIS cone composite',
                'group': background['key'],
                'reviewed': ['traffic cone'],
                'boxes': background['boxes'] + additions,
                'url': background['url'],
                'background': credit(background),
                'donors': pasted,
            }
        )
        if len(records) == 250:
            break
    if len(records) != 250:
        raise ValueError('Not enough unobstructed ground')
    (output / 'data.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in records), encoding='utf-8')
    print(len(records), 'frames,', sum(len(r['donors']) for r in records), 'pasted cones')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--output', type=Path)
    mode.add_argument(
        '--paste-to', type=Path, help='Source must be prepared LVIS_DATA, destination a new directory'
    )
    args = parser.parse_args()
    if args.paste_to:
        create_paste(args.folder.resolve(), args.paste_to.resolve())
        return
    rows = list(records(args.folder.resolve()))
    output = args.output or args.folder / 'data.jsonl'
    output.write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
    print(f'{len(rows)} cone images in {len(SCENES)} groups written to {output}')


if __name__ == '__main__':
    main()
