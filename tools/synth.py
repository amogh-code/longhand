"""Makes handwriting pages with known answers, to test the measuring engine.

Every page is set in a freely licensed handwriting font, then given a known
extra lean, size, spacing, line slope, margins and wobble. The answers are
worked out from the font outlines and the layout, never from the engine.

    python3 tools/synth.py <font folder> <output folder> [clean|photo] [seed] [count]
"""
import json
import math
import os
import random
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

TEXT = (
    "The morning train was late again, so I walked along the river and thought about the letter "
    "you sent in July. It is hard to believe that nearly eight months have passed since we shared "
    "that quiet dinner by the window. Do you still keep the old photographs in the kitchen drawer? "
    "I found two of mine while tidying up, and they made me laugh out loud. My sister thinks we "
    "should all meet before the holidays begin. If the weather stays kind, perhaps a day at the "
    "lake would do us good. Bring your brother, a warm coat, and that blue kite which refused to "
    "fly. Until then, keep writing to me about the little things: the garden, the noisy neighbour, "
    "the bread that finally turned out right. "
)
SS = 2  # supersampling
DPI = 300
MM = DPI / 25.4


class Font:
    def __init__(self, path):
        self.path = path
        self.name = os.path.basename(path)[:-4]
        big = 400
        f = ImageFont.truetype(path, big)
        self.big = f
        tops = []
        for ch in "nmurvwxzaeocsnaeoi":
            g = self.glyph(ch)
            if g is None:
                continue
            a, base = g
            if ch == "i":
                a = self.body(a)
            rows = np.where(a.any(1))[0]
            tops.append(base - rows[0])
        self.xh = float(np.median(tops)) / big  # x height per font unit of size
        self.facts = self.measure()

    def glyph(self, ch, font=None):
        f = font or self.big
        im = Image.new("L", (1400, 1200), 0)
        ImageDraw.Draw(im).text((500, 700), ch, font=f, fill=255, anchor="ls")
        a = np.asarray(im) > 127
        return (a, 700) if a.any() else None

    @staticmethod
    def body(a):
        n, lab, st, _ = cv2.connectedComponentsWithStats(a.astype(np.uint8), connectivity=8)
        if n < 2:
            return a
        k = 1 + int(np.argmax(st[1:, 4]))
        return lab == k

    def measure(self):
        xh = self.xh * 400
        leans = []
        for ch in "iltdhkbpqnmurft":
            g = self.glyph(ch)
            if g is None:
                continue
            a, base = g
            b = self.body(a)
            rows = np.where(b.any(1))[0]
            top = base - rows[0]
            bot = base - rows[-1]
            if top > 1.35 * xh:
                lo, hi = 0.35 * xh, top - 0.22 * (top - 0.35 * xh)
                if ch in "hkbd":
                    lo = 1.12 * xh
            elif bot < -0.4 * xh:
                lo, hi = bot * 0.75, -0.05 * xh
            else:
                lo, hi = 0.25 * xh, 0.75 * xh
            if hi - lo < 0.3 * xh:
                continue
            xs, ys = [], []
            prev = None
            for h in np.arange(lo, hi, 2.0):
                r = b[int(base - h)]
                d = np.diff(np.concatenate([[0], r.astype(np.int8), [0]]))
                s, e = np.where(d == 1)[0], np.where(d == -1)[0]
                if not len(s):
                    continue
                m = (s + e) / 2
                if prev is None:
                    j = -1 if ch in "dqu" else 0
                else:
                    j = int(np.argmin(np.abs(m - prev)))
                if e[j] - s[j] > 0.45 * xh:
                    prev = None
                    continue
                prev = m[j]
                xs.append(m[j])
                ys.append(h)
            if len(xs) > 12:
                k = np.polyfit(ys, xs, 1)
                res = np.abs(np.array(xs) - np.polyval(k, ys)).max()
                if res < 0.12 * (hi - lo) + 4:
                    leans.append(math.degrees(math.atan(k[0])))
        asc, desc, up_loop, low_loop, oval = {}, {}, {}, {}, {}
        for ch in "bdfhklt":
            g = self.glyph(ch)
            if g is None:
                continue
            a, base = g
            rows = np.where(a.any(1))[0]
            asc[ch] = (base - rows[0]) / xh - 1
            up_loop[ch] = self.hole(a, base, xh, 1.02, 9, 0.22)
        for ch in "gjpqyf":
            g = self.glyph(ch)
            if g is None:
                continue
            a, base = g
            rows = np.where(a.any(1))[0]
            desc[ch] = (rows[-1] - base) / xh
            low_loop[ch] = self.hole(a, base, xh, -9, 0.0, 0.22)
        for ch in "aodgq":
            g = self.glyph(ch)
            if g is None:
                continue
            a, base = g
            oval[ch] = self.hole(a, base, xh, 0.12, 0.95, 0.3)
        dot = None
        g = self.glyph("i")
        if g is not None:
            a, base = g
            n, lab, st, ce = cv2.connectedComponentsWithStats(a.astype(np.uint8), connectivity=8)
            if n == 3:
                k = 1 + int(np.argmin(st[1:, 4]))
                j = 3 - k
                stem_top = st[j, 1]
                row = np.where(lab[stem_top + 4] == j)[0]
                dot = {
                    "above": (base - ce[k][1]) / xh - 1,
                    "gap": (stem_top - ce[k][1]) / xh,
                    "dx": (ce[k][0] - row.mean()) / xh,
                    "w": st[k, 2] / xh,
                    "h": st[k, 3] / xh,
                }
        bar = None
        g = self.glyph("t")
        if g is not None:
            a, base = g
            rows = np.where(a.any(1))[0]
            top = base - rows[0]
            best = None
            for y in range(rows[0], rows[-1]):
                h = base - y
                if h < 0.55 * xh or h > top:
                    continue
                r = a[y]
                d = np.diff(np.concatenate([[0], r.astype(np.int8), [0]]))
                s, e = np.where(d == 1)[0], np.where(d == -1)[0]
                if len(s):
                    w = (e - s).max()
                    if best is None or w > best[0]:
                        i = int(np.argmax(e - s))
                        best = (w, h, s[i], e[i])
            if best and best[0] > 0.3 * xh:
                same = [best[1]]
                bar = {"height": best[1] / top, "len": best[0] / xh, "level": best[1] / xh, "stem": top / xh}
        return {
            "lean": float(np.median(leans)) if len(leans) >= 4 else None,
            "lean_sd": float(np.std(leans)) if leans else None,
            "asc": asc, "desc": desc, "up_loop": up_loop, "low_loop": low_loop, "oval": oval, "dot": dot, "bar": bar,
        }

    @staticmethod
    def hole(a, base, xh, lo, hi, need):
        inv = (~a).astype(np.uint8)
        n, lab, st, ce = cv2.connectedComponentsWithStats(inv, connectivity=4)
        for k in range(1, n):
            x, y, w, h, area = st[k]
            if x == 0 or y == 0 or area < (0.07 * xh) ** 2:
                continue
            mid = (base - ce[k][1]) / xh
            if lo <= mid <= hi and h / xh >= need:
                return True
        return False


