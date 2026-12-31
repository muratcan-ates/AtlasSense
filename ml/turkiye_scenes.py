"""Procedural Turkish street scenes without external photographs or brand assets.

    python ml/turkiye_scenes.py ../train06/streets --count 450 --seed 600

Use ml/requirements.txt's NumPy and Pillow versions and DejaVuSans-Bold.ttf
(DejaVu 2.37) for repeatable rendering. Generated labels are not field evidence.
"""
import argparse
import base64
from functools import lru_cache
import json
from pathlib import Path
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

if __package__:
    from . import synthetic as art
else:
    import synthetic as art

W, H = 1008, 672
SIZE = (672, 448)
SIGNS = ('#981f24', '#16365b', '#184937', '#88301e', '#325754', '#403531',
         '#a62220', '#e7cc72', '#0b596c', '#28282a', '#f4e8d0', '#52555c')
NAMES = ('GÖLÇINAR', 'İNCESÖĞÜT', 'GÜNKUM', 'BULUTYAZ', 'AYKAVAK', 'GÖKÇİĞ',
         'ÜÇKÖPÜK', 'ÇİĞDAL', 'KORLİMAN', 'KUMŞARKI', 'ÇAMKIYI', 'YELKUŞU')
TRADE = ('FIRIN', 'KASAP', 'SİMİT', 'ÇİÇEK', 'BÜFE', 'ECZANE', 'TERZİ', 'TATLI',
         'ÇORBA', 'BÖREK', 'GIDA', 'KİTAP', 'ÇAY', 'KÖFTE', 'ŞARKÜTERİ', 'MANAV')


@lru_cache(maxsize=64)
def font(size):
    return ImageFont.truetype('DejaVuSans-Bold.ttf', size)


def lettering(d, rect, title, color):
    x, y, right, bottom = rect
    size = max(7, int(min((right-x-8)*40/font(40).getlength(title), (bottom-y)*.79)))
    center = ((x+right)/2, (y+bottom)/2)
    d.text((center[0]+1, center[1]+2), title, font=font(size), fill=(10, 15, 21, 110), anchor='mm')
    d.text(center, title, font=font(size), fill=color, anchor='mm')


