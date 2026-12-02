// In-page serializer: runs inside the app page (page.evaluate). Returns
// { css, frag, assets, notes }; asset urls are tokens until writeOutputs.
export const SERIALIZE = async ({ W, H, backdrop }) => {
  const assets = []; // { token, url }
  const tokenFor = (raw, base) => {
    if (raw.startsWith("data:")) return raw;
    let url;
    try {
      url = new URL(raw, base).href;
    } catch {
      return raw;
    }
    let a = assets.find((x) => x.url === url);
    if (!a) {
      a = { token: `__ASSET_${assets.length}__`, url };
      assets.push(a);
    }
    return a.token;
  };
  const urls = (text, base) =>
    text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, _q, u) =>
      u.startsWith("#") ? m : `url("${tokenFor(u, base)}")`,
    );
  const vh = (text) =>
    text.replace(
      /(-?\d*\.?\d+)(?:d|s|l)?vh\b/g,
      (_m, n) => `calc(${n} * var(--os-vh, 1vh))`,
    );
  const TYPE = String.raw`(^|[\s,(>+~])`;
  const AFTER = String.raw`(?=$|[\s.:#[,>+~)])`;
  const scopeSel = (sel) =>
    sel
      .replace(/:root\b/g, ".os-root")
      .replace(new RegExp(`${TYPE}html${AFTER}`, "g"), "$1.os-root")
      .replace(new RegExp(`${TYPE}body${AFTER}`, "g"), "$1.os-body");
  const loadedFamilies = new Set(
    [...document.fonts]
      .filter((f) => f.status === "loaded")
      .map((f) => f.family.replace(/^["']|["']$/g, "")),
  );
  const notes = [];
  const ser = (rules, base) => {
    let out = "";
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const inner =
          vh(urls(r.style.cssText, base)) +
          (r.cssRules?.length ? ser(r.cssRules, base) : "");
        out += `${scopeSel(r.selectorText)}{${inner}}\n`;
      } else if (r instanceof CSSImportRule) {
        if (r.styleSheet)
          out += ser(r.styleSheet.cssRules, r.styleSheet.href || base);
      } else if (r instanceof CSSFontFaceRule) {
        const fam = r.style
          .getPropertyValue("font-family")
          .replace(/^["']|["']$/g, "");
        if (loadedFamilies.has(fam)) out += `${urls(r.cssText, base)}\n`;
      } else if (r.cssRules && "conditionText" in r) {
        // @media, @supports, @container
        const head = r.cssText.slice(0, r.cssText.indexOf("{"));
        out += `${head}{\n${ser(r.cssRules, base)}}\n`;
      } else if (
        typeof CSSLayerBlockRule !== "undefined" &&
        r instanceof CSSLayerBlockRule
      ) {
        out += `@layer ${r.name}{\n${ser(r.cssRules, base)}}\n`;
      } else {
        // @keyframes, @property, @layer statements, @font-feature-values...
        out += `${r.cssText}\n`;
      }
    }
    return out;
  };
  let css = "";
  for (const sheet of [
    ...document.styleSheets,
    ...document.adoptedStyleSheets,
  ]) {
    if (sheet.ownerNode?.dataset?.snapHelper) continue;
    try {
      css += ser(sheet.cssRules, sheet.href || location.href);
    } catch (e) {
      notes.push(`stylesheet not readable: ${sheet.href} (${e})`);
    }
  }
  // Freeze motion: the shot shows the end state at once.
  css +=
    ".os-root *,.os-root *::before,.os-root *::after{animation-delay:0s!important;animation-duration:0s!important;transition:none!important}\n";

  // DOM: clone the body and copy live state the markup does not hold.
  const live = [...document.body.querySelectorAll("*")];
  const clone = document.body.cloneNode(true);
  const copy = [...clone.querySelectorAll("*")];
  for (let i = 0; i < live.length; i++) {
    const a = live[i];
    const b = copy[i];
    if (a.tagName === "TEXTAREA") b.textContent = a.value;
    if (a.tagName === "INPUT") {
      b.setAttribute("value", a.value);
      if (a.checked) b.setAttribute("checked", "");
      else b.removeAttribute("checked");
    }
    if (a.tagName === "SELECT") {
      for (const [k, o] of [...b.options].entries()) {
        if (k === a.selectedIndex) o.setAttribute("selected", "");
        else o.removeAttribute("selected");
      }
    }
    if (a.tagName === "CANVAS") {
      try {
        const img = document.createElement("img");
        img.src = a.toDataURL();
        img.setAttribute("style", a.getAttribute("style") || "");
        img.className = a.className;
        b.replaceWith(img);
      } catch {}
    }
    if (a.tagName === "IMG" && a.currentSrc)
      b.setAttribute("src", tokenFor(a.currentSrc, location.href));
    if (b.hasAttribute?.("srcset")) b.removeAttribute("srcset");
    if (b.hasAttribute?.("style"))
      b.setAttribute("style", vh(urls(b.getAttribute("style"), location.href)));
    if (a.scrollTop || a.scrollLeft) {
      notes.push(
        `scrolled element lost its scroll: ${a.tagName}.${String(a.className).slice(0, 60)} top=${a.scrollTop}`,
      );
    }
    if (a.shadowRoot) notes.push(`shadow root not copied: ${a.tagName}`);
  }
  for (const n of clone.querySelectorAll(
    "script,noscript,style,link,meta,iframe,template",
  )) {
    n.remove();
  }
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const de = document.documentElement;
  const htmlAttrs = [...de.attributes]
    .filter((x) => !["class", "style"].includes(x.name))
    .map((x) => ` ${x.name}="${esc(x.value)}"`)
    .join("");
  const bodyAttrs = [...document.body.attributes]
    .filter((x) => !["class", "style"].includes(x.name))
    .map((x) => ` ${x.name}="${esc(x.value)}"`)
    .join("");
  const rootStyle =
    vh(de.getAttribute("style") || "") +
    `;position:relative;overflow:hidden;width:${W}px;height:${H}px;transform:translateZ(0);--os-vh:${H / 100}px;background:${backdrop}`;
  const frag =
    `<div class="os-root ${esc(de.className)}"${htmlAttrs} style="${esc(rootStyle)}">` +
    `<div class="os-body ${esc(document.body.className)}"${bodyAttrs} style="${esc(vh(document.body.getAttribute("style") || ""))}">` +
    clone.innerHTML +
    "</div></div>";
  const rootFont = getComputedStyle(de).fontSize;
  if (rootFont !== "16px")
    notes.push(
      `html font-size is ${rootFont}, not 16px: rem sizes differ in a host page`,
    );
  if (document.activeElement && document.activeElement !== document.body) {
    notes.push(
      `focus was on ${document.activeElement.tagName}: :focus styles are not in the copy`,
    );
  }
  // Asset bytes, read in the page (app:// urls only resolve here).
  for (const a of assets) {
    try {
      const res = await fetch(a.url);
      const buf = new Uint8Array(await res.arrayBuffer());
      let bin = "";
      for (let k = 0; k < buf.length; k += 0x8000)
        bin += String.fromCharCode(...buf.subarray(k, k + 0x8000));
      a.b64 = btoa(bin);
      a.type = res.headers.get("content-type") || "";
    } catch (e) {
      notes.push(`asset not read: ${a.url} (${e})`);
    }
  }
  return { css, frag, assets, notes };
};
