#!/usr/bin/env python3
"""
Build src/data/quran/ayahBounds.json from the Mushaf page images themselves.

How it works
  1. Find every end-of-ayah marker on each page (OpenCV template matching, a few
     templates and sizes). The number found must equal the number of ayahs on that
     page (from src/services/PageRepository.ts). If it doesn't, the threshold is
     lowered step by step and the page is logged.
  2. Fit the 15 text lines of the page (pages 1 and 2: lines found from the ink).
  3. Each ayah = from just after the previous marker to the left edge of its own
     marker, one rectangle per line. Surah title and basmala lines are skipped.
     When a surah title sits at the bottom of the previous page, only the basmala
     line is skipped.
  4. Write ayahBounds.json ({page: {v: viewBox, b: [{s, a, d}]}}, image pixels) and
     report.json (per-page counts, used by the tests).

Dev tool only: nothing here ships with the app. Run from the repo root:
  python3 -m venv .venv-mushaf && .venv-mushaf/bin/pip install -r scripts/mushaf-regions/requirements.txt
  .venv-mushaf/bin/python scripts/mushaf-regions/build_ayah_bounds.py [--overlays DIR] [--pages 1 2 50]
Exits with code 1 (and writes nothing) if any page fails its checks.
"""
import argparse, json, re, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
IMG_DIR = ROOT / 'public' / 'quran-pages'
PAGE_REPO = ROOT / 'src' / 'services' / 'PageRepository.ts'
OUT_JSON = ROOT / 'src' / 'data' / 'quran' / 'ayahBounds.json'
REPORT = Path(__file__).resolve().parent / 'report.json'

NL = 15  # lines on a normal page
VERSES = [7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112, 78, 118,
          64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45,
          60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50,
          40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7,
          3, 6, 3, 5, 4, 5, 6]


# ---------------------------------------------------------------- data
def expected_ayahs():
    """{page: [(surah, ayah), ...]} from the page start table in PageRepository.ts"""
    src = PAGE_REPO.read_text(encoding='utf8')
    pb = [tuple(map(int, m)) for m in re.findall(r'\{ page: (\d+), startSurah: (\d+), startVerse: (\d+) \}', src)]
    seq = [(s, a) for s in range(1, 115) for a in range(1, VERSES[s - 1] + 1)]
    idx = {x: i for i, x in enumerate(seq)}
    idx[(115, 1)] = len(seq)  # sentinel row "page 605"
    out = {}
    for i in range(604):
        p, s, a = pb[i]
        out[p] = seq[idx[(s, a)]:idx[(pb[i + 1][1], pb[i + 1][2])]]
    assert sum(len(v) for v in out.values()) == 6236
    return out


def load(p):
    im = Image.open(IMG_DIR / f'{p:03d}.webp')
    if im.mode == 'RGBA':  # transparent pages -> on white
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        im = bg
    return cv2.cvtColor(np.array(im.convert('RGB')), cv2.COLOR_RGB2BGR)


def gray(im):
    return cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)


def ink(im, thr=140):
    return (gray(im) < thr).astype(np.uint8)