def render_page(font, rng, photo):
    w_mm, h_mm = rng.choice([(210, 297), (215.9, 279.4)])
    W, H = int(w_mm * MM * SS), int(h_mm * MM * SS)
    page = np.zeros((H, W), np.uint8)
    p = {
        "font": font.name, "paper": [w_mm, h_mm],
        "xh_mm": rng.uniform(1.7, 4.2),
        "shear_deg": rng.uniform(-24, 30),
        "slope_deg": rng.choice([0, 0, 1, -1]) * rng.uniform(0.5, 5.5),
        "space": rng.uniform(1.0, 3.2),  # word gap in x heights
        "pitch": rng.uniform(2.9, 5.0),  # line pitch in x heights
        "left_mm": rng.uniform(8, 45), "right_mm": rng.uniform(6, 45), "top_mm": rng.uniform(10, 50),
        "drift_mm": rng.choice([0, 0, 1, -1]) * rng.uniform(0.8, 2.6),
        "wobble": rng.choice([0, 0.05, 0.12]),
        "slant_jitter": rng.choice([0, 3, 8]),
        "size_jitter": rng.choice([0, 0.06, 0.14]),
        "bow": rng.choice([0, 0, 1, -1]) * rng.uniform(0.35, 0.9),
        "ink": rng.uniform(0.55, 0.95),
    }
    if p["left_mm"] + p["right_mm"] > w_mm * 0.42:
        p["right_mm"] = max(6, w_mm * 0.42 - p["left_mm"])
    xh = p["xh_mm"] * MM * SS
    f = ImageFont.truetype(font.path, max(8, int(round(xh / font.xh))))
    k0 = math.tan(math.radians(p["shear_deg"]))
    words = (TEXT * 3).split()
    y = p["top_mm"] * MM * SS + 2.2 * xh
    pitch = p["pitch"] * xh
    # keep neighbouring lines from running into each other
    reach = max(list(font.facts["asc"].values()) + [1]) + max(list(font.facts["desc"].values()) + [1])
    pitch = max(pitch, (1.15 + 0.95 * reach) * xh)
    p["pitch"] = pitch / xh
    i = 0
    lines = []
    left = p["left_mm"] * MM * SS
    right = W - p["right_mm"] * MM * SS
    n = 0
    while y < H - 12 * MM * SS and n < 24 and i < len(words):
        x = left + n * p["drift_mm"] * MM * SS
        if x > right - 14 * xh or x < 3 * MM * SS:
            break
        a = math.radians(p["slope_deg"])
        row = []
        x_start = x
        while i < len(words):
            word = words[i]
            size_k = 1 + rng.gauss(0, 1) * p["size_jitter"]
            size_k = min(1.4, max(0.65, size_k))
            fk = f if p["size_jitter"] == 0 else ImageFont.truetype(font.path, max(8, int(round(xh * size_k / font.xh))))
            jit = rng.gauss(0, 1) * p["slant_jitter"]
            k = math.tan(math.radians(p["shear_deg"] + jit))
            box = fk.getbbox(word, anchor="ls")
            pad = int(3 * xh)
            ww, up, dn = box[2] - box[0], -box[1], box[3]
            im = Image.new("L", (ww + 2 * pad + int(4 * xh), up + dn + 2 * pad), 0)
            ImageDraw.Draw(im).text((pad - box[0] + int(2 * xh), pad + up), word, font=fk, fill=255, anchor="ls")
            arr = np.asarray(im)
            ox, oy = pad + int(2 * xh), pad + up
            # shear about the baseline, then turn by the line slope
            c, s = math.cos(a), math.sin(a)
            t = (x - x_start) / max(1.0, right - x_start)
            # bow: middle of the line lower (+) or higher (-) than the ends
            by = -math.tan(a) * (x - x_start) + p["bow"] * xh * 4 * t * (1 - t) + rng.gauss(0, 1) * p["wobble"] * xh
            M = np.array([[c, 0, 0], [0, 1, 0]], np.float64)
            shear = np.array([[1, -k, k * oy], [0, 1, 0], [0, 0, 1]], np.float64)
            rot = np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]], np.float64)
            T0 = np.array([[1, 0, -ox], [0, 1, -oy], [0, 0, 1]], np.float64)
            T1 = np.array([[1, 0, x], [0, 1, y + by], [0, 0, 1]], np.float64)
            A = T1 @ rot @ T0 @ shear
            corners = np.array([[0, 0, 1], [arr.shape[1], 0, 1], [arr.shape[1], arr.shape[0], 1], [0, arr.shape[0], 1]]).T
            q = A @ corners
            X0, Y0 = int(q[0].min()), int(q[1].min())
            X1, Y1 = int(q[0].max()) + 2, int(q[1].max()) + 2
            A2 = np.array([[1, 0, -X0], [0, 1, -Y0], [0, 0, 1]]) @ A
            out = cv2.warpAffine(arr, A2[:2], (X1 - X0, Y1 - Y0), flags=cv2.INTER_LINEAR)
            ys, xs = np.where(out > 100)
            if len(xs) and X0 + xs.max() > right and row:
                break
            i += 1
            if not len(xs):
                continue
            cx0, cy0, cx1, cy1 = max(0, X0), max(0, Y0), min(W, X1), min(H, Y1)
            if cx1 > cx0 and cy1 > cy0:
                sub = out[cy0 - Y0:cy1 - Y0, cx0 - X0:cx1 - X0]
                page[cy0:cy1, cx0:cx1] = np.maximum(page[cy0:cy1, cx0:cx1], sub)
            row.append({
                "t": word, "x0": float(X0 + xs.min()) / SS, "x1": float(X0 + xs.max()) / SS,
                "y0": float(Y0 + ys.min()) / SS, "y1": float(Y0 + ys.max()) / SS,
                "base": [x / SS, (y + by) / SS], "lean": p["shear_deg"] + jit, "size": size_k,
            })
            x += (ww * 1.0 + p["space"] * xh) * c
        if not row:
            break
        lines.append(row)
        y += pitch
        n += 1
    ink = cv2.resize(page, (W // SS, H // SS), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    text = " ".join(w["t"] for r in lines for w in r)
    F = font.facts
    share = lambda table: (lambda v: sum(v) / len(v) if v else None)([1.0 if table[c] else 0.0 for c in text if c in table])
    mids = lambda table: (lambda v: float(np.median(v)) if v else None)([table[c] for c in text if c in table])
    kfont = math.tan(math.radians(F["lean"])) if F["lean"] is not None else None
    truth = {
        **p, "lines": lines, "n_words": sum(len(r) for r in lines), "n_lines": len(lines),
        "lean": None if kfont is None else math.degrees(math.atan(kfont + k0)),
        "font_facts": F,
        "asc": mids(F["asc"]), "desc": mids(F["desc"]),
        "up_loop": share(F["up_loop"]), "low_loop": share(F["low_loop"]), "oval_closed": share(F["oval"]),
        "n_dots": sum(text.count(c) for c in "ij"), "n_t": text.count("t"), "n_letters": sum(ch.isalpha() for ch in text),
        "text": text,
    }
    paper = np.array([rng.uniform(232, 250), rng.uniform(232, 248), rng.uniform(222, 246)], np.float32)
    tone = np.array(rng.choice([(25, 25, 30), (30, 45, 130), (20, 35, 90)]), np.float32)
    a = (ink * p["ink"])[..., None]
    img = paper * (1 - a) + tone * a
    if not photo:
        return np.clip(img, 0, 255).astype(np.uint8), truth
    h, w = ink.shape
    ruled = rng.random() < 0.4
    truth["ruled"] = ruled
    if ruled:
        gap = rng.choice([7.1, 8.0, 8.7]) * MM
        y0 = 22 * MM
        col = np.array([150, 175, 215], np.float32)
        while y0 < h - 5:
            for dy in (0, 1, 2):
                r = img[int(y0) + dy]
                img[int(y0) + dy] = np.minimum(r, col + (255 - col) * 0.1)
            y0 += gap
    # photograph it: camera angle, uneven light, blur, grain, JPEG
    oh, ow = int(h * 1.12), int(w * 1.14)
    m = 0.055
    dst = np.float32([[ow * rng.uniform(0.01, m), oh * rng.uniform(0.01, m)], [ow * (1 - rng.uniform(0.01, m)), oh * rng.uniform(0.01, m)],
                      [ow * (1 - rng.uniform(0.01, m)), oh * (1 - rng.uniform(0.01, m))], [ow * rng.uniform(0.01, m), oh * (1 - rng.uniform(0.01, m))]])
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    P = cv2.getPerspectiveTransform(src, dst)
    nrng = np.random.default_rng(rng.randrange(1 << 30))
    desk = np.array(rng.choice([(120, 90, 60), (70, 70, 75), (150, 120, 90), (40, 42, 45)]), np.float32)
    grain = cv2.GaussianBlur(nrng.normal(0, 1, (oh, ow)).astype(np.float32), (0, 0), 9) * 60
    bg = desk + grain[..., None]
    out = cv2.warpPerspective(img, P, (ow, oh), flags=cv2.INTER_AREA)
    mk = cv2.warpPerspective(np.ones((h, w), np.float32), P, (ow, oh))
    out = out * mk[..., None] + bg * (1 - mk[..., None])
    yy, xx = np.mgrid[0:oh, 0:ow].astype(np.float32)
    ang = rng.uniform(0, 2 * math.pi)
    g = (math.cos(ang) * (xx / ow - 0.5) + math.sin(ang) * (yy / oh - 0.5))
    light = 0.86 + rng.uniform(0.1, 0.32) * g
    out *= light[..., None]
    out *= np.array([1.0, rng.uniform(0.95, 1.0), rng.uniform(0.82, 1.0)], np.float32)
    out = cv2.GaussianBlur(out, (0, 0), rng.uniform(0.5, 1.3))
    out += nrng.normal(0, rng.uniform(1.5, 5), out.shape)
    truth["corners"] = dst.tolist()
    return np.clip(out, 0, 255).astype(np.uint8), truth


if __name__ == "__main__":
    fonts, out = sys.argv[1], sys.argv[2]
    photo = len(sys.argv) > 3 and sys.argv[3] == "photo"
    seed = int(sys.argv[4]) if len(sys.argv) > 4 else 1
    count = int(sys.argv[5]) if len(sys.argv) > 5 else 40
    part = int(sys.argv[6]) if len(sys.argv) > 6 else 0
    parts = int(sys.argv[7]) if len(sys.argv) > 7 else 1
    os.makedirs(out, exist_ok=True)
    names = sorted(x for x in os.listdir(fonts) if x.endswith(".ttf"))
    for i in range(part, count, parts):
        rng = random.Random(seed * 1000 + i)
        font = Font(os.path.join(fonts, names[i % len(names)]))
        img, truth = render_page(font, rng, photo)
        stem = os.path.join(out, f"{'p' if photo else 'c'}{i:03d}_{font.name}")
        Image.fromarray(img).save(stem + ".jpg", quality=88 if photo else 95)
        json.dump(truth, open(stem + ".json", "w"))