def shops(r, ground, slope, empty, labels):
    plane = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(plane, 'RGBA')
    mask = Image.new('L', plane.size)
    mark = ImageDraw.Draw(mask)

    def label(kind, rect):
        labels.append(kind)
        mark.rectangle(rect, len(labels))

    def sign(rect, title, paint):
        d.rectangle(rect, paint, art.shade(paint, .65), 3)
        lettering(d, rect, title, art.WHITE if sum(paint) < 435 else art.DARK)
        label(art.SHOP, rect)

    # Storefront semantics follow CMP. A sign and each contiguous run of
    # display glass are separate regions. A door is never merged into either.
    start = -r.randint(0, 98)
    while start < W:
        width = r.randint(215, 462)
        end = start + width
        top = H-r.randint(176, 314)
        stone = art.choose(r, art.WALLS)
        d.rectangle((start, 0, end, H), stone)
        for y in range(top, -1, -r.choice((15, 21, 34))):
            d.line((start, y, end, y), (30, 20, 10, 27), 2)
        for x in range(start+16, end-85, 113):
            art.glass(d, r, x, top-163, 80, 129, art.choose(r, art.WALLS))
            d.rectangle((x-4, top-34, x+85, top-28), art.shade(stone, .66))
            if r.random() < .4:
                d.rectangle((x+35, top-65, x+92, top-25), (212, 208, 192))
                d.ellipse((x+44, top-62, x+77, top-29), (93, 92, 91))
                for j in range(6):
                    d.line((x+41, top-58+j*5, x+81, top-58+j*5), art.WHITE, 2)
        d.rectangle((start, top-12, end, top), art.shade(stone, .57))
        d.rectangle((start, top, start+10, H), art.shade(stone, .85))
        a, b = start+12, end-9
        if empty or r.random() < .12:
            # Apartment windows and garage shutters are hard negatives.
            if r.random() < .5:
                for x in range(a+5, b-80, 103):
                    art.glass(d, r, x, top+42, 74, 105, art.choose(r))
            else:
                d.rectangle((a, top+26, b, H), art.shade(stone, .8))
                for y in range(top+29, H, 8):
                    d.line((a, y, b, y), (50, 48, 44, 70), 2)
            start = end
            continue
        paint, trade = art.choose(r, SIGNS), r.choice(TRADE)
        title = trade if r.random() < .34 else r.choice(NAMES)+' '+trade
        bottom = top+r.randint(40, 65)
        sign((a, top, b, bottom), title, paint)
        y = bottom+7
        d.rectangle((a, y, b, H), art.shade(paint, .61))
        runs = [(a, b)]
        if r.random() < .77:
            w = min(width//3, int((H-y)*r.uniform(.38, .62)))
            u = r.choice((a, b-w, (a+b-w)//2))
            kind, rect = art.entrance(d, r, u, H-3, w, H-y-3, True)
            label(kind, rect)
            runs = [(a, u-4), (u+w+4, b)]
        for left, right in runs:
            if right-left < 32:
                continue
            n = max(1, round((right-left)/r.randint(63, 117)))
            high = H-y-r.randint(9, 35)
            for i in range(n):
                x = left+i*(right-left)//n
                art.glass(d, r, x, y, (right-left)//n, high, art.choose(r), True)
                d.line((x+6, y+7, x+(right-left)//n-4, y+7), (250, 235, 200, 197), 3)
            label(art.SHOP, (left, y, right, y+high))
        if r.random() < .37:
            for i in range(a, b-15, 16):
                hue = paint if (i-a) % 32 else art.WHITE
                d.rectangle((i, y-6, i+16, y+10), hue)
            d.rectangle((a, y+10, b, y+23), (0, 0, 0, 59))
        if r.random() < .57:
            # A small bracket sign can occlude previously marked windows.
            y = top-r.randint(43, 111)
            u = start+r.randint(4, 31)
            d.line((u+6, top+6, u+6, y-6, u+92, y-6), art.DARK, 6)
            for x in (u+25, u+79):
                d.line((x, y-6, x, y+6), art.DARK, 2)
            sign((u+14, y+6, u+97, y+50), trade, paint)
        start = end
    # Homography for oblique views with vertical convergence and camera pitch.
    k = max(r.uniform(-.42, .39), (ground+slope*W)/(H-10)-1)
    pitch = r.uniform(-.16, .16)
    margin = max(0, -pitch*.5)+.01
    coeff = (1+k-2*margin, pitch*.5*W/H, margin*W, H*k/W-slope, 1+pitch,
             H-ground, k/W, pitch/H)
    # The wall stops at screen y=ground+slope*x. Preserve the same transform
    # for each instance ID, using nearest sampling to avoid invented classes.
    image = plane.convert('RGBA').transform((W,H), Image.Transform.PERSPECTIVE,
                                            coeff, Image.Resampling.BILINEAR)
    return image, mask.transform((W,H), Image.Transform.PERSPECTIVE, coeff)


def pavement(r, ground, slope):
    paving = art.choose(r, ('#a29992', '#9b9891', '#baaa97', '#a3a3a5'))
    frame = Image.new('RGB', (W,H), paving)
    d = ImageDraw.Draw(frame, 'RGBA')
    # Offset pavers, occasional tactile strips, and a raised curb.
    row = 0
    width = r.randint(37, 85)
    curb = r.randint(79, 251)
    while row < curb:
        rise = int(width*r.uniform(.35, .54))
        for x in range(-width+(row % 2)*width//2, W, width):
            y = ground+row+slope*x
            edge = y+slope*width
            d.polygon([(x,y), (x+width,edge), (x+width+3,edge+rise), (x+3,y+rise)],
                      art.shade(paving,r.uniform(.88,1.08)), (0,0,0,48))
        row += rise
    if r.random() < .56:
        y = ground+curb*.53
        for j in range(7):
            d.line((0, y+j*4, W, y+j*4+slope*W), (225, 166+j%2*19, 37, 188), 4)
    y = ground+curb
    d.polygon([(0,y), (W,y+slope*W), (W,H), (0,H)], art.choose(r, ('#57565a','#69676a','#474a50')))
    for i in range(-40, W, 89):
        hue = art.WHITE if r.random() < .65 else (212,162,53)
        d.line((i, y+slope*i, i+89, y+slope*(i+89)), hue, 14)
    d.line((0,y+11,W,y+11+slope*W), (0,0,0,110), 8)
    for _ in range(350):
        x, v = r.randrange(W), r.randint(ground, H)
        d.line((x, v, x+r.randint(1,7), v+1), (30,30,25,r.randrange(42,91)), 1)
    return frame


def pylon(r):
    body = Image.new('RGBA', (96,144))
    d = ImageDraw.Draw(body)
    foot = r.choice((art.DARK, (198,54,19), (54,52,48)))
    paint = art.choose(r, ('#f55412','#ef5c12','#ff7229','#f34d0b','#df3510','#e9ac16','#185899'))
    d.polygon([(12,114),(81,114),(95,131),(90,143),(4,143),(0,131)], foot)
    d.polygon([(12,114),(81,114),(95,131),(9,136),(0,131)], art.shade(foot,1.27))
    bands = r.choice((((27,52),(70,96)), ((40,79),), ((22,43),(54,76),(88,105))))
    head = r.randint(3,9)
    for y in range(3,125):
        radius = head+(36-head)*y/125
        base = art.WHITE if any(lo < y < hi for lo,hi in bands) else paint
        d.ellipse((48-radius,y,48+radius,y+1+y*.064), base)
    d.ellipse((48-head,0,48+head,6), art.shade(paint,1.14))
    d.ellipse((50-head,1,46+head,5), art.shade(paint,.38))
    return body


def objects(r, frame, mask, labels, ground, slope, empty):
    # In a line of traffic cones, more distant cones get smaller.
    items = []
    if not empty and r.random() < .84:
        step = r.choice((-1,1))*r.randint(70,178)
        x = r.randrange(54,W-52)
        size = r.uniform(.023,.078)*W
        form = pylon(r)
        for i in range(r.randint(1,5)):
            w = int(size*(1-.095*i))
            y = min(H-7, int(ground+slope*x+w*r.uniform(1.1,3.4)))
            items.append((y,x,w,int(w*r.uniform(1.28,1.95)),art.CONE,form))
            x += step
            if x < 39 or x > W-39:
                break
    if not empty and r.random() < .31:
        sprite, aspect = art.trash_can(r)
        x,h = r.randint(65,W-65),r.randint(96,198)
        y = min(H-6,int(ground+slope*x+r.randint(15,85)))
        items.append((y,x,int(h*aspect),h,art.BIN,sprite))
    for _ in range(r.randint(1,5)):
        sprite, aspect = art.distractor(r)
        x, h = r.randint(0,W), r.randint(67,215)
        y = min(H-10,int(ground+slope*x+r.randint(21,189)))
        if r.random() < .32:
            # Orange and white cylindrical delineator, intentionally not a cone.
            sprite = Image.new('RGBA',(37,128))
            d = ImageDraw.Draw(sprite)
            d.rounded_rectangle((8,1,29,123),6,(218,76,24))
            for v in (12,33,54):
                d.rectangle((8,v,29,v+10),art.WHITE)
            d.rectangle((0,118,36,127),art.DARK)
            aspect = .29
        items.append((y,x,int(h*aspect),h,None,sprite))
    d = ImageDraw.Draw(frame, 'RGBA')
    sun = r.uniform(-.72,.72)
    for y,x,w,h,kind,sprite in sorted(items,key=lambda item:item[0]):
        d.polygon([(x-w*.48,y),(x+w*.48,y),(x+sun*h+.15*w,y-.21*h),
                   (x+sun*h-.15*w,y-.21*h)], (20,22,34,82))
        d.ellipse((x-.57*w,y-.07*h,x+.57*w,y+.018*h),(5,6,9,108))
        sprite = sprite.resize((w,h),Image.Resampling.LANCZOS)
        arr = np.array(sprite)
        u = np.linspace(-1,1,w,dtype='f')
        arr[:,:,:3] = np.minimum(255, arr[:,:,:3]*(1.09-u*u*.51+sun*u*.59)[None,:,None])
        sprite = Image.fromarray(arr).rotate(r.uniform(-6,6),Image.Resampling.BILINEAR,expand=True)
        position = (x-sprite.width//2,y-sprite.height)
        frame.paste(sprite, position, sprite)
        if kind:
            labels.append(kind)
        mask.paste(len(labels) if kind else 0,position,sprite.getchannel('A').point(lambda v: 255 if v>127 else 0))


def render(seed):
    r = random.Random(seed)
    noise = np.random.default_rng(seed)
    empty = r.random() < .086
    ground = r.randint(318,477)
    slope = r.uniform(-.14,.13)
    labels = []
    frame = pavement(r,ground,slope)
    wall, mask = shops(r,ground,slope,empty,labels)
    frame.paste(wall,mask=wall)
    objects(r,frame,mask,labels,ground,slope,empty)
    boxes = []
    for i,kind in enumerate(labels,1):
        visible = mask.point([255 if j==i else 0 for j in range(256)])
        bounds = visible.getbbox()
        if not bounds:
            continue
        x,y,right,bottom = bounds
        w,h = right-x,bottom-y
        if min(w,h)<13 or visible.histogram()[255]<w*h*.19:
            continue
        boxes.append(dict(label=kind,box=[x/W,y/H,w/W,h/H]))

    # Low-frequency weathering, cast shadow, ambient tint and sensor noise.
    d = ImageDraw.Draw(frame,'RGBA')
    if r.random() < .75:
        x = r.randrange(W)
        span = r.randint(120,W)
        d.polygon([(x,0),(x+span,0),(x,H),(x-span,H)],(19,25,37,r.randint(27,80)))
    frame = frame.resize(SIZE,Image.Resampling.LANCZOS)
    pixels = np.asarray(frame,dtype='f').copy()
    for scale,weight in ((18,.085),(4,.05)):
        field = noise.integers(0,256,(SIZE[1]//scale,SIZE[0]//scale),dtype='uint8')
        pattern = Image.fromarray(field).resize(SIZE,Image.Resampling.BICUBIC)
        pixels += (np.asarray(pattern,dtype='f')[:,:,None]-128)*weight
    warmth = r.uniform(-.11,.11)
    pixels *= np.array([1+warmth,1,1-warmth],dtype='f')*r.uniform(.78,1.16)
    pixels += noise.standard_normal((*pixels.shape[:2],1),dtype='f')*r.uniform(2,8)
    image = Image.fromarray(np.clip(pixels,0,255).astype('uint8'))
    return image.filter(ImageFilter.GaussianBlur(r.uniform(.14,.72))), boxes


def generate(folder, count=450, seed=600):
    folder = Path(folder).resolve()
    folder.mkdir(parents=True,exist_ok=True)
    with (folder/'data.jsonl').open('w',encoding='utf-8') as stream:
        for i in range(count):
            ident = f'tr06-{seed}-{i:06d}'
            path = folder/(ident+'.jpg')
            image,boxes = render((seed<<32)+i)
            image.save(path,quality=87+i%9,subsampling=0)
            stream.write(json.dumps(dict(id=ident,source='synthetic',path=str(path),boxes=boxes))+'\n')


def sample_module(folder, output):
    """Package only pixels of a fixed held-out scene, never its labels."""
    data = (Path(folder)/'tr06-600-000024.jpg').read_bytes()
    payload = 'data:image/jpeg;base64,' + base64.b64encode(data).decode('ascii')
    output.write_text('// Generated by ml/turkiye_scenes.py. Synthetic illustration, seed 600, frame 24.\n'
                      + 'export const scene=' + json.dumps(payload) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--count',type=int,default=450)
    parser.add_argument('--seed',type=int,default=600)
    parser.add_argument('--sample-module',type=Path,help='Optional browser module for seed 600, count >= 25')
    args = parser.parse_args()
    if args.sample_module and (args.seed != 600 or args.count < 25):
        parser.error('the fixed example requires seed 600 and at least 25 frames')
    if args.count<1 or args.seed<0:
        parser.error('count must be positive and seed nonnegative')
    generate(args.folder,args.count,args.seed)
    if args.sample_module:
        sample_module(args.folder, args.sample_module)
    print((args.folder/'data.jsonl').resolve())
