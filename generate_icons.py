import math
import os
import struct
import zlib

# Genera PNG antialiased ad alta qualità (senza dipendenze esterne)
# Sfondo blu notte radiale + montagna innevata + fiocco di neve cristallino 6 punte

def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)

def dist_seg(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    c1 = vx * wx + vy * wy
    if c1 <= 0:
        return math.hypot(px - ax, py - ay)
    c2 = vx * vx + vy * vy
    if c2 <= c1:
        return math.hypot(px - bx, py - by)
    t = c1 / c2
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))

def build_segments():
    segs = []
    cx, cy = 256.0, 188.0
    for k in range(6):
        ang = math.radians(k * 60 - 90)
        ca, sa = math.cos(ang), math.sin(ang)
        # Braccio principale
        segs.append((cx, cy, cx + 114 * ca, cy + 114 * sa, 7.5))
        # Due coppie di rami a V
        for r_base, r_tip, spread in [(86, 66, 26), (52, 38, 18)]:
            bx, by = cx + r_base * ca, cy + r_base * sa
            px, py = -sa, ca  # perpendicolare
            for side in (-1, 1):
                tx = cx + r_tip * ca + side * spread * px
                ty = cy + r_tip * sa + side * spread * py
                segs.append((bx, by, tx, ty, 6.2))
    # Esagono centrale
    pts = [(cx + 26 * math.cos(math.radians(k * 60 - 90)),
            cy + 26 * math.sin(math.radians(k * 60 - 90))) for k in range(6)]
    for k in range(6):
        ax, ay = pts[k]
        bx, by = pts[(k + 1) % 6]
        segs.append((ax, ay, bx, by, 5.2))
    return segs

SEGS = build_segments()

def mountain_y(x):
    # Profilo stilizzato Pollino (y cresce verso il basso)
    if x < 145:
        return 420 - (x / 145.0) * 115
    elif x < 235:
        return 305 + ((x - 145.0) / 90.0) * 65
    elif x < 355:
        return 370 - ((x - 235.0) / 120.0) * 95
    else:
        return 275 + ((x - 355.0) / 157.0) * 125

def render_png(size, out_path):
    rows = []
    scale = 512.0 / size
    for py in range(size):
        y = (py + 0.5) * scale
        row = bytearray([0])  # filter type 0
        for px in range(size):
            x = (px + 0.5) * scale
            # Sfondo radiale blu notte
            d_bg = math.hypot(x - 256.0, y - 175.0) / 360.0
            t = clamp(d_bg)
            r = 32 * (1 - t) + 9 * t
            g = 62 * (1 - t) + 15 * t
            b = 115 * (1 - t) + 30 * t

            # Montagna sul fondo
            my = mountain_y(x)
            if y >= my:
                mt = clamp((y - my) / 180.0)
                mr = 30 * (1 - mt) + 11 * mt
                mg = 58 * (1 - mt) + 19 * mt
                mb = 95 * (1 - mt) + 36 * mt
                # Cime innevate
                if (abs(x - 145) < 35 and y - my < 24) or (abs(x - 355) < 42 and y - my < 28):
                    mr, mg, mb = 215, 238, 252
                alpha_m = clamp((y - my) / 2.5)
                r = r * (1 - alpha_m) + mr * alpha_m
                g = g * (1 - alpha_m) + mg * alpha_m
                b = b * (1 - alpha_m) + mb * alpha_m

            # Alone morbido dietro al fiocco
            d_glow = math.hypot(x - 256.0, y - 212.0) / 160.0
            if d_glow < 1.0:
                gl = (1.0 - d_glow) ** 2 * 0.28
                r = r * (1 - gl) + 56 * gl
                g = g * (1 - gl) + 189 * gl
                b = b * (1 - gl) + 248 * gl

            # Fiocco di neve antialiased
            min_d = 999.0
            for ax, ay, bx, by, rad in SEGS:
                d = dist_seg(x, y, ax, ay, bx, by) - rad
                if d < min_d:
                    min_d = d
            if min_d < 2.0:
                af = clamp(1.0 - (min_d / 2.2))
                # Sfumatura bianco -> azzurro ghiaccio
                fg = clamp((x + y) / 760.0)
                fr = 255 * (1 - fg) + 110 * fg
                fgc = 255 * (1 - fg) + 215 * fg
                fb = 255
                r = r * (1 - af) + fr * af
                g = g * (1 - af) + fgc * af
                b = b * (1 - af) + fb * af

            row.extend((int(clamp(r, 0, 255)), int(clamp(g, 0, 255)), int(clamp(b, 0, 255)), 255))
        rows.append(bytes(row))

    raw = b"".join(rows)
    def chunk(tag, data):
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack("!IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(png)
    print(f"Generated {out_path} ({size}x{size}, {len(png)} bytes)")

render_png(180, "icons/apple-touch-icon.png")
render_png(192, "icons/icon-192.png")
render_png(512, "icons/icon-512.png")
