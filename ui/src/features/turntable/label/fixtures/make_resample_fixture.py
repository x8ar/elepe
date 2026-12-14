"""Writes the Pillow reference output that `resample.test.ts` pins byte for byte.

Run it from anywhere (our own script, so without `-I`); it needs Pillow:

    python make_resample_fixture.py

It writes, next to this file, the BILINEAR resample to 64 x 64 of two
deterministic RGBA patterns: 300 x 300 and 300 x 200. The pattern is defined
here and, identically, in `resample.test.ts`:

  * an LCG, state = (state * 1664525 + 1013904223) mod 2^32, starting at 1,
    stepped once per colour channel in raster order (R, G, B of each pixel);
  * each channel is (gradient + (state >> 24)) >> 1, where the gradients are
    R: x * 255 // (width - 1), G: y * 255 // (height - 1), B: (7x + 13y) % 256;
  * alpha is 255 (covers are opaque, so Pillow's premultiply is the identity).

The committed fixtures were made with Pillow 12.3.0.
"""

from pathlib import Path

import PIL
from PIL import Image

HERE = Path(__file__).parent
TARGET = (64, 64)


def pattern(width: int, height: int) -> bytes:
    state = 1
    out = bytearray()
    for y in range(height):
        for x in range(width):
            gradient = (x * 255 // (width - 1), y * 255 // (height - 1), (7 * x + 13 * y) % 256)
            for base in gradient:
                state = (state * 1664525 + 1013904223) & 0xFFFFFFFF
                out.append((base + (state >> 24)) >> 1)
            out.append(255)
    return bytes(out)


def main() -> None:
    for width, height, name in ((300, 300, "resample-300-to-64.rgba"), (300, 200, "resample-300x200-to-64.rgba")):
        image = Image.frombytes("RGBA", (width, height), pattern(width, height))
        out = image.resize(TARGET, Image.BILINEAR).tobytes()
        (HERE / name).write_bytes(out)
        print(f"{name}: {len(out)} bytes (Pillow {PIL.__version__})")


if __name__ == "__main__":
    main()
