"""Paint the two cloud layers used by sky.js.

Writes one image: the near layer above the far layer, both with alpha and both
seamless from left to right. Needs numpy and Pillow.
"""
import sys
import numpy as np
from PIL import Image

W = int(sys.argv[2]) if len(sys.argv) > 2 else 3072
H = W // 3              # full sky height, from the zenith to the horizon
NEAR = (0.0, 0.72)      # part of the sky covered by each layer
FAR = (0.40, 1.0)

WHITE = np.array([255, 255, 255.0])
CREAM = np.array([236, 243, 255.0])
LILAC = np.array([176, 197, 240.0])
SHADE = np.array([126, 156, 220.0])
DEEP = np.array([96, 128, 204.0])


def smooth(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def lattice(seed, nx, ny):
    return np.random.default_rng(seed).random((ny, nx), dtype=np.float32)


def noise(x, y, nx, seed):
    """Value noise. x runs 0..1 and wraps after nx cells; y is in cells."""
    g = lattice(seed, nx, 64)
    u = x * nx
    i, j = np.floor(u).astype(int), np.floor(y).astype(int)
    f, k = u - i, y - j
    f, k = f * f * (3 - 2 * f), k * k * (3 - 2 * k)
    a = g[j % 64, i % nx] * (1 - f) + g[j % 64, (i + 1) % nx] * f
    b = g[(j + 1) % 64, i % nx] * (1 - f) + g[(j + 1) % 64, (i + 1) % nx] * f
    return a * (1 - k) + b * k


def fbm(x, y, nx, seed, octaves=4, gain=.5):
    total, amp, norm = 0, 1, 0
    for o in range(octaves):
        total = total + amp * noise(x, y * 2 ** o, nx * 2 ** o, seed + o)
        norm += amp
        amp *= gain
    return total / norm


def puffs(x, y, nx, seed):
    """Round billows: one minus the distance to the nearest scattered point."""
    rng = np.random.default_rng(seed)
    px, py = rng.random((64, nx), np.float32), rng.random((64, nx), np.float32)
    u = x * nx
    i, j = np.floor(u).astype(int), np.floor(y).astype(int)
    best = np.full(np.broadcast(x, y).shape, 9, np.float32)
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            a, b = (j + dj) % 64, (i + di) % nx
            d = (i + di + px[a, b] - u) ** 2 + (j + dj + py[a, b] - y) ** 2
            best = np.minimum(best, d)
    return 1 - np.sqrt(best)


def billow(x, y, nx, seed):
    return (.52 * puffs(x, y, nx, seed) + .28 * puffs(x, y * 2.1, int(nx * 2.1), seed + 11)
            + .14 * puffs(x, y * 4.3, int(nx * 4.3), seed + 23)
            + .06 * puffs(x, y * 9, nx * 9, seed + 31))


def over(rgb, alpha, c, a):
    out = a + alpha * (1 - a)
    rgb[:] = (c * a[..., None] + rgb * (alpha * (1 - a))[..., None]) / np.maximum(out, 1e-4)[..., None]
    alpha[:] = out


def shade(light):
    """Four flat tones with short painted transitions."""
    c = DEEP + (SHADE - DEEP) * smooth(.06, .16, light)[..., None]
    c = c + (LILAC - c) * smooth(.26, .36, light)[..., None]
    c = c + (CREAM - c) * smooth(.52, .59, light)[..., None]
    return c + (WHITE - c) * smooth(.66, .72, light)[..., None]


def bank(rgb, alpha, x, v, base, height, nx, seed, cover, lit=1., flat=1.):
    """One row of cumulus standing on a ragged, shaded base."""
    base = base + height * .34 * (fbm(x, np.full_like(x, seed * .73), max(3, nx // 3), seed + 60, 2) - .5)
    y = (v - base) * nx * .52 * flat + 20
    warp = fbm(x, y * .8, nx, seed + 50, 3) - .5
    xs = (x + warp * .35 / nx) % 1
    skyline = fbm(x, np.full_like(x, seed * .37), max(3, nx // 4), seed + 70, 3)
    top = smooth(1 - cover, 1.12 - cover * .45, skyline)
    b = billow(xs, y, nx, seed)
    up = (base - v) / height                        # 0 at the base, 1 at full height
    inside = top * 1.06 - up + 1.05 * (b - .55) - .55 * (1 - smooth(0, .16, top))
    under = up + .20 + .55 * (fbm(x, y * 2, nx * 2, seed + 90, 4) - .5)
    edge = .012 + .028 * fbm(x, y, nx, seed + 95, 2)
    a = smooth(0, edge, inside) * smooth(0, .16, under)
    # Sun from the upper left: compare the relief with a point toward it.
    sun = billow((xs - .10 / nx) % 1, y - .16, nx, seed)
    relief = b - sun
    light = .50 + 2.5 * relief + .50 * (up / np.maximum(top, .12) - .50) - .20 * smooth(.10, .75, inside)
    light = light + .30 * (1 - smooth(.0, .16, inside)) * smooth(-.04, .06, relief)
    light = light * lit + .10 * (fbm(x, y * 3, nx * 3, seed + 99, 3) - .5)
    c = shade(light)
    haze = smooth(.30, -.12, up)[..., None]
    c = c + (LILAC - c) * haze * .5
    over(rgb, alpha, c, a.astype(np.float32))


def torn(rgb, alpha, x, v, seed, nx, lo, hi, cover):
    """Broken overhead cloud, mostly in its own shadow with bright rims."""
    y = v * nx * .95 + 7
    wx = fbm(x, y, nx, seed + 1, 3) - .5
    wy = fbm(x, y, nx, seed + 5, 3) - .5
    xs, ys = (x + .55 * wx / nx) % 1, y + .5 * wy

    def field(dx, dy):
        xx = (xs + dx / nx) % 1
        return .60 * fbm(xx, ys + dy, nx, seed, 6, .62) + .40 * (.35 + .65 * billow(xx, (ys + dy) * 2, nx * 2, seed + 40))
    f = field(0, 0)
    gate = smooth(lo - .10, lo + .06, v) * (1 - smooth(hi - .16, hi, v))
    cut = 1 - cover + .30 * (1 - gate)
    d = f - cut
    a = smooth(0, .022, d) * smooth(0, .3, gate)
    rim = (f - field(-.05, -.12)) * 5.2
    light = .27 + rim * .55 + .34 * (1 - smooth(.0, .055, d)) * smooth(-.02, .05, rim) + .5 * (fbm(x, y * 3, nx * 3, seed + 9, 3) - .5)
    over(rgb, alpha, shade(light), a.astype(np.float32))


def layer(lo, hi, paint):
    h = round(H * (hi - lo)) // 2 * 2
    v, x = np.mgrid[0:h, 0:W].astype(np.float32)
    x = (x + .5) / W
    v = lo + (v + .5) / h * (hi - lo)
    rgb, alpha = np.full((h, W, 3), LILAC, np.float32), np.zeros((h, W), np.float32)
    paint(rgb, alpha, x, v)
    return np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8)


def near(rgb, alpha, x, v):
    torn(rgb, alpha, x, v, 214, 8, 0., .36, .475)
    bank(rgb, alpha, x, v, .52, .33, 14, 317, .74)


def far(rgb, alpha, x, v):
    bank(rgb, alpha, x, v, .70, .21, 22, 433, .74)
    bank(rgb, alpha, x, v, .83, .12, 26, 547, .56, .92)
    bank(rgb, alpha, x, v, .92, .065, 42, 655, .66, .88)


if __name__ == "__main__":
    sheet = np.vstack([layer(*NEAR, near), layer(*FAR, far)])
    out = Image.fromarray(sheet, "RGBA")
    if sys.argv[1].endswith(".webp"):
        out.save(sys.argv[1], quality=66, alpha_quality=70, method=6)
    else:
        out.save(sys.argv[1])
    print(out.size)
