/**
 * The pad's styles. injectStyles() adds them to the document once (a <style id="ink-pad-styles">); a host may use
 * `css` itself instead (an Obsidian plugin's styles.css, say).
 *
 * Theming: every color is a custom property with a default under :where(.ink), so any host rule wins. Set them on
 * .ink itself (`.my-host .ink { … }`): the defaults are declared there, so values on an ancestor don't reach it.
 *   --ink-bg (behind the pages in full screen), --ink-surface (a sheet), --ink-fg, --ink-emph, --ink-muted, --ink-faint,
 *   --ink-line, --ink-line-strong, --ink-accent, --ink-accent-bg, --ink-shadow, --ink-radius, --ink-font, --ink-mono,
 *   --ink-c0 … --ink-c4 (the palette: ink, blue, red, green, yellow; c0 should be the text color)
 */
export const css = `
:where(.ink) {
  --ink-bg: #fbfbfa; --ink-surface: #ffffff; --ink-fg: #2f3437; --ink-emph: #111111; --ink-muted: #787774;
  --ink-faint: #a5a39e; --ink-line: #eaeaea; --ink-line-strong: #dcdad5; --ink-accent: #1f6c9f; --ink-accent-bg: #e1f3fe;
  --ink-shadow: 0 1px 2px rgba(0,0,0,.04), 0 8px 24px rgba(0,0,0,.08); --ink-radius: 8px;
  --ink-font: system-ui, sans-serif; --ink-mono: ui-monospace, monospace;
  --ink-c0: #1b1d1f; --ink-c1: #1f6c9f; --ink-c2: #b8433f; --ink-c3: #3b7a40; --ink-c4: #b07a00;
}
@media (prefers-color-scheme: dark) {
  :where(.ink) {
    --ink-bg-filter: invert(0.9) hue-rotate(180deg);
    --ink-bg: #0c0c0b; --ink-surface: #141413; --ink-fg: #d9d8d4; --ink-emph: #f3f2ee; --ink-muted: #8e8c87;
    --ink-faint: #5f5e5a; --ink-line: #262624; --ink-line-strong: #34332f; --ink-accent: #7cc0ef; --ink-accent-bg: #10283a;
    --ink-c0: #ecebe7; --ink-c1: #7cc0ef; --ink-c2: #f08a85; --ink-c3: #8fcf94; --ink-c4: #f0c04a;
  }
}
.ink [hidden] { display: none !important; }
.ink { display: grid; gap: 8px; width: 100%; min-width: 0; outline: none; color: var(--ink-fg); font-family: var(--ink-font); }
.ink:not(.is-full) .ink-fullonly, .ink.is-full .ink-inlineonly { display: none !important; }

.ink-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 0 14px;
  border: 1px solid transparent; border-radius: var(--ink-radius); background: none; color: var(--ink-fg);
  font: 500 0.9375rem var(--ink-font); cursor: pointer; -webkit-tap-highlight-color: transparent;
  transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), background-color 150ms, border-color 150ms;
}
.ink-btn:active:not(:disabled) { transform: scale(0.97); }
.ink-btn:disabled { opacity: 0.35; cursor: default; }
.ink-btn:focus-visible { outline: 2px solid var(--ink-accent); outline-offset: 2px; }
.ink-icon { min-width: 40px; padding: 0; color: var(--ink-muted); border-color: var(--ink-line); }
.ink-primary { background: var(--ink-emph); color: var(--ink-surface); }
.ink-quiet { color: var(--ink-muted); padding: 0 10px; }
.ink-ico { width: 17px; height: 17px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.ink-btn.ink-tool[aria-pressed='true'], .ink-btn.ink-tool.is-on { background: var(--ink-accent-bg); color: var(--ink-accent); border-color: transparent; }
.ink-tool.is-on .ink-slash { display: none; }
@media (hover: hover) and (pointer: fine) { .ink-icon:hover:not(:disabled) { border-color: var(--ink-fg); color: var(--ink-fg); } }

.ink-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.ink-group { display: flex; align-items: center; gap: 4px; }
.ink-end { margin-left: auto; }
.ink-size-dot { display: block; width: var(--ink-dot, 7px); height: var(--ink-dot, 7px); border-radius: 50%; background: currentColor; }
.ink-swatches, .ink-selcolors { display: flex; align-items: center; }
.ink-swatch { position: relative; width: 30px; height: 40px; padding: 0; border: 0; background: none; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.ink-swatch::before { content: ''; position: absolute; left: 50%; top: 50%; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: var(--ink-swatch); transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1); }
.ink-swatch[aria-pressed='true']::before { box-shadow: 0 0 0 2px var(--ink-surface), 0 0 0 4px var(--ink-swatch); }
.ink-swatch:active::before { transform: scale(0.9); }
.ink-swatch:focus-visible { outline: 2px solid var(--ink-accent); outline-offset: -2px; border-radius: 6px; }
.ink-btn.ink-zoom { min-width: 58px; padding: 0 6px; font: 500 12px var(--ink-mono); color: var(--ink-fg); font-variant-numeric: tabular-nums; }

/* a popover: a small panel under its button (the size slider, the paper menu) */
.ink-anchor { position: relative; display: inline-flex; }
.ink-popover {
  position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; display: flex; align-items: center; gap: 10px; padding: 6px 12px 6px 6px;
  border: 1px solid var(--ink-line-strong); border-radius: var(--ink-radius); background: var(--ink-surface); box-shadow: var(--ink-shadow);
  white-space: nowrap; outline: none; transform-origin: top left; animation: ink-popover-in 140ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ink-popover.is-end { left: auto; right: 0; transform-origin: top right; }
.ink-menu { flex-direction: column; align-items: stretch; gap: 2px; padding: 4px; }
.ink-btn.ink-popitem { justify-content: flex-start; gap: 10px; padding: 0 14px 0 10px; color: var(--ink-fg); }
.ink-btn.ink-popitem[aria-checked='true'] { background: var(--ink-accent-bg); color: var(--ink-accent); }
.ink-btn.ink-popitem:active:not(:disabled) { transform: none; }
@media (hover: hover) and (pointer: fine) { .ink-btn.ink-popitem:hover:not([aria-checked='true']) { background: var(--ink-bg); } }
.ink-size-preview { display: grid; place-items: center; width: 44px; height: 44px; flex: none; }
.ink-range { width: 160px; height: 40px; margin: 0; accent-color: var(--ink-accent); cursor: pointer; }
.ink-range:focus-visible { outline: 2px solid var(--ink-accent); outline-offset: 2px; border-radius: 4px; }
.ink-size-value { min-width: 3ch; text-align: right; font: 500 12px var(--ink-mono); color: var(--ink-muted); font-variant-numeric: tabular-nums; }
@keyframes ink-popover-in { from { opacity: 0; transform: translateY(-4px) scale(0.97); } }
/* the pen button's menu: the double click's choices, the chosen cycle's colors or tools folded out under it */
.ink-menu-head { padding: 6px 10px 4px; font: 500 12px var(--ink-font); color: var(--ink-muted); }
.ink-menu-rule { height: 1px; margin: 4px 6px; background: var(--ink-line); }
.ink-popitem > .ink-ico:last-child:not(:first-child) { margin-left: auto; transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1); }
.ink-popitem[aria-expanded='false'] > .ink-ico:last-child { transform: rotate(-90deg); }
.ink-fold { display: flex; flex-direction: column; gap: 2px; margin: 0 0 4px 16px; padding-left: 6px; border-left: 1px solid var(--ink-line); }
.ink-btn.ink-check { min-height: 36px; }
.ink-btn.ink-check:disabled { opacity: 0.7; cursor: default; }
.ink-dot { display: block; width: 12px; height: 12px; margin: 0 2.5px; flex: none; border-radius: 50%; background: var(--ink-swatch); }
/* what a double click chose, for a moment, above the pen */
.ink-flash {
  position: absolute; z-index: 5; left: 0; top: 0; display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px 6px 10px;
  border: 1px solid var(--ink-line-strong); border-radius: 999px; background: var(--ink-surface); box-shadow: var(--ink-shadow);
  color: var(--ink-fg); font: 500 13px var(--ink-font); white-space: nowrap; pointer-events: none;
}
.ink-flash.is-on { animation: ink-flash 1100ms cubic-bezier(0.23, 1, 0.32, 1) both; }
@keyframes ink-flash { 0% { opacity: 0; scale: 0.96; } 12% { opacity: 1; scale: 1; } 78% { opacity: 1; } 100% { opacity: 0; } }

.ink-scroll { position: relative; display: grid; gap: 8px; min-width: 0; }
.ink-sheets { display: grid; gap: 12px; min-width: 0; }
/* a sheet: squared, lined or plain; the ruling is CSS (never in exported images), 40 page units apart */
.ink-page {
  --ink-rule: color-mix(in srgb, var(--ink-line-strong) 55%, transparent);
  position: relative; box-sizing: border-box; width: 100%; min-height: 120px; border: 1px solid var(--ink-line-strong); border-radius: var(--ink-radius);
  background-color: var(--ink-surface);
  background-image: linear-gradient(var(--ink-rule) 1px, transparent 1px), linear-gradient(90deg, var(--ink-rule) 1px, transparent 1px);
  background-size: calc(var(--ink-unit, 1px) * 40) calc(var(--ink-unit, 1px) * 40); background-position: calc(var(--ink-ox, 0px) - 1px) -1px;
  overflow: hidden; cursor: crosshair;
  /* a finger scrolls; the stylus never does (pad.js cancels its touches) */
  touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
}
.ink[data-sheet='lines'] .ink-page { background-image: linear-gradient(var(--ink-rule) 1px, transparent 1px); }
.ink[data-sheet='dots'] .ink-page {
  background-image: radial-gradient(circle, var(--ink-line-strong) calc(var(--ink-unit, 1px) * 1.6), transparent calc(var(--ink-unit, 1px) * 1.6 + 0.5px));
  background-position: calc(var(--ink-ox, 0px) + var(--ink-unit, 1px) * -20) calc(var(--ink-unit, 1px) * -20);
}
.ink[data-sheet='plain'] .ink-page { background-image: none; }
.ink.finger-draws .ink-page, .ink.pen-near .ink-page { touch-action: none; }
.ink[data-tool='eraser'] .ink-page { cursor: cell; }
.ink[data-tool='lasso'] .ink-page { cursor: default; }
.ink-ink, .ink-live { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
/* a page's picture (pad.js setBackground): the same image on every device, at its units, under the ink; a dark theme
   shows it through --ink-bg-filter (the image itself stays as rendered, dark on white, for exports) */
.ink-bg { position: absolute; left: 0; top: 0; display: block; max-width: none; pointer-events: none; user-select: none; -webkit-user-select: none; filter: var(--ink-bg-filter, none); }
.ink-bg[hidden] { display: none; }
.ink-tag { position: absolute; right: 10px; bottom: 6px; font: 11px var(--ink-mono); color: var(--ink-faint); pointer-events: none; }
.ink-btn.ink-remove { position: absolute; top: 6px; right: 6px; min-width: 36px; min-height: 36px; background: var(--ink-surface); }
/* 'Add a page', and in full screen 'Wider on the left / right' at its sides */
.ink-addrow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ink-add { justify-self: start; }
.ink.is-full .ink-addrow { position: sticky; left: 16px; justify-content: space-between; }
.ink-widen.is-left { order: -1; }
.ink-widen.is-right { order: 1; }

/* the lasso's selection: drag inside to move, the corner handle resizes, the bar acts on it */
.ink-sel { position: absolute; z-index: 2; border: 1.5px dashed var(--ink-accent); border-radius: 6px; background: color-mix(in srgb, var(--ink-accent) 6%, transparent); cursor: move; touch-action: none; }
.ink-selbar {
  position: absolute; left: 50%; bottom: calc(100% + 8px); transform: translateX(-50%); display: flex; align-items: center; gap: 2px;
  padding: 2px 4px; border: 1px solid var(--ink-line-strong); border-radius: 999px; background: var(--ink-surface); box-shadow: var(--ink-shadow);
  white-space: nowrap; cursor: default; animation: ink-pop 160ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ink-sel.bar-below .ink-selbar { bottom: auto; top: calc(100% + 8px); }
.ink-selbar .ink-btn.ink-tool { border-color: transparent; min-width: 36px; min-height: 36px; }
.ink-selbar .ink-swatch { width: 26px; height: 36px; }
.ink-sel-handle { position: absolute; right: -11px; bottom: -11px; width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--ink-accent); background: var(--ink-surface); cursor: nwse-resize; touch-action: none; }
.ink-sel-handle::after { content: ''; position: absolute; inset: -11px; }
@keyframes ink-pop { from { opacity: 0; transform: translateX(-50%) translateY(4px); } }

/* full screen: the header above, the pages scroll and zoom under it */
.ink.is-full {
  position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column; gap: 0; background: var(--ink-bg);
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
}
.ink.is-full .ink-head { display: flex; align-items: flex-start; gap: 12px; padding: 12px 16px 8px; border-bottom: 1px solid var(--ink-line); }
.ink-prompt { flex: 1; min-width: 0; max-height: 26vh; overflow-y: auto; font-size: 1rem; line-height: 1.5; color: var(--ink-emph); }
.ink-prompt-empty { flex: 1; }
.ink.is-full .ink-bar { padding: 6px 16px; border-bottom: 1px solid var(--ink-line); }
/* every touch is the pad's own here (pan, pinch, draw); the gutter is kept so a scrollbar appearing doesn't change
   the width the page fits */
.ink.is-full .ink-scroll { flex: 1; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable; padding: 16px 16px calc(24px + env(safe-area-inset-bottom, 0px)); align-content: start; touch-action: none; }
.ink.is-full .ink-page { touch-action: none; }
/* chrome 'compact': one row, tighter, the header a slim line at its start that opens into a panel below */
.ink.is-full.ink-compact { container: ink-full / inline-size; }
.ink.is-full.ink-compact .ink-bar { position: relative; gap: 4px 8px; padding: 4px 8px; }
.ink-brief {
  display: flex; align-items: center; gap: 4px; flex: 1 1 160px; min-width: 0; min-height: 40px; padding: 0 4px 0 8px;
  border-radius: var(--ink-radius); color: var(--ink-emph); cursor: pointer; outline: none; -webkit-tap-highlight-color: transparent;
}
.ink-brief:focus-visible { outline: 2px solid var(--ink-accent); outline-offset: 2px; }
.ink-brief > .ink-ico { color: var(--ink-muted); transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1); }
.ink-brief.is-open > .ink-ico { transform: rotate(180deg); }
.ink-brief-text { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 0.9375rem; line-height: 1.4; }
.ink-brief:not(.is-open) .ink-brief-text > * { display: inline; margin: 0; }
.ink-brief:not(.is-open) .ink-brief-text > * + * { margin-left: 0.5em; }
.ink-brief.is-open .ink-brief-text {
  position: absolute; z-index: 21; top: calc(100% + 4px); left: 8px; right: 8px; max-height: 50vh; overflow-y: auto; padding: 12px 16px;
  white-space: normal; font-size: 1rem; line-height: 1.5; cursor: auto;
  border: 1px solid var(--ink-line-strong); border-radius: var(--ink-radius); background: var(--ink-surface); box-shadow: var(--ink-shadow);
  animation: ink-popover-in 140ms cubic-bezier(0.23, 1, 0.32, 1);
}
/* narrower, the zoom buttons go first (pinch, Ctrl + wheel and the keys still zoom; the percentage still resets),
   then the header takes a slim line of its own above the tools */
@container ink-full (max-width: 1019px) { .ink-compact:has(.ink-brief) .ink-zoomgroup > .ink-icon { display: none; } }
@container ink-full (max-width: 859px) { .ink-compact .ink-zoomgroup > .ink-icon { display: none; } }
@container ink-full (max-width: 929px) { .ink-compact .ink-brief { flex-basis: 100%; min-height: 32px; } }
.ink.is-full .ink-sheets { margin: 0 auto; }
.ink.is-full .ink-add { justify-self: center; }

@media (prefers-reduced-motion: reduce) { .ink-btn, .ink-swatch::before, .ink-brief > .ink-ico, .ink-popitem > .ink-ico { transition: none; } .ink-selbar, .ink-popover, .ink-brief-text, .ink-flash.is-on { animation: none; } }
`;

export function injectStyles(doc = document) {
  if (doc.getElementById('ink-pad-styles')) return;
  const style = doc.createElement('style');
  style.id = 'ink-pad-styles';
  style.textContent = css;
  doc.head.append(style);
}
