#!/usr/bin/env python3
"""표지 필기체 글씨(assets/lettering.png)와 '쓰는 순서'(assets/lettering.json)를 만듭니다.

글씨체: Ms Madi (The Ms Madi Project Authors, SIL Open Font License 1.1, Google Fonts).
가늘고 길게 이어 쓰는 손글씨 서명체입니다.
글꼴 파일은 저장소에 넣지 않습니다. 만들 때만 아래처럼 받아서 씁니다.
  curl -L -o /tmp/MsMadi-Regular.ttf https://raw.githubusercontent.com/google/fonts/main/ofl/msmadi/MsMadi-Regular.ttf
  python3 scripts/make-lettering.py /tmp/MsMadi-Regular.ttf

하는 일
1. 두 줄 글씨를 분홍색 그림(PNG, 배경 투명)으로 그립니다.
2. 글씨의 가운데 선(뼈대)을 뽑아 왼쪽부터 차례로 이어지는 펜 길로 만듭니다.
   화면에서는 이 길을 따라 굵은 붓으로 칠하듯 글씨를 드러내서, 한 획씩 써 내려가는 것처럼 보입니다.
필요한 것: Python 3, numpy, Pillow.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
LINES = ["We're getting", 'married']
SIZE = 250          # 글자 크기(px). 화면에서는 약 1/3 크기로 보여서 레티나에서도 선명합니다.
WEIGHT = 0          # 글씨체 굵기 그대로
COLOR = (247, 200, 210)  # #f7c8d2 연분홍
LINE_GAP = -40      # 두 줄 사이(음수면 살짝 겹칩니다)
PAD = 18


def render(font_path):
    font = ImageFont.truetype(str(font_path), SIZE)
    crops = []
    for text in LINES:
        probe = Image.new('L', (SIZE * len(text), SIZE * 2), 0)
        ImageDraw.Draw(probe).text((SIZE // 2, SIZE // 3), text, fill=255, font=font, stroke_width=WEIGHT, stroke_fill=255)
        crops.append(probe.crop(probe.getbbox()))
    width = max(c.width for c in crops) + PAD * 2
    height = sum(c.height for c in crops) + LINE_GAP * (len(crops) - 1) + PAD * 2
    canvas = np.zeros((height, width), np.uint8)
    lines = []
    y = PAD
    for crop in crops:
        x = (width - crop.width) // 2
        layer = np.zeros_like(canvas)
        layer[y:y + crop.height, x:x + crop.width] = np.array(crop)
        canvas = np.maximum(canvas, layer)
        lines.append(layer)
        y += crop.height + LINE_GAP
    return Image.fromarray(canvas), lines


def thin(binary):
    """Zhang-Suen 세선화: 글씨를 1px 두께의 가운데 선으로 줄입니다."""
    img = np.pad(binary.astype(np.uint8), 1)
    while True:
        changed = False
        for step in (0, 1):
            p = img
            n = [np.roll(np.roll(p, dy, 0), dx, 1) for dy, dx in ((1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1))]
            # n[0]=위(P2) 부터 시계 방향
            p2, p3, p4, p5, p6, p7, p8, p9 = n
            b = sum(n)
            seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2]
            a = sum(((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.uint8) for i in range(8))
            if step == 0:
                c = (p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)
            else:
                c = (p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0)
            remove = (p == 1) & (b >= 2) & (b <= 6) & (a == 1) & c
            if remove.any():
                img = img & ~remove
                img = img.astype(np.uint8)
                changed = True
        if not changed:
            return img[1:-1, 1:-1].astype(bool)


def depth(binary):
    """각 점이 획 가장자리에서 몇 px 안쪽인지(획 두께의 절반)."""
    img = binary.copy()
    out = np.zeros(binary.shape, np.int32)
    while img.any():
        out += img
        img = img & np.roll(img, 1, 0) & np.roll(img, -1, 0) & np.roll(img, 1, 1) & np.roll(img, -1, 1)
    return out


NEIGHBORS = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]


def trace(skeleton):
    """뼈대 점들을 왼쪽부터 이어지는 펜 길(점 목록)로 바꿉니다."""
    points = set(zip(*np.nonzero(skeleton)))
    degree = {p: sum((p[0] + dy, p[1] + dx) in points for dy, dx in NEIGHBORS) for p in points}
    left = set(points)
    paths = []
    while left:
        ends = [p for p in left if degree[p] == 1]
        start = min(ends or left, key=lambda p: (p[1], p[0]))
        path = [start]
        left.discard(start)
        direction = None
        while True:
            y, x = path[-1]
            options = [(y + dy, x + dx) for dy, dx in NEIGHBORS if (y + dy, x + dx) in left]
            if not options:
                break
            if direction:
                options.sort(key=lambda q: -((q[0] - y) * direction[0] + (q[1] - x) * direction[1]))
            nxt = options[0]
            direction = (nxt[0] - y, nxt[1] - x)
            path.append(nxt)
            left.discard(nxt)
        if len(path) >= 6:
            paths.append(path)
    return paths


def simplify(points, eps=1.2):
    if len(points) < 3:
        return points
    a, b = np.array(points[0], float), np.array(points[-1], float)
    ab = b - a
    norm = np.hypot(*ab) or 1.0
    dists = [abs(ab[0] * (a[1] - p[1]) - ab[1] * (a[0] - p[0])) / norm for p in points[1:-1]]
    i = int(np.argmax(dists)) + 1
    if dists[i - 1] > eps:
        return simplify(points[:i + 1], eps)[:-1] + simplify(points[i:], eps)
    return [points[0], points[-1]]


def to_stroke(path, thickness):
    pts = simplify(path)
    width = int(max(thickness[y, x] for y, x in path)) * 2 + 6
    return {'d': 'M' + ' L'.join(f'{x} {y}' for y, x in pts), 'w': width}


def main():
    font_path = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/MsMadi-Regular.ttf')
    alpha, lines = render(font_path)
    rgba = Image.new('RGBA', alpha.size, COLOR + (0,))
    rgba.putalpha(alpha)
    rgba.save(ROOT / 'assets' / 'lettering.png', optimize=True)

    strokes = []
    second_line = 0
    for index, layer in enumerate(lines):
        # 붓 결의 틈 때문에 뼈대가 잘게 갈라지지 않도록, 뼈대는 살짝 번지게 한 글씨에서 뽑습니다.
        binary = np.array(Image.fromarray(layer).filter(ImageFilter.GaussianBlur(3))) > 70
        thickness = depth(binary)
        if index == 1:
            second_line = len(strokes)
        # 줄마다 왼쪽에서 오른쪽으로: 획을 가장 왼쪽 점 순서로 놓고, 각 획은 왼쪽 끝에서 시작합니다.
        paths = [p if p[0][1] <= p[-1][1] else p[::-1] for p in trace(thin(binary))]
        paths.sort(key=lambda p: min(x for _, x in p))
        strokes += [to_stroke(path, thickness) for path in paths]
    data = {'width': alpha.width, 'height': alpha.height, 'secondLine': second_line, 'strokes': strokes}
    (ROOT / 'assets' / 'lettering.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
    print(f"lettering.png {alpha.size}, {len(strokes)} strokes, brush {min(s['w'] for s in strokes)}~{max(s['w'] for s in strokes)}px")


if __name__ == '__main__':
    main()