# ---------------------------------------------------------------- markers
def make_template(p, box):
    g = gray(load(p))
    x0, y0, x1, y1 = box
    c = g[y0:y1, x0:x1]
    ys, xs = np.where(c < 160)
    c = c[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = c.shape
    mask = np.full((h, w), 255, np.uint8)
    # hide the ayah number inside the ring: only the ring/ornament is matched
    cv2.circle(mask, (w // 2, int(h * 0.56)), int(min(w, h) * 0.27), 0, -1)
    return c, mask


# marker samples: page 50 (common shape), page 14 (smaller ring), page 596 (Ash-Sharh shape)
TEMPLATE_BOXES = [(50, (640, 175, 725, 245)), (14, (40, 190, 120, 250)), (596, (40, 1190, 120, 1262))]
SCALES = [0.70, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15]
SCALES_P12 = [0.9, 1.0, 1.1, 1.2, 1.3, 1.4]  # pages 1-2: bigger script
THRESHOLDS = [0.55, 0.5, 0.45, 0.4]
_T = None


def templates():
    global _T
    if _T is None:
        _T = [make_template(p, b) for p, b in TEMPLATE_BOXES]
    return _T


def match(g, t, m, sc):
    tt = cv2.resize(t, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA)
    mm = cv2.resize(m, None, fx=sc, fy=sc, interpolation=cv2.INTER_NEAREST)
    r = cv2.matchTemplate(g, tt, cv2.TM_CCOEFF_NORMED, mask=mm)
    return np.nan_to_num(r, nan=0, posinf=0, neginf=0).astype(np.float32), tt.shape


def peaks(r, shape, thr):
    h, w = shape
    k = max(3, int(0.6 * w)) | 1
    mx = cv2.dilate(r, np.ones((k, k), np.uint8))
    ys, xs = np.where((r >= thr) & (r == mx))
    return [(x + w / 2, y + h / 2, float(r[y, x])) for y, x in zip(ys, xs)]


def nms(pts, dist):
    keep = []
    for x, y, s in sorted(pts, key=lambda t: -t[2]):
        if all(abs(x - kx) > dist or abs(y - ky) > dist for kx, ky, _ in keep):
            keep.append((x, y, s))
    return keep


def detect_markers(p, n):
    g = gray(load(p))
    ranked, cache = [], {}
    for ti, (t, m) in enumerate(templates()):
        for sc in (SCALES_P12 if p <= 2 else SCALES):
            if t.shape[0] * sc >= g.shape[0] or t.shape[1] * sc >= g.shape[1]:
                continue
            r, sh = match(g, t, m, sc)
            cache[(ti, sc)] = (r, sh)
            top = sorted([s for *_, s in nms(peaks(r, sh, 0.35), 0.6 * sh[1])], reverse=True)[:n]
            ranked.append((sum(top) / max(n, 1), ti, sc))
    ranked.sort(reverse=True)
    # best-scoring size first; if its marker count is wrong, try the next candidates
    first = None
    for _, ti, sc in ranked[:6]:
        near = [k for k in cache if abs(k[1] - sc) < 0.06]
        for th in THRESHOLDS:
            pts = []
            for k in near:
                pts += peaks(*cache[k], th)
            pk = nms(pts, 0.6 * templates()[ti][0].shape[1] * sc)
            if len(pk) >= n:
                break
        res = dict(found=len(pk), threshold=th, template=ti, scale=sc,
                   markers=[(x, y) for x, y, _ in sorted(pk, key=lambda t: -t[2])[:n]])
        first = first or res
        if len(pk) == n:
            return res
    return first


# ---------------------------------------------------------------- lines
def line_grid(im):
    """15 equally spaced line centres fitted to the row ink profile"""
    k = ink(im)
    H = k.shape[0]
    prof = cv2.GaussianBlur(k.sum(1).astype(np.float32).reshape(-1, 1), (1, 31), 0).ravel()
    best = (-1, 0, 0)
    for pitch in np.arange(H / 15.6, H / 14.4, 0.5):
        for c0 in np.arange(pitch * 0.3, pitch * 0.8, 1.0):
            cs = (c0 + pitch * np.arange(NL)).astype(int)
            if cs[-1] >= H:
                continue
            sc = prof[cs].sum()
            if sc > best[0]:
                best = (sc, c0, pitch)
    _, c0, pitch = best
    cs = c0 + pitch * np.arange(NL)
    bands = [(c - pitch / 2, c + pitch / 2) for c in cs]
    ext = []
    for c in cs:
        band = k[int(max(0, c - pitch * 0.3)):int(min(H, c + pitch * 0.3))]
        xs = np.where(band.sum(0) > 0)[0]
        ext.append((int(xs.min()), int(xs.max())) if len(xs) else (0, k.shape[1] - 1))
    L, R = min(e[0] for e in ext), max(e[1] for e in ext)  # justified block
    return cs, bands, [(L, R)] * NL


def ink_lines(im, skip):
    """pages 1 and 2: centred lines of different length -> lines from the ink profile"""
    k = (gray(im) < 110).astype(np.uint8)
    prof = cv2.GaussianBlur(k.sum(1).astype(np.float32).reshape(-1, 1), (1, 21), 0).ravel()
    on = prof > 0.12 * prof.max()
    runs, y = [], 0
    while y < len(on):
        if on[y]:
            y0 = y
            while y < len(on) and on[y]:
                y += 1
            if y - y0 > 25:
                runs.append((y0, y))
        y += 1
    runs = runs[skip:]  # title (and basmala on page 2)
    pad = 10
    bands = [(a - pad, b + pad) for a, b in runs]
    cs = np.array([(a + b) / 2 for a, b in runs])
    ext = []
    for a, b in runs:
        xs = np.where(k[a:b].sum(0) > 0)[0]
        ext.append((int(xs.min()) - 6, int(xs.max()) + 6))
    return cs, bands, ext


# ---------------------------------------------------------------- regions
def build_page(p, ayahs, title_on_prev):
    im = load(p)
    H, W = im.shape[:2]
    det = detect_markers(p, len(ayahs))
    special = p <= 2
    cs, bands, ext = ink_lines(im, skip=1 if p == 1 else 2) if special else line_grid(im)
    nl = len(cs)
    rad = 26 * det['scale']  # half the marker width
    li = lambda y: int(np.argmin(abs(cs - y)))
    marks = sorted(det['markers'], key=lambda t: (li(t[1]), -t[0]))  # reading order (RTL)
    k = ink(im)
    issues = []
    if det['found'] != len(ayahs):
        issues.append(f"marker count {det['found']} != {len(ayahs)}")
    cur_line, cur_x = 0, ext[0][1]
    out, title_lines = [], []
    for i, (s, a) in enumerate(ayahs):
        if i >= len(marks):
            break
        if a == 1 and not special:
            if cur_x < ext[cur_line][1] - 5:
                cur_line += 1
            skip = 1 if s == 9 else 2
            if i == 0 and title_on_prev:
                skip -= 1
            title_lines += list(range(cur_line, cur_line + skip))
            cur_line += skip
            cur_x = ext[min(cur_line, nl - 1)][1]
        mx, my = marks[i]
        ml = li(my)
        if ml < cur_line:
            issues.append(f'{s}:{a} marker above its start line')
        end_x = mx - rad
        rects = []
        for ln in range(cur_line, ml + 1):
            x2 = cur_x if ln == cur_line else ext[ln][1]
            x1 = end_x if ln == ml else ext[ln][0]
            y1, y2 = bands[ln]
            if x2 - x1 > 4:
                rects.append((round(max(0, x1)), round(max(0, y1)), round(min(W, x2)), round(min(H, y2))))
        out.append(dict(s=s, a=a, rects=rects))
        cur_line, cur_x = ml, end_x
        y1, y2 = int(cs[ml] - (bands[ml][1] - bands[ml][0]) * 0.3), int(cs[ml] + (bands[ml][1] - bands[ml][0]) * 0.3)
        left_ink = k[y1:y2, int(ext[ml][0]):max(int(ext[ml][0]), int(end_x) - 4)].sum()
        if end_x - ext[ml][0] < 0.04 * W or left_ink < 40:  # nothing left on this line
            cur_line = ml + 1
            cur_x = ext[cur_line][1] if cur_line < nl else 0
    title_bottom = False
    if not special:
        nxt = EXPECTED.get(p + 1)
        title_bottom = cur_line == nl - 1 and bool(nxt) and nxt[0][1] == 1
        if cur_line != nl and not title_bottom:
            issues.append(f'page ends on line {cur_line}, not {nl}')
    for o in out:
        if not o['rects']:
            issues.append(f"{o['s']}:{o['a']} has no region")
    return dict(page=p, w=W, h=H, title_bottom=title_bottom, issues=issues, ayahs=out,
                found=det['found'], expected=len(ayahs), threshold=det['threshold'],
                template=det['template'], scale=det['scale'],
                markers=[[round(x, 1), round(y, 1)] for x, y in marks])


EXPECTED = expected_ayahs()


def _detect(p):
    return p, detect_markers(p, len(EXPECTED[p]))


def rect_path(x1, y1, x2, y2):
    return f'M{x1} {y1}H{x2}V{y2}H{x1}Z'


def draw_overlay(r, path):
    im = load(r['page'])
    ov = im.copy()
    cols = [(60, 60, 230), (40, 170, 40), (230, 90, 30), (0, 150, 255), (190, 40, 190)]
    for i, a in enumerate(r['ayahs']):
        for x1, y1, x2, y2 in a['rects']:
            cv2.rectangle(ov, (x1, y1), (x2, y2), cols[i % 5], -1)
    out = cv2.addWeighted(ov, 0.28, im, 0.72, 0)
    for i, a in enumerate(r['ayahs']):
        for x1, y1, x2, y2 in a['rects']:
            cv2.rectangle(out, (x1, y1), (x2, y2), cols[i % 5], 2)
        if a['rects']:
            x1, _, _, y2 = a['rects'][-1]
            cv2.putText(out, f"{a['s']}:{a['a']}", (x1 + 2, y2 - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.45, cols[i % 5], 1)
    cv2.imwrite(str(path), out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pages', type=int, nargs='*', help='only check these pages (writes nothing)')
    ap.add_argument('--overlays', help='folder to write check images to')
    ap.add_argument('--workers', type=int, default=4)
    args = ap.parse_args()
    pages = args.pages or list(range(1, 605))
    # pages are independent except for "surah title at the bottom of the previous page",
    # so markers run in parallel and regions run in page order
    # ProcessPoolExecutor fails loudly (BrokenProcessPool) if a worker dies, instead of hanging
    with ProcessPoolExecutor(args.workers) as ex:
        dets = dict(ex.map(_detect, pages, chunksize=4))
    global detect_markers
    real = detect_markers
    detect_markers = lambda p, n: dets[p] if p in dets else real(p, n)
    res, prev_tb = [], False
    for p in sorted(pages):
        r = build_page(p, EXPECTED[p], title_on_prev=prev_tb if (p - 1) in pages else _prev_title_bottom(p))
        prev_tb = r['title_bottom']
        res.append(r)
    bad = [r for r in res if r['issues']]
    for r in bad:
        print('PAGE', r['page'], r['issues'])
    low = [r['page'] for r in res if r['threshold'] < 0.55]
    print(f"pages {len(res)}, ok {len(res) - len(bad)}, markers {sum(r['found'] for r in res)}/{sum(r['expected'] for r in res)}, "
          f"pages that needed a lower threshold: {len(low)}")
    if args.overlays:
        d = Path(args.overlays)
        d.mkdir(parents=True, exist_ok=True)
        for r in res:
            draw_overlay(r, d / f"p{r['page']:03d}.png")
    if bad:
        print('NOT written: fix the pages above first')
        sys.exit(1)
    if args.pages:
        print('check only (--pages): nothing written')
        return
    data = {str(r['page']): {'v': f"0 0 {r['w']} {r['h']}",
                             'b': [{'s': a['s'], 'a': a['a'], 'd': ''.join(rect_path(*q) for q in a['rects'])}
                                   for a in r['ayahs']]} for r in res}
    OUT_JSON.write_text(json.dumps(data, separators=(',', ':')), encoding='utf8')
    REPORT.write_text(json.dumps([{k: r[k] for k in ('page', 'expected', 'found', 'threshold', 'template', 'scale',
                                                      'title_bottom', 'markers')} for r in res],
                                 separators=(',', ':')), encoding='utf8')
    print(f'wrote {OUT_JSON.relative_to(ROOT)} ({OUT_JSON.stat().st_size // 1024} KB) and {REPORT.relative_to(ROOT)}')


def _prev_title_bottom(p):
    """for a --pages run that skips the previous page: work it out from that page"""
    if p <= 3 or not EXPECTED[p] or EXPECTED[p][0][1] != 1:
        return False
    return build_page(p - 1, EXPECTED[p - 1], title_on_prev=False)['title_bottom']


if __name__ == '__main__':
    main()
