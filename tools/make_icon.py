"""Draws the home-screen icon (a turtle from above) as PNG, no libraries needed.
Usage: python3 tools/make_icon.py"""
import math, struct, zlib

def png(path, size):
    S = 4  # supersampling
    def color_at(x, y):
        # coordinates in a 0..1 square, y down
        u, v = x / size, y / size
        def ell(cx, cy, rx, ry):
            return ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1
        dark, light, shell = (30, 86, 49), (139, 195, 74), (76, 175, 80)
        if ell(0.5, 0.52, 0.25, 0.30):
            if abs(u - 0.5) < 0.012 or abs(v - 0.52) < 0.012:
                return dark
            if ell(0.5, 0.52, 0.27, 0.32) and not ell(0.5, 0.52, 0.235, 0.285):
                return dark
            return shell
        if ell(0.5, 0.52, 0.27, 0.32):
            return dark
        if ell(0.5, 0.17, 0.10, 0.11):
            if ell(0.46, 0.14, 0.018, 0.018) or ell(0.54, 0.14, 0.018, 0.018):
                return dark
            return light
        for lx, ly in ((0.25, 0.34), (0.75, 0.34), (0.27, 0.72), (0.73, 0.72)):
            if ell(lx, ly, 0.08, 0.065):
                return light
        if abs(u - 0.5) < 0.06 * (1 - (v - 0.80) / 0.1) and 0.80 <= v <= 0.9:
            return light
        return (255, 253, 247)
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0, 0, 0]
            for sy in range(S):
                for sx in range(S):
                    c = color_at(x + (sx + 0.5) / S, y + (sy + 0.5) / S)
                    for i in range(3):
                        acc[i] += c[i]
            row += bytes(a // (S * S) for a in acc)
        rows.append(bytes(row))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
    data += chunk(b'IDAT', zlib.compress(b''.join(rows), 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)

png('icon-180.png', 180)
png('icon-512.png', 512)
