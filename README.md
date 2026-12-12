# ink

Handwriting on pages for the web. Write with a stylus (S Pen, Apple Pencil), a finger or a mouse; keep it as a small
text file; show it live on another device. Plain ES modules with no dependencies and no build step, so a static site
can serve them as they are and a bundled app (an Obsidian plugin, say) can import them.

| Module | What |
| --- | --- |
| `src/model.js` | The model and the file format: parse / stringify, hit-testing, lasso, transforms, drawing on a canvas, PNG tiling plans, SVG |
| `src/ops.js` | Changes as operations (`diff`, `apply`): what devices send each other |
| `src/pad.js` | The pad: pages, a toolbar and a full screen with every tool |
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
  button) erases while held. A finger draws until a stylus has been seen on the device; after that it scrolls. While
  the stylus is near, touches count as the palm and are ignored.
- **In place**, the toolbar is short: pen, eraser, undo, redo and full screen.
- **Full screen** shows a header (the problem being worked on, say) above the pages, plus every tool:
  - pen (5 colors, 3 sizes), highlighter (drawn under the ink), eraser (whole strokes);
  - lasso: circle strokes, then drag them, resize them from the corner handle, or delete, duplicate or recolor them;
  - zoom from 50 to 400 % (pinch, Ctrl + wheel, buttons); a finger pans with momentum;
  - tap two fingers to undo, three to redo;
  - squared, lined, dotted or plain paper (the device's choice, or the document's with `sheet`); keys P / H / E / L choose a tool.
- **Everywhere:**
  - a stroke that ends with the pen held still snaps to a straight line;
  - a page grows as the writing nears its bottom;
  - undo and redo cover everything done on this device.
- **Export:** `pad.images({ max })` gives PNGs on white, cropped to the ink, with tall pages cut between lines of
  writing (sized for vision models). `pad.svg()` gives SVG.

Android WebView drops the stylus side button from touches: with the button held, the pen's contact arrives as hover
moves (`buttons` 1, pressure 0). The pad erases along such moves for as long as they last, so holding the button
erases and letting go stops. A host app can also turn touches made with the button held into `TOOL_TYPE_ERASER`
events, which reach the pad as the eraser end.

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

`npm test` (Node 20+): the model, the file format, operations, and live sync between two devices against an
in-memory server, offline included.
