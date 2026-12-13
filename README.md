# ink

Handwriting on pages for the web. Write with a stylus (S Pen, Apple Pencil), a finger or a mouse; keep it as a small
text file; show it live on another device. Plain ES modules with no dependencies and no build step, so a static site
can serve them as they are and a bundled app (an Obsidian plugin, say) can import them.

| Module | What |
| --- | --- |
| `src/model.js` | The model and the file format: parse / stringify, hit-testing, lasso, transforms, drawing on a canvas, PNG tiling plans, SVG |
| `src/ops.js` | Changes as operations (`diff`, `apply`): what devices send each other |
| `src/pad.js` | The pad: pages, a toolbar and a full screen with every tool |
| `src/shapes.js` | Shape recognition: what a stroke held still at its end becomes |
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
- **Shapes:** hold the pen still at the end of a stroke and it snaps to a straight line, a circle, an ellipse, a
  rectangle, a triangle or another four-sided figure, with a tick of the vibrator and a short glow (not fading with
  reduced motion). Until the pen lifts the shape follows it: a line's end stays under the pen, a closed shape turns
  and grows or shrinks about its center (a rectangle or ellipse keeps square to the page within a few degrees). A
  stroke that is none of these (a scribble, a spiral, an arc, a heart) stays as drawn, and so do small loops (under 40
  units: letters). Without the hold nothing changes. A shape is an ordinary stroke (its outline as points), so files,
  sync, the eraser, the lasso and export treat it like any other; one undo brings back the stroke as drawn, the next
  removes it. `shapes: false` keeps only the straight line, made from any stroke held still.
- **Material:** `material` (an HTML string or a Node) is printed at the top of the first page, under the ink: the
  problem, its figure, its options, to write next to. It is laid out `materialWidth` CSS px wide (640 by default), shown at
  `materialSize` of the page's width (1 by default; less leaves room to write beside it) and scaled with the page like the ink, so writing beside it lines up on a laptop and a tablet and at every zoom. It is
  not part of the document: the pen and the eraser never touch it, and `svg()` and `images()` leave it out (unless
  you pass `images({ material: true })`). The first
  page grows to leave `materialRoom` units (480) under it; that height is a change like any other, so it syncs.
  Its text uses `--ink-emph` on `--ink-surface`, so it follows the theme.
- **Export:** `pad.images({ max })` gives PNGs on white, cropped to the ink, with tall pages cut between lines of
  writing (sized for vision models). With `material: true`, the first page's images also show the material under the
  ink, where it sits on the page, and the crop includes it. That's for a reader who needs the question the writing
  answers (circled options, arrows to a figure). It is drawn from a copy with its styles inlined, in an SVG
  `foreignObject`. A dark theme's material is inverted onto the white. Pictures the page can't read, and web fonts,
  stay out. If the browser won't export it at all, you get ink alone. `pad.svg()` gives SVG.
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
erases nothing. The choices are kept per device under `buttonKey` (`'ink.button'` by default) as
`{ double, colors, tools }`, one record for every pad that uses the key.

How a page sees the button depends on the host:

- A desktop browser reports the barrel button (`buttons & 2`) and the eraser end (`buttons & 32`).
- Android WebView drops the button from touches. With the button held, the pen reads the same touching or hovering:
  moves at `buttons` 1 with pressure 0 and no `pointerdown`. A host app can turn touches made with the button held
  into `TOOL_TYPE_ERASER` events, which reach the pad as the eraser end (Learn for Android does).
- A host that can't do that (an Obsidian plugin) passes `hoverButton: true`. While the button is held the eraser is on
  and erases along the pen's moves, touching or hovering, since the two can't be told apart. When the button lets go,
  or the pen leaves the paper, the tool from before comes back.

`readPen(e, touching)` turns a pointer event into what it says about the button (`held`, `contact`).
`buttonWatch({ gap, flicker })` turns those into `press`, `double` and `release` (a gap shorter than `flicker` between
two reports of the button held counts as the same press). Both are pure, so a host can test its own event sequences.

## File format, version 1

```json
{"ink":1,"width":1000,"pages":[
{"id":"p1","h":720,"strokes":[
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
{ t: 'pages', pages: [{ id, h }] }   // the page list, in order
{ t: 'add', page, strokes }         // appended (an id already there is replaced)
{ t: 'set', strokes }               // replaced in place
{ t: 'del', ids }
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

`--ink-radius`, `--ink-shadow`, `--ink-font` and `--ink-mono` set the shape and the fonts.

## Tests

`npm test` (Node 20+): the model, the file format, operations, the pad's sizes and screen-to-page mapping, shape
recognition (circles, ellipses, lines, polygons, strokes that must stay as drawn, the hold on a fake clock), the side
button's presses and double clicks from synthetic pointer sequences (a desktop browser, Learn's app, Android WebView),
and live sync between two devices against an in-memory server. The sync tests cover drafts, strokes erased before
they were sent, and offline.

`demo/index.html` is a pad on a page to try things by hand: serve the repo's root with any static server and open
`/demo/`.
