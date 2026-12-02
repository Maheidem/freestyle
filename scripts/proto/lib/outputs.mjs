import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const EXT = {
  "font/woff2": "woff2",
  "font/woff": "woff",
  "image/png": "png",
  "image/svg+xml": "svg",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

// Files: assets by content hash, a scoped CSS + fragment that point at them,
// and a standalone page with everything inline. The inline CSS and fragment
// (data urls) are returned too, for self-contained pages.
export function writeOutputs(result, { outDir, name, backdrop }) {
  mkdirSync(join(outDir, "assets"), { recursive: true });
  let css = result.css;
  let frag = result.frag;
  let cssInline = result.css;
  let fragInline = result.frag;
  for (const a of result.assets) {
    if (!a.b64) continue;
    const buf = Buffer.from(a.b64, "base64");
    const ext =
      EXT[a.type.split(";")[0]] ||
      a.url.split(".").pop().split(/[?#]/)[0] ||
      "bin";
    const file = `${createHash("sha256").update(buf).digest("hex").slice(0, 16)}.${ext}`;
    writeFileSync(join(outDir, "assets", file), buf);
    const dataUrl = `data:${a.type.split(";")[0] || "application/octet-stream"};base64,${a.b64}`;
    css = css.replaceAll(a.token, `assets/${file}`);
    frag = frag.replaceAll(a.token, `assets/${file}`);
    cssInline = cssInline.replaceAll(a.token, dataUrl);
    fragInline = fragInline.replaceAll(a.token, dataUrl);
  }
  writeFileSync(join(outDir, `${name}.css`), css);
  writeFileSync(join(outDir, `${name}.frag.html`), frag);
  const standalone = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${name}</title>
<style>html,body{margin:0;padding:0;background:${backdrop}}</style>
<style>${cssInline}</style></head>
<body>${fragInline}</body></html>
`;
  const standalonePath = join(outDir, `${name}.html`);
  writeFileSync(standalonePath, standalone);
  return { standalonePath, css, frag, cssInline, fragInline };
}
