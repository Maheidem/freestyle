import { spawnSync } from "node:child_process";

// Pixel diff with Pillow (python3 -I: no local modules).
const DIFF_PY = `
import sys
from PIL import Image, ImageChops
a = Image.open(sys.argv[1]).convert("RGB")
b = Image.open(sys.argv[2]).convert("RGB")
if a.size != b.size:
    print(f"SIZE_MISMATCH real={a.size} snap={b.size}"); b = b.resize(a.size)
d = ImageChops.difference(a, b)
px = list(d.get_flattened_data() if hasattr(d, 'get_flattened_data') else d.getdata()); n = len(px)
exact = sum(1 for p in px if max(p) > 0)
over = sum(1 for p in px if max(p) > 16)
mask = Image.new("RGB", a.size, (0, 0, 0))
mask.putdata([(255, 0, 0) if max(p) > 16 else (0, 0, 0) for p in px])
Image.blend(a, mask, 0.6).save(sys.argv[3])
print(f"exact={100*exact/n:.3f}% over16={100*over/n:.3f}%")
`;

// Percentages of differing pixels (any channel > 0, > 16). `line` is the raw
// script output (the snapshot DIFF line); numbers are NaN if the script failed.
export function pixelDiff(realPng, snapPng, diffPng) {
  const r = spawnSync(
    "python3",
    ["-I", "-c", DIFF_PY, realPng, snapPng, diffPng],
    {
      encoding: "utf8",
    },
  );
  const line = r.stdout.trim() || r.stderr.trim();
  const num = (k) =>
    Number(r.stdout.match(new RegExp(`${k}=([\\d.]+)%`))?.[1] ?? Number.NaN);
  return {
    exact: num("exact"),
    over16: num("over16"),
    sizeMismatch: r.stdout.includes("SIZE_MISMATCH"),
    line,
  };
}

const GRID_PY = `
import json, sys
from PIL import Image, ImageDraw, ImageFont
spec = json.loads(sys.argv[1])
rows, out, max_w = spec["rows"], spec["out"], spec["maxWidth"]
def font(size):
    for path in ("/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/SFNS.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)
pad, head_h, label_h = 16, 44, 34
col_w = (max_w - 3 * pad) // 2
f_head, f_label = font(22), font(18)
cells = []
for r in rows:
    pair = []
    for key in ("current", "proposed"):
        im = Image.open(r[key]).convert("RGB")
        if im.width != col_w:
            im = im.resize((col_w, round(im.height * col_w / im.width)), Image.LANCZOS)
        pair.append(im)
    cells.append((r["label"], pair, max(im.height for im in pair)))
height = head_h + sum(label_h + h + pad for _, _, h in cells) + pad
grid = Image.new("RGB", (max_w, height), (255, 255, 255))
draw = ImageDraw.Draw(grid)
ink = (20, 20, 24)
for i, text in enumerate(("Current", "Proposed")):
    draw.text((pad + i * (col_w + pad), pad), text, font=f_head, fill=ink)
y = head_h
for label, pair, h in cells:
    draw.text((pad, y + 8), label, font=f_label, fill=ink)
    y += label_h
    for i, im in enumerate(pair):
        x = pad + i * (col_w + pad)
        grid.paste(im, (x, y))
        draw.rectangle((x - 1, y - 1, x + im.width, y + im.height), outline=(190, 190, 196))
    y += h + pad
grid.save(out)
print(f"{grid.width}x{grid.height}")
`;

// Labelled 2-column PNG grid (Current | Proposed), one row per
// { label, current, proposed } (label e.g. "<state> · <theme>"), images
// scaled to fit maxWidth. Returns the output path; throws on failure.
export function composeGrid({ rows, out, maxWidth = 1600 }) {
  const r = spawnSync(
    "python3",
    ["-I", "-c", GRID_PY, JSON.stringify({ rows, out, maxWidth })],
    {
      encoding: "utf8",
    },
  );
  if (r.status !== 0) throw new Error(`composeGrid failed: ${r.stderr.trim()}`);
  return out;
}
