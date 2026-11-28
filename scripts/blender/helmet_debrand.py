"""
Removes the original maker's logo and certification sticker from the helmet
textures. Plain numpy, so build_parts.py can run it inside Blender.

Textures are RGBA float arrays, rows top-down. Logo pixels (white lettering,
red stripes) are masked, the mask is grown by 2 px for antialiased edges, and
the hole is filled from the surrounding pixels, outward in.
"""
import numpy as np


def _grow(mask, n):
    for _ in range(n):
        m = mask.copy()
        m[1:] |= mask[:-1]; m[:-1] |= mask[1:]
        m[:, 1:] |= mask[:, :-1]; m[:, :-1] |= mask[:, 1:]
        mask = m
    return mask


def _fill(img, mask):
    img = img.copy()
    known = ~mask
    for _ in range(400):
        if known.all():
            break
        acc = np.zeros_like(img)
        cnt = np.zeros(mask.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (2, 0), (-2, 0), (0, 2), (0, -2)):
            k = np.roll(known, (dy, dx), (0, 1))
            acc += np.roll(img, (dy, dx), (0, 1)) * k[..., None]
            cnt += k
        new = (~known) & (cnt > 0)
        img[new] = acc[new] / cnt[new][:, None]
        known = known | new
    return img


def logo_mask(rgb, zone_top=0.0):
    mn, mx = rgb.min(2), rgb.max(2)
    light = (mn > 0.45) & (mx - mn < 0.15)           # white lettering, sticker
    red = (rgb[..., 0] > 0.3) & (rgb[..., 0] > 2.2 * rgb[..., 1]) & (rgb[..., 0] > 2.2 * rgb[..., 2])
    mask = light | red
    mask[: int(zone_top * rgb.shape[0])] = False
    return _grow(mask, 5)  # wide enough to swallow the sticker's dark print


def debrand(rgba, kind):
    """kind 'shell': logo + sticker in the lower part of the carbon shell
    texture. kind 'liner': white lettering printed on the red liner."""
    rgb = rgba[..., :3]
    if kind == "shell":
        mask = logo_mask(rgb, zone_top=0.58)
    else:
        # white print on red: anywhere green and blue rise well above the red cloth
        g, b = rgb[..., 1], rgb[..., 2]
        mask = _grow((g > 0.22) & (b > 0.22) & (rgb[..., 0] > 0.45), 2)
    out = rgba.copy()
    out[..., :3] = _fill(rgb, mask)
    return out, int(mask.sum())
