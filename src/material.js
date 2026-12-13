/**
 * A page's picture, rendered once: HTML (the problem being worked on: text, math, figures, code) drawn into one image
 * that the document keeps (model.js `bg`), so every device shows the same pixels and ink drawn on one lines up on all
 * of them. Browser only (DOM, canvas).
 *
 *   renderMaterial(content, { width, units, scale, className, type, quality }) → Promise<{ src, w, h }>
 *     content    an HTML string or a Node, laid out `width` CSS px wide (default 640) in an off-screen box with
 *                `className` (a host's print theme, say: dark text on white, whatever the page's theme)
 *     units      the picture's width on the page, in units (default model.js WIDTH, the whole page)
 *     scale      device pixels per CSS px of the image (default 2: sharp on a tablet)
 *     settle     ms to wait between decoding the SVG and drawing it (default 250): its embedded fonts load meanwhile
 *     → src: a data: URL (`type`, default image/webp, PNG where the browser can't encode it), w × h in units
 *
 * How: the fonts in use are loaded first (so the layout measured is the one drawn), every element's computed style is
 * written inline, canvases and images become data URLs, the @font-face rules
 * of the families in use are embedded (fetched once per file and kept), and the copy is drawn through an SVG
 * foreignObject onto a canvas. Fonts an image can't load would otherwise fall back (math in the wrong glyphs).
 */
import { WIDTH } from './model.js';

const fontData = new Map(); // font file URL → Promise<data URL | null>
const sheetText = new Map(); // style sheet URL → Promise<CSSStyleSheet | null> (sheets the page may not read)

const dataUrl = (blob) => new Promise((resolve) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => resolve(null);
  r.readAsDataURL(blob);
});

function fetchData(url) {
  if (!fontData.has(url)) fontData.set(url, fetch(url).then((res) => (res.ok ? res.blob() : null)).then((b) => (b ? dataUrl(b) : null)).catch(() => null));
  return fontData.get(url);
}

/** The rules of a style sheet, fetched and parsed when the page may not read them (another origin). */
async function rulesOf(sheet) {
  try {
    return [...sheet.cssRules];
  } catch {
    if (!sheet.href) return [];
    if (!sheetText.has(sheet.href)) {
      sheetText.set(sheet.href, fetch(sheet.href).then((res) => (res.ok ? res.text() : '')).then((text) => {
        const parsed = new CSSStyleSheet();
        parsed.replaceSync(text.replace(/@import[^;]+;/g, ''));
        return parsed;
      }).catch(() => null));
    }
    const parsed = await sheetText.get(sheet.href);
    return parsed ? [...parsed.cssRules] : [];
  }
}

const familiesOf = (list) => list.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
/** A face's unicode-range covers Latin letters (or there is none): the faces worth embedding. */
function basicRange(range) {
  if (!range) return true;
  return range.split(',').some((part) => {
    const m = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part.trim());
    if (!m) return false;
    const lo = parseInt(m[1].replace(/\?/g, '0'), 16);
    const hi = m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, 'f'), 16);
    return lo <= 0x61 && hi >= 0x61;
  });
}

