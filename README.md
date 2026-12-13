# ink

Handwriting on pages for the web. Write with a stylus (S Pen, Apple Pencil), a finger or a mouse; keep it as a small
text file; show it live on another device. Plain ES modules with no dependencies and no build step, so a static site
can serve them as they are and a bundled app (an Obsidian plugin, say) can import them.

| Module | What |
| --- | --- |
| `src/model.js` | The model and the file format: parse / stringify, hit-testing, lasso, transforms, drawing on a canvas, PNG tiling plans, SVG |
| `src/ops.js` | Changes as operations (`diff`, `apply`): what devices send each other |
| `src/pad.js` | The pad: pages, a toolbar and a full screen with every tool |
| `src/material.js` | `renderMaterial`: HTML (a problem, its figure, its code) rendered once into a page's picture |
| `src/shapes.js` | Shape recognition: what a stroke held still at its end becomes; every threshold in `DEFAULTS` |
| `src/calibration.js` | Calibration sheets: strokes drawn to order, as an ink document, and what the recognizer makes of them |
| `src/styles.js` | The pad's CSS (`injectStyles()`), themed through custom properties |
| `src/sync.js` | Live sync of a pad with a server document, with an offline cache |

Each module has TypeScript declarations next to it (`src/*.d.ts`).

```js
import { createPad } from './ink/src/pad.js';
import { injectStyles } from './ink/src/styles.js';
import { parse, stringify } from './ink/src/model.js';

injectStyles();
const pad = createPad({ pages: parse(saved), label: 'Scratch paper', header: '<b>Prove</b> that …' });
document.body.append(pad.node);
pad.onChange(() => save(stringify(pad.pages)));
```

## The pad

- **Pen first.** A stylus always draws, with its pressure. Its side button (or its eraser end, or the right mouse
  button) erases while held, and a double click of it cycles colors or tools (see "The side button" below). A finger draws until a stylus has been seen on the device; after that it scrolls (the
  hand button switches it, and says which: "Finger draws" or "Finger scrolls", the hand struck through). While the
  stylus is near, touches count as the palm and are ignored, and a pan or pinch the palm had started stops.
