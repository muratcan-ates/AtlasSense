"""Build a local JSONL manifest from the CMP Facade Database (CC BY-SA).

Download CMP_facade_DB_base.zip and CMP_facade_DB_extended.zip from
https://cmp.felk.cvut.cz/~tylecr1/facade/ and unpack both into one directory
containing base/ and extended/. Run python ml/prepare_facades.py /path/to/CMP
to write /path/to/CMP/data.jsonl. Keep the data separate from the MIT code.

Credit Radim Tyleček and Radim Šára, "Spatial Pattern Templates for Recognition
of Objects with Regular Structure", GCPR 2013. Preserve upstream attribution
and ShareAlike terms for redistributed data. This conversion selects two XML
labels, renames them and changes the coordinate format. CMP 'door' describes
an entrance. 'shop' includes display windows, signs and ads, so 'storefront'
is a visual cue only. Keep images with no target boxes as background examples.
"""

import argparse
import json
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree

SOURCE = 'https://cmp.felk.cvut.cz/~tylecr1/facade/'
CLASSES = {4: ('door', 'entrance'), 12: ('shop', 'storefront')}


def boxes_from_xml(path):
    # CMP stores adjacent <object> elements without a document root.
    root = ElementTree.fromstring('<root>' + path.read_text(encoding='utf-8') + '</root>')
    for obj in root.findall('object'):
        class_id = int(obj.findtext('label'))
        if class_id not in CLASSES:
            continue
        original, label = CLASSES[class_id]
        if obj.findtext('labelname').strip() != original:
            raise ValueError(f'Inconsistent class {class_id} in {path}')
        # CMP x is the normalized image row, y is the normalized column.
        top, bottom = (float(v.text) for v in obj.findall('points/x'))
        left, right = (float(v.text) for v in obj.findall('points/y'))
        if not (0 <= left < right <= 1 and 0 <= top < bottom <= 1):
            raise ValueError(f'Invalid {original} bounds in {path}')
        yield {'label': label, 'box': [left, top, right-left, bottom-top]}


def records(folder):
    for subset, prefix, count in [('base', 'b', 378), ('extended', 'x', 228)]:
        for index in range(1, count+1):
            image = folder / subset / f'cmp_{prefix}{index:04d}.jpg'
            if not image.is_file():
                raise FileNotFoundError(f'Missing {image}. Extract both official archives first.')
            yield {
                'path': str(image), 'source': 'CMP Facade Database', 'id': image.name,
                'url': f'{SOURCE}CMP_facade_DB_{subset}.zip#{subset}/{image.name}',
                'boxes': list(boxes_from_xml(image.with_suffix('.xml'))),
            }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, help='Extracted CMP directory')
    parser.add_argument('--output', type=Path, help='Default: <folder>/data.jsonl')
    args = parser.parse_args()
    rows = list(records(args.folder.resolve()))
    output = args.output or args.folder / 'data.jsonl'
    output.write_text(''.join(json.dumps(row) + '\n' for row in rows), encoding='utf-8')
    counts = Counter(box['label'] for row in rows for box in row['boxes'])
    negatives = sum(not row['boxes'] for row in rows)
    print(f'{output}: {len(rows)} images ({negatives} background), {dict(counts)}')


if __name__ == '__main__':
    main()