/** @font-face rules (as CSS text, files embedded) for the families in use. */
async function embeddedFonts(families) {
  const out = [];
  const seen = new Set();
  const visit = async (rules, base) => {
    for (const rule of rules) {
      if (rule instanceof CSSImportRule && rule.styleSheet) await visit(await rulesOf(rule.styleSheet), rule.styleSheet.href ?? base);
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const family = familiesOf(rule.style.getPropertyValue('font-family'))[0];
      if (!family || !families.has(family) || !basicRange(rule.style.getPropertyValue('unicode-range'))) continue;
      const src = rule.style.getPropertyValue('src');
      const urls = [...src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)\s*(?:format\(\s*["']?([\w-]+)["']?\s*\))?/g)];
      const pick = urls.find((m) => (m[2] ?? m[1]).includes('woff2')) ?? urls[0];
      if (!pick) continue;
      const url = new URL(pick[1], base).href;
      if (seen.has(url)) continue;
      seen.add(url);
      const data = await fetchData(url);
      if (!data) continue;
      const keep = ['font-weight', 'font-style', 'font-stretch', 'unicode-range'].map((p) => [p, rule.style.getPropertyValue(p)]).filter(([, v]) => v);
      out.push(`@font-face{font-family:"${family}";src:url(${data});${keep.map(([p, v]) => `${p}:${v}`).join(';')}}`);
    }
  };
  for (const sheet of document.styleSheets) await visit(await rulesOf(sheet), sheet.href ?? document.baseURI);
  return out.join('\n');
}

export async function renderMaterial(content, { width = 640, units = WIDTH, scale = 2, className = '', type = 'image/webp', quality = 0.92, settle = 250 } = {}) {
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  if (className) box.className = className;
  box.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;contain:layout paint;pointer-events:none;`;
  if (typeof content === 'string') box.innerHTML = content;
  else box.append(content);
  document.body.append(box);
  try {
    // the fonts the copy uses, loaded before it is measured (a face no page element used yet loads only when asked)
    const faces = new Set();
    for (const node of [box, ...box.querySelectorAll('*')]) {
      const cs = getComputedStyle(node);
      const family = familiesOf(cs.fontFamily)[0];
      if (family) faces.add(`${cs.fontStyle} ${cs.fontWeight} 16px "${family}"`);
    }
    await Promise.all([...faces].map((f) => document.fonts?.load(f).catch(() => {})));
    await document.fonts?.ready;
    await Promise.all([...box.querySelectorAll('img')].map((img) => img.decode?.().catch(() => {})));
    const pxW = width;
    const pxH = Math.max(1, Math.ceil(box.getBoundingClientRect().height));
    const copy = box.cloneNode(true);
    const from = [box, ...box.querySelectorAll('*')];
    const to = [copy, ...copy.querySelectorAll('*')];
    const families = new Set();
    from.forEach((src, i) => {
      const cs = getComputedStyle(src);
      let text = '';
      for (const p of cs) text += `${p}:${cs.getPropertyValue(p)};`;
      for (const f of familiesOf(cs.fontFamily)) families.add(f);
      to[i].setAttribute('style', text);
      to[i].removeAttribute('class');
      try {
        if (src instanceof HTMLCanvasElement) {
          const img = document.createElement('img');
          img.setAttribute('style', text);
          img.src = src.toDataURL();
          to[i].replaceWith(img);
        } else if (src instanceof HTMLImageElement && src.complete && src.naturalWidth && !src.src.startsWith('data:')) {
          const c = document.createElement('canvas');
          c.width = src.naturalWidth;
          c.height = src.naturalHeight;
          c.getContext('2d').drawImage(src, 0, 0);
          to[i].src = c.toDataURL();
        }
      } catch {}
    });
    copy.style.position = 'static';
    copy.style.left = '0';
    copy.style.margin = '0';
    const fonts = await embeddedFonts(families);
    const xml = new XMLSerializer().serializeToString(copy);
    const svgText = `<svg xmlns="http://www.w3.org/2000/svg" width="${pxW}" height="${pxH}"><style>${fonts}</style><foreignObject x="0" y="0" width="${pxW}" height="${pxH}">${xml}</foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
    await img.decode();
    // the image's own fonts (the embedded faces) load after it decodes, and text drawn before they do is blank: give
    // them a moment (a family the page had not used yet, such as a code listing's, is the one that comes late)
    await new Promise((r) => setTimeout(r, settle));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(pxW * scale);
    canvas.height = Math.round(pxH * scale);
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const src = canvas.toDataURL(type, quality);
    return { src, w: units, h: Math.ceil((pxH * units) / pxW) };
  } finally {
    box.remove();
  }
}