- **In place**, the toolbar is short: pen, eraser, undo, redo and full screen.
- **Full screen** shows a header (the problem being worked on, say) above the pages, plus every tool:
  - pen (5 colors, any size from 0.8 to 8 units on a slider), highlighter (drawn under the ink, 6 to 40 units),
    eraser (whole strokes);
  - lasso: circle strokes, then drag them, resize them from the corner handle, or delete, duplicate or recolor them;
  - the page fills the screen's width at 100 %; zoom from 50 to 400 % of that (pinch, Ctrl + wheel, buttons); a
    finger pans with momentum;
  - **Wider on the left / right** (under the pages, beside Add a page) adds 480 units of paper on that side of every
    page (undoable, synced: the page's `x` / `w`); the view keeps its place and pans across, and the problem's
    picture and the ink stay where they were;
  - tap two fingers to undo, three to redo;
  - squared, lined, dotted or plain paper from a menu (the device's choice, or the document's with `sheet`); keys
    P / H / E / L choose a tool.
  - **⋯**: what a double click of the side button does (below).

  The size, paper and ⋯ buttons open a small popover next to them, with a preview dot as wide as the line; a tap
  outside, Escape or a choice closes it.

  `chrome: 'compact'` gives the paper the most room: a single row at the top instead of a header row above the
  toolbar. The header becomes one line at the toolbar's start, cut short with an ellipsis; a tap (or Enter) on it
  opens the whole header in a panel below, and a tap outside or Escape closes it. Done sits at the end of the row.
  On narrower screens the zoom − / + buttons go first (pinch, Ctrl + wheel and the keys still zoom), then the
  header line moves above the tools. The default, `'full'`, keeps the header row; in place both look the same.
- **Everywhere:**
  - a stroke that ends with the pen held still (about half a second) becomes the shape it was drawn as (below);
  - a page grows as the writing nears its bottom;
  - undo and redo cover everything done on this device.
- **Shapes:** hold the pen still at the end of a stroke and it snaps to a straight line, an arrow, a circle, an
  ellipse, a four-sided figure or a triangle, with a tick of the vibrator and a short glow (not fading with reduced
  motion). Until the pen lifts the shape follows it: a line's or arrow's end stays under the pen, a closed shape
  turns and grows or shrinks about its center (keeping square to the page within a few degrees). A stroke that is
  none of these (a scribble, a spiral, an arc, a heart, an 8) stays as drawn. A figure drawn on past where it
  closed (crossing its start, or running alongside it) is cut where its ends meet, so the tails are no sides. Its
  corners are where the outline turns sharply over a stretch (a rounded corner is one, a bowed side none), and
  become the cleanest figure that fits them: a square, rectangle, rhombus, isosceles trapezoid, parallelogram or
  trapezoid; an equilateral, right isosceles, isosceles or right triangle; only a figure none of these fits keeps
  its corners as drawn. A figure within 7° of the page's axes is put square to them. Arrows: a shaft (straight, or
  curved and kept as drawn) with a head at one end or both gets a clean, even head, however the head was drawn
  (barbs flicked back, out and back along a barb, a loop round the tip, a cap arched over it); a "V" held with its
  tip at the end of a line becomes that line's head; a big, even "V" alone becomes an even chevron. Loops lean to circles: one
  stays an ellipse only when it is big and clearly skewed (over 120 units long, its axes' ratio under 0.65). Letters
  stay letters: a loop must be `MIN_SHAPE` units across and 1.8 times the height of the writing on the page, and a
  narrow loop under `SMALL` units (a 0, an O) never snaps; arrows and chevrons must be `MIN_ARROW` long and as much
  bigger than the writing, so a → or a > in writing stays ink. Without the hold nothing changes. A shape is an ordinary stroke
  (its outline as points), so files, sync, the eraser, the lasso and export treat it like any other; one undo brings
  back the stroke as drawn, the next removes it. `shapes: false` keeps only the straight line, made from any stroke
  held still. Every threshold the recognizer decides by is in `DEFAULTS` (shapes.js); `recognize(p, { thresholds })`
  takes some of them changed, and the calibration below fits them to a hand.
- **A page's picture:** `pad.setBackground({ src, w, h })` puts a picture at the first page's top left, under the
  ink: the problem being worked on, to write next to and over. It is part of the document (the page's `bg`), so every
  device shows the same pixels at the same units and ink drawn on one lines up with it on all of them. Make it once
  with `renderMaterial(html, { width, units })` (`src/material.js`): the HTML is laid out off screen, its styles
  inlined, the fonts in use embedded, and it is drawn through an SVG `foreignObject` onto a canvas (a WebP data URL,
  2× by default). The page grows to leave `room` units (480) under it. The pen and the eraser never touch it; a dark
  theme shows it through `--ink-bg-filter` (inverted by default) while the picture itself stays dark on white.
  `pad.background` reads it; `clear()` keeps it.
- **Export:** `pad.images({ max })` gives PNGs on white, cropped to the ink, with tall pages cut between lines of
  writing (sized for vision models). With `material: true`, each page's picture is drawn under the ink too, where it
  sits on the page, and the crop includes it: the reader sees the question the writing answers, exactly as the writer
  saw it. If the browser won't export a picture (an http picture from another origin), you get ink alone.
  `pad.svg()` gives SVG.
- **Drafts:** `pad.onDraft(fn)` hears of the stroke being drawn, about every 120 ms: `{ page, stroke }` with the id
  the finished stroke will have, or `{ cancel: id }` when a stroke is abandoned after drafts of it (the palm, say).
  The finished stroke comes through `onChange` as every edit does. Live sync uses it.

The device's choices (pen seen, finger, colors, sizes, paper) are kept in `localStorage` under `prefsKey`. Sizes are
`penW` and `hlW` in units; older prefs that stored a size index (`size`, `hlSize`) still read as before.

### The side button

Held, the side button erases. Two quick presses (at most 350 ms from one press to the next, with no writing between)
are a double click, which does what this device chose in full screen's **⋯** menu (shown once a stylus has been
seen): **Cycle colors**, **Cycle tools** or **Off**. The chosen cycle folds out under its choice as a checklist of the
colors or tools in it, in toolbar order, at least two. In place only the pen and the eraser are in a tool cycle. The
new color or tool shows for a moment above the pen. Whatever the first press erased comes back, and the second press
erases nothing.

The menu's last item, **Triple click: colors ↔ tools**, is off by default. When it is on, three quick presses
(each within 350 ms of the one before, no writing between) switch the double click to the other cycle and move on
once in it. The indicator names both, as in "Tools · Highlighter", and the menu shows the new choice. The cost is
that a double click then waits 350 ms after its second press for a third (writing cuts the wait short). With the
setting off, a double click acts at once, as before. A hold is still one press however long it lasts, because
presses count from where they start. With the double click off, the setting does nothing.

The choices are kept per device under `buttonKey` (`'ink.button'` by default) as `{ double, colors, tools, triple }`,
one record for every pad that uses the key.

How a page sees the button depends on the host:

- A desktop browser reports the barrel button (`buttons & 2`) and the eraser end (`buttons & 32`).
- Android WebView drops the button from touches. With the button held, the pen reads the same touching or hovering:
  moves at `buttons` 1 with pressure 0 and no `pointerdown`. A host app can turn touches made with the button held
  into `TOOL_TYPE_ERASER` events, which reach the pad as the eraser end (Learn for Android does).
- A host that can't do that (an Obsidian plugin) passes `hoverButton: true`. While the button is held the eraser is on
  and erases along the pen's moves, touching or hovering, since the two can't be told apart. When the button lets go,
  or the pen leaves the paper, the tool from before comes back.

`readPen(e, touching)` turns a pointer event into what it says about the button (`held`, `contact`).
`buttonWatch({ gap, flicker, triple })` turns those into `press`, `double` and `release`. A gap shorter than `flicker`
between two reports of the button held counts as the same press. With `triple`, it also gives `second` (a double
waiting for a third press), `triple`, and the waiting `double` from `settle(t)` once `t` reaches `due`. Both are pure,
so a host can test its own event sequences.

## File format, version 1

```json
{"ink":1,"width":1000,"pages":[
{"id":"p1","h":960,"bg":{"src":"data:image/webp;base64,…","w":620,"h":455},"strokes":[
{"id":"x81c0d","c":0,"w":2.6,"p":[1000,2000,50,1012,2003,55]},
{"id":"k2m9aa","c":4,"w":16,"k":1,"p":[900,2400,50,3200,2410,50]}]}]}
```

- A page is `width` (1000) units wide and `h` units tall. `h` may grow; readers accept 120–6000.
- `p` is a flat list of integer triples: x and y in tenths of a unit, pressure in hundredths (0–100).
- `c` is a palette index or a CSS color string (`"#1f6c9f"`). The palette:

  | Index | Color | Notes |
  | --- | --- | --- |
  | 0 | ink | the text color, so it follows a dark theme |
  | 1 | blue | |
  | 2 | red | |
  | 3 | green | |
  | 4 | yellow | |

  Views resolve `--ink-c0` … `--ink-c4`; exported images use fixed print colors.
- `x` and `w` (optional) widen a page sideways: it spans `[x, x + w]` units, `x` ≤ 0 and `x + w` ≥ 1000 (at most
  4000 wide). Widening on the left lowers `x`, so nothing moves; strokes there have negative x. Left out: `[0, 1000]`.
- `bg` (optional) is the page's picture: a `data:` URL (an image) shown at the page's top left, `w` × `h` units,
  under the ink.
- `w` is the pen size in units. The width at a point is `w × (0.4 + 0.9 × pressure)`.
- `k: 1` marks a highlighter stroke: constant width `w`, translucent, drawn under the ink.
- Ids are short random strings, unique within a document. The first page of a new document is `"p1"`, so devices
  that start the same document at once agree on it.
- `stringify` writes one stroke per line, so the file diffs well under version control.
- `parse` is tolerant: empty text, broken JSON or no pages give one blank page, and malformed strokes are dropped.
  Readers ignore fields they don't know.

## Live sync

`liveLink(pad, { url, cache })` keeps a pad in step with a document on a server. Each device sends its changes as
operations (`ops.js`) and receives the other devices' changes by long polling. With a cache, a page opened offline
shows the last known ink, and what is drawn offline is sent when the server answers again. The protocol is three
JSON requests:

| Request | Answer |
| --- | --- |
| `GET url` | `{ version, doc }`: the whole document (`doc` is `null` while it doesn't exist) |
| `POST url` with `{ client, ops }` | `{ version }`: the operations are applied in order |
| `GET url?since=V&client=C` | `{ version, ops }`: other clients' operations after version V; or `{ version, doc }` when V is too old; or 204 after about 25 s with nothing new |

Other devices see a stroke while it is being drawn: the link posts it as it grows (an `add` with the stroke's final
id, at most one request in flight, only the newest waiting draft sent, nothing while offline). The finished stroke
then goes out as a normal `add`, which replaces the draft everywhere. A stroke whose draft went out but whose `add`
never does is deleted. That covers an abandoned stroke (the palm), and one erased before its `add` was sent (lifted
and erased at once, or cut short when the side button came down mid-stroke). Otherwise its last draft would stay on
the other devices. A receiver needs nothing more than applying `add`, and what it is drawing itself meanwhile is unaffected.

Operations address strokes and pages by id, so two devices drawing at once don't lose each other's strokes:

```js
{ t: 'pages', pages: [{ id, h, x, w }] }   // the page list, in order (x / w only on a widened page)
{ t: 'add', page, strokes }         // appended (an id already there is replaced)
{ t: 'set', strokes }               // replaced in place
{ t: 'del', ids }
{ t: 'bg', page, bg }                // the page's picture ({ src, w, h }, or null to remove it)
```

## Theming

Every color is a custom property, with defaults for light and dark under `:where(.ink)`, so any host rule
overrides them. Set them on `.ink` itself (`.my-host .ink { … }`): the defaults are declared there, so values on an
ancestor don't reach the pad.

| Property | What it colors |
| --- | --- |
| `--ink-bg` | behind the pages in full screen |
| `--ink-surface` | a sheet |
| `--ink-fg`, `--ink-emph`, `--ink-muted`, `--ink-faint` | text and icons |
| `--ink-line`, `--ink-line-strong` | borders and rulings |
| `--ink-accent`, `--ink-accent-bg` | the selected tool, the lasso |
| `--ink-c0` … `--ink-c4` | the palette |
| `--ink-bg-filter` | a CSS filter on a page's picture (the dark theme inverts it) |

`--ink-radius`, `--ink-shadow`, `--ink-font` and `--ink-mono` set the shape and the fonts.

## Calibration

Shapes snap by thresholds (`DEFAULTS` in `src/shapes.js`): how far a square's corners may stray, how big a loop must
be next to the writing on the page, and some fifty more. They can be fitted to one person's hand from a calibration
sheet: each shape drawn five or more times, and lines of writing with the letters and signs that must stay ink
(o, 0, a, 4, 8, >, →, a check mark, …).

A sheet is an ink document (`src/calibration.js` has the details): one page per prompt, its id
`<expected kind>~<variant>` (`square~1`, `circle~small`, `ink~arrows` for writing that should stay as drawn), each
stroke's id `b<box>.<id>`, and on each stroke its timing: `t` (ms since the pen touched, per point), `up` (when it
lifted) and `hold` (how long it stayed still before that), so a stroke is judged on the points the pad had when the
hold fired. In each box the strokes before a stroke are its page (the writing's height, an arrowhead's line). A
prompt also takes its figure's special cases (a rhombus drawn standing on a corner with equal diagonals is a square),
and a slip of the pen in a shape's box (under 10 units) is no sample.

```sh
node tools/calibrate.mjs sheet.json [more.json …]          # a stored document, or { version, doc } from GET
node tools/calibrate.mjs https://host/_tutor/ink/calib/x   # straight from a server speaking the sync protocol
node tools/calibrate.mjs sheet.json --only TOL_SQUARE,TOL_RECT --weight 5
node tools/calibrate.mjs sheet.json --write                # put the fitted values into src/shapes.js
```

It prints what the current thresholds make of every prompt (how many came out right, and what the rest became), then
searches: each threshold in turn over a grid from a quarter to four times its value, kept where fewer strokes come out
wrong, a snapped stroke of writing costing `--weight` (3) and a missed shape 1. A sheet has a few strokes of each
shape, and a fit to them alone loses what they don't show (a sheet without rectangles makes every rectangle a
square), so the fit also counts synthetic strokes (`tools/synthetic.mjs`: figures of every kind at random sizes and
turns, letters and signs that must stay ink), each judged wrong costing `--guard` (3; 0 for none). A value moves only for a strict gain,
to the middle of the best range, and the search goes round until nothing moves. Last: the accuracy per prompt before
and after, and the changed `DEFAULTS`. After `--write`, run the tests and copy `src/shapes.js` to wherever it is
vendored.

## Tests

`npm test` (Node 20+): the model, the file format, operations, the pad's sizes and screen-to-page mapping, shape
recognition (circles, ellipses, lines, polygons, strokes that must stay as drawn, the hold on a fake clock), the side
button's presses and double clicks from synthetic pointer sequences (a desktop browser, Learn's app, Android WebView),
and live sync between two devices against an in-memory server. The sync tests cover drafts, strokes erased before
they were sent, and offline. The calibration tests check how a sheet's strokes are judged and that the fitter brings
deliberately mis-set thresholds back on a small synthetic sheet (`test/fixtures/calibration.json`). Strokes from a
real sheet (`test/fixtures/hand.json`: arrows with retraced and looped heads, right triangles drawn on past their
close, a diamond, and writing that comes near a shape) must snap to their kind or stay ink.

`demo/index.html` is a pad on a page to try things by hand: serve the repo's root with any static server and open
`/demo/`.
