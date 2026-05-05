from __future__ import annotations

import argparse
import subprocess
import sys
from collections import deque
from pathlib import Path

from PIL import Image


def is_background_pixel(pixel: tuple[int, int, int, int], threshold: int) -> bool:
    r, g, b, a = pixel
    if a == 0:
        return True
    return r >= threshold and g >= threshold and b >= threshold


def has_transparent_neighbor(image: Image.Image, x: int, y: int) -> bool:
    pixels = image.load()
    width, height = image.size
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if nx < 0 or ny < 0 or nx >= width or ny >= height:
            return True
        if pixels[nx, ny][3] == 0:
            return True
    return False


def trim_edge_halo(image: Image.Image, threshold: int) -> None:
    pixels = image.load()
    width, height = image.size
    to_clear: list[tuple[int, int]] = []
    for y in range(height):
        for x in range(width):
            pixel = pixels[x, y]
            if pixel[3] == 0:
                continue
            if not is_background_pixel(pixel, threshold):
                continue
            if has_transparent_neighbor(image, x, y):
                to_clear.append((x, y))

    for x, y in to_clear:
        pixels[x, y] = (0, 0, 0, 0)


def crop_to_visible_bounds(image: Image.Image, padding: int = 1) -> Image.Image:
    bbox = image.getbbox()
    if bbox is None:
        return image
    left, top, right, bottom = bbox
    left = max(0, left - padding)
    top = max(0, top - padding)
    right = min(image.size[0], right + padding)
    bottom = min(image.size[1], bottom + padding)
    return image.crop((left, top, right, bottom))


def remove_outer_white_background(source: Path, output_png: Path, threshold: int) -> None:
    image = Image.open(source).convert('RGBA')
    pixels = image.load()
    width, height = image.size
    visited = [[False for _ in range(width)] for _ in range(height)]
    queue: deque[tuple[int, int]] = deque()

    def enqueue(x: int, y: int) -> None:
        if x < 0 or y < 0 or x >= width or y >= height:
            return
        if visited[y][x]:
            return
        visited[y][x] = True
        if is_background_pixel(pixels[x, y], threshold):
            queue.append((x, y))

    for x in range(width):
        enqueue(x, 0)
        enqueue(x, height - 1)
    for y in range(height):
        enqueue(0, y)
        enqueue(width - 1, y)

    while queue:
        x, y = queue.popleft()
        pixels[x, y] = (0, 0, 0, 0)
        enqueue(x + 1, y)
        enqueue(x - 1, y)
        enqueue(x, y + 1)
        enqueue(x, y - 1)

    trim_edge_halo(image, max(220, threshold - 12))
    image = crop_to_visible_bounds(image)

    output_png.parent.mkdir(parents=True, exist_ok=True)
    image.save(output_png)


def render_with_img2text(img2text_dir: Path, input_png: Path, width: int, output_txt: Path, mode: str) -> None:
    cmd = [
        sys.executable,
        'img2text.py',
        str(input_png),
        '-w',
        str(width),
        '-c',
        '-m',
        mode,
        '-o',
        str(output_txt),
    ]
    subprocess.run(cmd, cwd=img2text_dir, check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description='Generate PepaPico splash ANSI asset from an image.')
    parser.add_argument('--input', required=True)
    parser.add_argument('--png-output', required=True)
    parser.add_argument('--ansi-output', required=True)
    parser.add_argument('--img2text-dir', required=True)
    parser.add_argument('--white-threshold', type=int, default=245)
    parser.add_argument('--width', type=int, default=34)
    parser.add_argument('--mode', choices=['a', 'b', 'c'], default='a')
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    png_output = Path(args.png_output).resolve()
    ansi_output = Path(args.ansi_output).resolve()
    img2text_dir = Path(args.img2text_dir).resolve()

    remove_outer_white_background(input_path, png_output, args.white_threshold)
    render_with_img2text(img2text_dir, png_output, args.width, ansi_output, args.mode)


if __name__ == '__main__':
    main()