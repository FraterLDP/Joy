#!/usr/bin/env python3
"""Draw Joy's app icon. A warm square and an open page, original to this app."""

import struct
import zlib
from pathlib import Path


def write_png(path: Path, size: int, pixels: bytes) -> None:
    if len(pixels) != size * size * 4:
        raise SystemExit("pixel buffer has the wrong size")

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(pixels[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def inside_round_rect(x: float, y: float, left: float, top: float, right: float, bottom: float, radius: float) -> bool:
    if x < left or x > right or y < top or y > bottom:
        return False
    cx = min(max(x, left + radius), right - radius)
    cy = min(max(y, top + radius), bottom - radius)
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius**2


def icon_pixels(size: int) -> bytes:
    pixels = bytearray(size * size * 4)
    paper = (246, 241, 232, 255)
    ember = (141, 78, 52, 255)
    page = (255, 250, 244, 255)
    spine = (232, 214, 196, 255)
    for y in range(size):
        for x in range(size):
            nx = (x + 0.5) / size
            ny = (y + 0.5) / size
            color = paper
            if inside_round_rect(nx, ny, 0.12, 0.12, 0.88, 0.88, 0.12):
                color = ember
            left_page = inside_round_rect(nx, ny, 0.26, 0.24, 0.49, 0.76, 0.03)
            right_page = inside_round_rect(nx, ny, 0.51, 0.24, 0.74, 0.76, 0.03)
            if left_page or right_page:
                color = page
            if 0.485 <= nx <= 0.515 and 0.26 <= ny <= 0.74:
                color = spine
            offset = (y * size + x) * 4
            pixels[offset : offset + 4] = bytes(color)
    return bytes(pixels)


if __name__ == "__main__":
    out = Path(__file__).resolve().parents[1] / "src-tauri" / "app-icon.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    write_png(out, 1024, icon_pixels(1024))
    print(out)
