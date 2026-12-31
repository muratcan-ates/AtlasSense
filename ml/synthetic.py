"""Render independent street scenes and normalized visible bounding boxes.

    python ml/synthetic.py ml/data/synthetic --count 650 --seed 500

Requires Python 3.10+, Pillow >= 10.1 and NumPy. No downloaded assets.
The synthetic split is for training and debugging, not real-world evaluation.
"""
import argparse
import json
from pathlib import Path
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 768, 576  # Draw at twice the output resolution.
CONE, BIN, SHOP, DOOR = 'traffic cone', 'trash can', 'storefront', 'entrance'
PAINT = ('#236667', '#815138', '#922e31', '#476193', '#416134', '#dba930',
         '#353339', '#dbd7c3', '#767975', '#4e382a', '#36625d', '#344154')
WALLS = ('#bda689', '#b4bbc0', '#cb966d', '#e6decf', '#cdbaa9', '#96887e',
         '#c08070', '#c5c19c', '#a0aea2', '#a3acba', '#d5be8a', '#907666')
DARK = (28, 31, 34)
WHITE = (240, 237, 224)


def rgb(hex_color):
    return tuple(bytes.fromhex(hex_color[1:]))


def shade(color, factor):
    return tuple(min(255, int(c * factor)) for c in color)


def choose(r, colors=PAINT):
    return rgb(r.choice(colors))


def text(draw, r, area, string, color):
    x, y, w, h = area
    size = max(7, int(min(h*.76, w*1.4/len(string))))
    draw.text((x+w/2, y+h/2), string, font=ImageFont.load_default(size=size),
              fill=color, anchor='mm', stroke_width=r.randrange(2))


def glass(draw, r, x, y, w, h, frame, display=False):
    """Recessed glass, reflected sky, mullions and merchandise silhouettes."""
    tint = choose(r, ('#56727a', '#363e42', '#5a6568', '#aab9bc', '#655d50', '#2e383f'))
    draw.rectangle((x, y, x+w, y+h), frame)
    border = max(3, w//22)
    x, y, w, h = x+border, y+border, w-2*border, h-2*border
    draw.rectangle((x, y, x+w, y+h), tint)
    draw.rectangle((x, y+h*.58, x+w, y+h), shade(tint, .7))
    if display:
        for row in range(r.randint(1, 3)):
            base = y+h-4-row*h*.26
            draw.line((x, base, x+w, base), frame, 3)
            pos = x+4
            while pos < x+w-10:
                size = min(r.randint(5, 24), x+w-pos-2)
                draw.rectangle((pos, base-h*r.uniform(.05, .21), pos+size, base-2),
                               shade(choose(r), r.uniform(.64, 1.16)))
                pos += size+r.randint(1, 9)
    for _ in range(r.randint(0, 3)):
        u = x+w*r.uniform(0, .65)
        draw.polygon([(u, y+h), (u+.19*w, y), (u+.33*w, y), (u+.12*w, y+h)],
                     (225, 244, 250, r.randint(20, 68)))
    if w >= 80 or r.random() < .35:
        draw.line((x+w/2, y, x+w/2, y+h), frame, 4)
    if r.random() < .5:
        draw.line((x, y+h*.29, x+w, y+h*.29), frame, 3)


def entrance(draw, r, x, base, w, h, in_shop=False):
    y = base-h
    frame = choose(r)
    draw.rectangle((x, y, x+w, base), shade(frame, .55))
    draw.rectangle((x+2, y+2, x+w-2, base-3), frame)
    panel = choose(r) if not in_shop else frame
    leaves = 2 if w/h > .57 and r.random() < .8 else 1
    width = (w-12)//leaves
    glazed = in_shop or r.random() < .46
    for i in range(leaves):
        u = x+6+i*width
        draw.rectangle((u, y+6, u+width, base-6), panel, DARK, 2)
        if glazed:
            glass(draw, r, u+2, y+7, width-4, h-16, shade(frame, .7))
        else:
            for j in range(2):
                top = y+h*(.1+.43*j)
                draw.rectangle((u+5, top, u+width-5, top+.34*h), shade(panel, .84),
                               shade(panel, 1.25), 2)
        handle = u+width-8 if i == 0 else u+8
        length = h*r.uniform(.12, .36) if glazed else 7
        draw.line((handle, y+.52*h-length/2, handle, y+.52*h+length/2), WHITE, 4)
    draw.line((x, base-2, x+w, base-2), (144, 143, 136), 4)
    if not in_shop:
        draw.rectangle((x+w+3, y+h*.4, x+w+12, y+h*.59), DARK)
        for j in range(3):
            draw.point((x+w+6, y+h*(.44+.05*j)), WHITE)
        if r.random() < .75:
            draw.rectangle((x-6, y-9, x+w+6, y+1), shade(frame, .9))
    return DOOR, (x, y, x+w, base)


def shop(draw, r, x, base, w, h):
    y = base-h
    frame = choose(r)
    sign = choose(r)
    header = int(h*r.uniform(.15, .29))
    draw.rectangle((x, y, x+w, base), frame)
    draw.rectangle((x, y, x+w, y+header), sign)
    title = r.choice(('MARKET', 'CAFE', 'KENT', 'ADA', 'BAY', 'NEHIR', 'GOLD', 'FIRIN',
                      'FLORA', 'KAHVE', 'KIVI', 'OPTIK', 'MODA', '08', 'AKASYA'))
    if r.random() < .93:
        text(draw, r, (x, y, w, header), title, WHITE if sum(sign) < 420 else DARK)
    top = y+header
    boxes = [(SHOP, (x, y, x+w, base))]
    count = max(2, min(5, round(w/(h*.45))))
    width = (w-10)//count
    entry = r.randrange(count) if r.random() < .5 else None
    for i in range(count):
        left = x+5+i*width
        if i == entry:
            boxes.append(entrance(draw, r, left, base, width, base-top-5, True))
        else:
            glass(draw, r, left, top+5, width, base-top-r.randint(11, max(12, h//6)), frame, True)
    if r.random() < .54:
        n = r.randint(8, 21)
        stripe = WHITE if r.random() < .7 else sign
        awning = r.randint(8, max(9, h//8))
        draw.polygon([(x, top+awning), (x+w, top+awning),
                      (x+w, top+awning*2), (x, top+awning*1.35)], (0, 0, 0, 75))
        for i in range(n):
            u, v = x+i*w/n, x+(i+1)*w/n
            color = stripe if i % 2 else sign
            draw.rectangle((u, top, v, top+awning), color)
            draw.rectangle((u, top+awning, v, top+awning+4), shade(color, .74))
    return boxes


def facade(r, scene, kind, ground, slope):
    """Project a wall and all its annotation masks through the same homography."""
    base = H+80
    wall = choose(r, WALLS)
    plane = Image.new('RGB', (W, base), wall)
    d = ImageDraw.Draw(plane, 'RGBA')
    if r.random() < .78:
        dy = r.randint(12, 55)
        dx = dy*r.randint(2, 5)
        for row, y in enumerate(range(0, base, dy)):
            d.line((0, y, W, y), shade(wall, .85), 2)
            if dy < 35:
                for x in range(row % 2*dx//2, W, dx):
                    d.line((x, y, x, y+dy), shade(wall, .87))
    d.rectangle((0, base-r.randint(12, 38), W, base), shade(wall, .65))
    rail = r.randint(158, 348)
    for x in range(-45, W, r.randint(123, 171)):
        glass(d, r, x, base-rail-158, 92, 130, choose(r, WALLS))
    d.rectangle((0, base-rail-16, W, base-rail-7), shade(wall, 1.16))
    d.rectangle((0, base-rail-7, W, base-rail-2), shade(wall, .6))
    boxes, occupied = [], []
    if kind in ('both', 'shop'):
        w = r.randint(245, 482 if kind == 'both' else 698)
        x = r.randint(5, W-w-(184 if kind == 'both' else 5))
        if kind == 'both' and r.random() < .5:
            x = W-x-w
        h = min(rail, int(w*r.uniform(.45, .85)))
        boxes.extend(shop(d, r, x, base-2, w, h))
        occupied.append((x-8, x+w+8))
    if kind in ('both', 'door'):
        h = int(rail*r.uniform(.59, .96))
        w = max(51, int(h*r.uniform(.34, .74)))
        a, b = 15, W-15
        if occupied:
            left, right = occupied[0]
            if left > W-right:
                b = left-6
            else:
                a = right+6
        w = min(w, b-a)
        x = r.randint(a, b-w)
        boxes.append(entrance(d, r, x, base-2, w, h))
        occupied.append((x-18, x+w+18))
    for x in range(r.randint(-60, 31), W, 138):
        if any(x <= b and x+108 >= a for a, b in occupied):
            continue
        if r.random() < .78:
            glass(d, r, x, base-int(.87*rail), 108, int(.51*rail), choose(r))
        if r.random() < .4:
            d.rectangle((x+6, base-59, x+97, base-23), choose(r))
            text(d, r, (x+6, base-59, 91, 36), r.choice(('12', 'P', 'DUR', 'A4')), WHITE)
    k = r.uniform(-.44, .48)
    # Inverse mapping from screen coordinates to the unprojected plane.
    coeff = (1+k, 0, 0, base*k/W-slope, 1, base-ground, k/W, 0)
    def project(image):
        return image.transform((W, H), Image.Transform.PERSPECTIVE, coeff,
                               Image.Resampling.BILINEAR)
    scene.paste(project(plane), mask=project(Image.new('L', plane.size, 255)))
    annotations = []
    for label, rect in boxes:
        mask = Image.new('L', plane.size)
        ImageDraw.Draw(mask).rectangle(rect, 255)
        annotations.append((label, project(mask)))
    return annotations


def cone(r):
    image = Image.new('RGBA', (192, 256))
    d = ImageDraw.Draw(image)
    color = choose(r, ('#f05e0f', '#e5481f', '#f26615', '#e13217', '#df701e',
                       '#e64f14', '#edad18', '#bb2516', '#dd461c', '#ef5f21'))
    foot = DARK if r.random() < .65 else shade(color, .7)
    dy = r.randint(14, 37)
    d.polygon([(0, 230), (192, 230), (167, 255), (18, 255)], shade(foot, .7))
    d.polygon([(26, 230-dy), (160, 230-dy), (191, 231), (170, 246),
               (20, 246), (0, 231)], foot)
    top, bottom = r.randint(5, 15), r.randint(57, 81)
    d.ellipse((96-bottom, 198, 96+bottom, 236), shade(color, .68))
    stripes = r.choice(([], [(.29, .57)], [(.2, .37), (.51, .69)], [(.19, .31), (.46, .61)]))
    stripe_color = r.choice((WHITE, (230, 235, 225), (210, 215, 213)))
    for y in range(4, 220):
        t = y/220
        width = top+(bottom-top)*t
        fill = stripe_color if any(a < t < b for a, b in stripes) else color
        d.ellipse((96-width, y-4*t, 96+width, y+14*t+1), fill)
    d.ellipse((96-top, 0, 96+top, 8), shade(color, 1.18))
    d.ellipse((98-top, 2, 94+top, 6), shade(color, .43))
    return image, r.uniform(.5, .87)


def trash_can(r):
    image = Image.new('RGBA', (180, 256))
    d = ImageDraw.Draw(image)
    color = choose(r, ('#1e6842', '#307958', '#333c40', '#70797d', '#074c76',
                       '#4c5552', '#227354', '#3a3e39', '#807165', '#db8e20'))
    lid = color if r.random() < .66 else choose(r)
    style = r.choice(('wheel', 'wheel', 'slat', 'hood', 'open'))
    if style == 'wheel':
        for x in (22, 121):
            d.ellipse((x, 210, x+37, 255), DARK)
            d.ellipse((x+9, 221, x+28, 245), shade(color, .7))
        d.polygon([(10, 27), (169, 27), (154, 230), (29, 230)], color)
        d.polygon([(143, 30), (169, 30), (154, 230), (134, 230)], shade(color, .57))
        d.line((36, 45, 47, 210, 124, 210, 130, 45), shade(color, .83), 4)
        d.rectangle((16, 7, 160, 32), shade(lid, .72))
        d.rounded_rectangle((2, 12, 177, 40), 5, lid)
        d.rounded_rectangle((49, 25, 117, 38), 4, shade(lid, .68))
        d.line((8, 17, 166, 17), shade(lid, 1.25), 2)
    else:
        y = 66 if style == 'hood' else 26
        d.rounded_rectangle((21, y, 159, 254), 17, shade(color, .65))
        d.rounded_rectangle((12, y, 168, 240), 15, color)
        if style == 'slat':
            for x in range(17, 165, 12):
                d.line((x, 44, x, 222), shade(color, .55), 4)
            for v in (60, 209):
                d.rounded_rectangle((8, v, 172, v+15), 6, shade(lid, .8))
        if style == 'hood':
            d.rounded_rectangle((9, 0, 171, 94), 39, lid)
            d.rounded_rectangle((24, 38, 156, 81), 16, DARK)
        else:
            d.ellipse((6, 14, 174, 57), shade(color, .6))
            d.ellipse((6, 0, 174, 46), lid)
            d.ellipse((17, 6, 163, 41), shade(DARK, .55))
    if r.random() < .55:
        d.rounded_rectangle((57, 96, 114, 152), 5, r.choice((WHITE, shade(color, .77))))
        d.polygon([(73, 112), (99, 112), (96, 139), (76, 139)], DARK)
        d.line((70, 108, 102, 108), DARK, 3)
    return image, r.uniform(.5, .84)


def distractor(r):
    """Street furniture with similar colors or silhouettes to the targets."""
    image = Image.new('RGBA', (180, 256))
    d = ImageDraw.Draw(image)
    color = choose(r)
    style = r.randrange(4)
    if style == 0:
        d.rectangle((5, 103, 175, 255), shade(color, .85))
        d.polygon([(5, 103), (142, 103), (118, 255), (8, 255)], color)
        d.line((5, 134, 175, 134), shade(color, .76), 8)
        for _ in range(49):
            x, y = r.randint(0, 145), r.randint(0, 98)
            d.ellipse((x, y, x+30, y+27), (r.randint(31, 82), r.randint(69, 145), 38))
        return image, r.uniform(.57, 1.05)
    if style == 1:
        d.rectangle((81, 47, 99, 255), (117, 117, 118))
        d.ellipse((12, 1, 168, 155), WHITE, (183, 37, 27), 16)
        d.line((31, 132, 144, 24), (183, 37, 27), 13)
        return image, .6
    fill = r.choice((color, (209, 71, 24), DARK, (186, 191, 192)))
    d.rounded_rectangle((38, 1, 142, 255), 29, fill)
    d.rectangle((37, 48, 143, 75), WHITE)
    d.rectangle((21, 239, 159, 255), shade(fill, .7))
    return image, r.uniform(.13, .26)


def foreground(r, scene, annotations, targets, ground, slope):
    items = []
    for label in targets + [None]*r.randint(0, 3):
        sprite, aspect = {CONE: cone, BIN: trash_can, None: distractor}[label](r)
        angle = r.uniform(-6, 6) if label != CONE else r.uniform(-11, 11)
        for _ in range(30):
            x = r.randint(8, W-8)
            y = int(r.uniform(ground+slope*x+8, H-5))
            scale = {CONE: .78, BIN: 1., None: 1.1}[label]
            h = int(scale*r.uniform(88, 269)*(.67+.61*y/H))
            w = max(9, int(h*aspect))
            if all(abs(x-a) > (w+b)*.31 or abs(y-c) > h*.83 for c, a, b, *_ in items):
                break
        items.append((y, x, w, h, angle, label, sprite))
    sun = r.uniform(-.56, .56)
    d = ImageDraw.Draw(scene, 'RGBA')
    for y, x, w, h, angle, label, sprite in sorted(items, key=lambda item: item[0]):
        d.polygon([(x-w*.4, y), (x+w*.42, y), (x+w*.36+sun*h, y-.13*h),
                   (x-w*.39+sun*h, y-.13*h)], (21, 26, 29, r.randint(43, 94)))
        d.ellipse((x-w*.59, y-h*.08, x+w*.59, y+h*.027), (27, 21, 18, 80))
        sprite = sprite.resize((w, h), Image.Resampling.BILINEAR)
        if r.random() < .5:
            sprite = sprite.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        sprite = sprite.rotate(angle, Image.Resampling.BILINEAR, expand=True)
        width, height = sprite.size
        edge = np.linspace(-1, 1, width)
        light = np.clip(1.11-.41*edge**2+sun*edge*.55, .45, 1.32)
        arr = np.array(sprite)
        arr[:, :, :3] = np.minimum(255, arr[:, :, :3]*light[None, :, None])
        sprite = Image.fromarray(arr)
        offset = (x-width//2, y-height)
        alpha = sprite.getchannel('A')
        scene.paste(sprite, offset, alpha)
        visible = alpha.point(lambda n: 255 if n > 126 else 0)
        for _, mask in annotations:
            mask.paste(0, offset, visible)
        if label:
            mask = Image.new('L', scene.size)
            mask.paste(visible, offset)
            annotations.append((label, mask))


def render(seed):
    r = random.Random(seed)
    noise = np.random.default_rng(seed)
    scene = Image.new('RGB', (W, H), choose(r, ('#999695', '#817e78', '#b1a18e', '#c2bcb1')))
    d = ImageDraw.Draw(scene, 'RGBA')
    left, right = r.randint(199, 404), r.randint(204, 377)
    slope = (right-left)/W
    vanishing = r.randint(-W, 2*W)
    for x in range(-W, 2*W, r.randint(55, 146)):
        d.line((x, H, vanishing, 0), (19, 20, 24, 48), 2)
    for y in range(200, H, r.randint(33, 102)):
        d.line((0, y, W, y+slope*W), (40, 38, 35, 51), 2)
    if r.random() < .55:
        curb = r.randint(52, 212)
        d.polygon([(0, left+curb), (W, right+curb), (W, H), (0, H)], (71, 72, 76))
        d.line((0, left+curb, W, right+curb), (203, 199, 187), 12)
        d.line((0, left+curb+10, W, right+curb+10), (63, 61, 60), 9)
        for x in range(r.randint(-100, 100), W, 270):
            y = left+curb+97+slope*x
            d.line((x, y, x+154, y+154*slope), (204, 198, 160), 12)

    # Vary the scene and objects independently, with some guaranteed hard negatives.
    empty = r.random() < .085
    kind = 'none' if empty else r.choice(('none', 'none', 'shop', 'shop', 'door', 'door', 'both'))
    annotations = facade(r, scene, kind, left, slope)
    targets = [] if empty else r.choice(([], [BIN], [CONE], [BIN, CONE], [CONE], [BIN]))
    if targets and r.random() < .22:
        targets = [*targets, r.choice(targets)]
    foreground(r, scene, annotations, targets, left, slope)
    if r.random() < .65:
        x, size = r.randrange(W), r.randrange(52, W)
        d.polygon([(x-size, H), (x, H), (x+size, 0), (x, 0)], (19, 25, 38, r.randrange(15, 73)))
    boxes = []
    for label, mask in annotations:
        if rect := mask.getbbox():
            x, y, right, bottom = rect
            # Ignore tiny slivers left after clipping or foreground occlusion.
            if right-x >= 24 and bottom-y >= 24:
                boxes.append({'label': label, 'box': [x/W, y/H, (right-x)/W, (bottom-y)/H]})
    size = (W//2, H//2)
    scene = scene.resize(size, Image.Resampling.LANCZOS)
    arr = np.asarray(scene, dtype=np.float32)
    warmth = r.uniform(-.11, .12)
    exposure = r.uniform(.68, 1.2)
    arr *= np.array([1+warmth, 1, 1-warmth])*exposure
    arr += np.linspace(0, r.uniform(-39, 42), size[0], dtype=np.float32)[None, :, None]
    arr += noise.standard_normal((*arr.shape[:2], 1), dtype=np.float32)*r.uniform(1.5, 9.0)
    scene = Image.fromarray(np.clip(arr, 0, 255).astype('uint8'))
    if r.random() < .72:
        scene = scene.filter(ImageFilter.GaussianBlur(r.uniform(.22, 1.18)))
    return scene, boxes


def generate(folder, count=650, seed=500):
    folder = Path(folder).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    with (folder/'data.jsonl').open('w', encoding='utf-8') as manifest:
        for i in range(count):
            ident = f'syn-{seed}-{i:06d}'
            image, boxes = render((seed << 32) + i)
            path = folder/(ident+'.jpg')
            image.save(path, quality=82+i % 14, subsampling=0)
            row = dict(path=str(path), id=ident, source='synthetic', boxes=boxes)
            manifest.write(json.dumps(row)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--count', type=int, default=650)
    parser.add_argument('--seed', type=int, default=500)
    args = parser.parse_args()
    if args.count < 1 or args.seed < 0:
        parser.error('count must be positive and seed nonnegative')
    generate(args.folder, args.count, args.seed)
    print((args.folder/'data.jsonl').resolve())
