/** The stylus side button: presses, holds and double clicks from synthetic pointer sequences of each host. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPen, buttonWatch, buttonPrefs, nextInCycle, DOUBLE_MS, FLICKER_MS } from '../src/pad.js';

/** Three presses about 170 ms apart (hovering, Android WebView's report), then the pen hovering on. */
const triplePress = () => {
  const seq = pen().hover(40);
  for (let i = 0; i < 3; i++) seq.hover(80, 1).hover(90);
  return seq.hover(400);
};

/**
 * A pen's pointer events, 8 ms apart unless a step says otherwise:
 *   hover(ms, buttons)       hover moves (buttons 1 with no pressure: Android WebView's held button)
 *   down(buttons, pressure)  a contact starts      move(ms, buttons, pressure)   contact moves
 *   up() / cancel()          the contact ends      wait(ms)                       nothing reported
 */
function pen() {
  const events = [];
  let t = 1000;
  const push = (type, buttons, pressure) => events.push({ type, pointerType: 'pen', buttons, pressure, timeStamp: t });
  const run = (ms, type, buttons, pressure) => {
    for (const end = t + ms; t < end; t += 8) push(type, buttons, pressure);
  };
  const seq = {
    hover: (ms, buttons = 0) => (run(ms, 'pointermove', buttons, 0), seq),
    down: (buttons = 1, pressure = 0.5) => (push('pointerdown', buttons, pressure), (t += 8), seq),
    move: (ms, buttons = 1, pressure = 0.5) => (run(ms, 'pointermove', buttons, pressure), seq),
    up: () => (push('pointerup', 0, 0), (t += 8), seq),
    cancel: () => (push('pointercancel', 0, 0), (t += 8), seq),
    wait: (ms) => ((t += ms), seq),
    events,
  };
  return seq;
}

/**
 * What the watch makes of the events (touching: between a pointerdown and its up or cancel, as the pad tracks it),
 * settling a waiting double before each sample (at once when the tip touches) and once the events are over, as the
 * pad does. `timed`: each event with the time it came at.
 */
function presses(events, opts, { timed = false } = {}) {
  const w = buttonWatch(opts);
  let touching = false;
  const out = [];
  const add = (ev, t) => ev && out.push(timed ? [ev, t] : ev);
  for (const e of events) {
    const s = readPen(e, touching);
    if (e.type === 'pointerdown') touching = true;
    if (e.type === 'pointerup' || e.type === 'pointercancel') touching = false;
    if (!s) continue;
    const due = w.due;
    if (due <= e.timeStamp || s.contact) add(w.settle(e.timeStamp, s.contact), s.contact ? e.timeStamp : due);
    add(w.feed({ t: e.timeStamp, ...s }), e.timeStamp);
  }
  const due = w.due;
  if (due < Infinity) add(w.settle(due), due);
  return out;
}

test('readPen: the button held on every host, the tip touching, and what says nothing', () => {
  const e = (type, buttons, pressure = 0, pointerType = 'pen') => ({ type, pointerType, buttons, pressure });
  assert.deepEqual(readPen(e('pointermove', 2)), { held: true, contact: false }); // a desktop browser's barrel button
  assert.deepEqual(readPen(e('pointerdown', 32, 0.4)), { held: true, contact: false }); // the eraser end (Learn's app)
  assert.deepEqual(readPen(e('pointermove', 3, 0.4), true), { held: true, contact: false }); // barrel held while writing
  assert.deepEqual(readPen(e('pointermove', 1)), { held: true, contact: false }); // Android WebView's held button
  assert.deepEqual(readPen(e('pointerdown', 1, 0.5)), { held: false, contact: true });
  assert.deepEqual(readPen(e('pointermove', 1, 0), true), { held: false, contact: true }); // a light touch while writing
  assert.deepEqual(readPen(e('pointerup', 0), true), { held: false, contact: false });
  assert.deepEqual(readPen(e('pointermove', 0)), { held: false, contact: false }); // hovering
  assert.equal(readPen(e('pointermove', 1, 0.4)), null); // a contact that started elsewhere
  assert.equal(readPen(e('pointermove', 1, 0, 'mouse')), null);
  assert.equal(readPen(e('pointerdown', 1, 0.5, 'touch')), null);
});

test('Android WebView (Obsidian): a hold is one press and one release; a quick second press is a double click', () => {
  assert.deepEqual(presses(pen().hover(100).hover(600, 1).hover(100).events), ['press', 'release']);
  // two presses ~200 ms apart, hovering
  assert.deepEqual(presses(pen().hover(80).hover(90, 1).hover(110).hover(90, 1).hover(100).events), ['press', 'release', 'double', 'release']);
  // a third quick press starts over
  const triple = pen().hover(40);
  for (let i = 0; i < 3; i++) triple.hover(80, 1).hover(80);
  assert.deepEqual(presses(triple.events), ['press', 'release', 'double', 'release', 'press', 'release']);
});

test('presses too far apart, or with writing between, are not a double click', () => {
  const slow = pen().hover(40).hover(90, 1).hover(DOUBLE_MS).hover(90, 1).hover(60).events;
  assert.deepEqual(presses(slow), ['press', 'release', 'press', 'release']);
  // press, a quick dot with the tip, press again: all within DOUBLE_MS
  const wrote = pen().hover(40).hover(60, 1).hover(24).down().move(24).up().hover(24).hover(60, 1).hover(60).events;
  assert.deepEqual(presses(wrote), ['press', 'release', 'press', 'release']);
});

test('the report flickering while held is one press; a release as short as a real one is two', () => {
  const flicker = pen().hover(40).hover(100, 1).hover(FLICKER_MS - 13).hover(100, 1).hover(80).events;
  assert.deepEqual(presses(flicker), ['press', 'release']);
  const real = pen().hover(40).hover(100, 1).hover(FLICKER_MS + 30).hover(100, 1).hover(80).events;
  assert.deepEqual(presses(real), ['press', 'release', 'double', 'release']);
  // the pen still while the button is held reports nothing: still the same press
  assert.deepEqual(presses(pen().hover(40).hover(50, 1).wait(500).hover(50, 1).hover(80).events), ['press', 'release']);
});

test('writing never reads as the button, light touches included', () => {
  const writing = pen().hover(40).down().move(200).move(40, 1, 0).move(100).up().hover(80).down().move(100).up().hover(50).events;
  assert.deepEqual(presses(writing), []);
});

test("Learn's app: the eraser end held, a double click hovering, and the button coming down mid-stroke", () => {
  // a touch with the button held arrives as the eraser end
  assert.deepEqual(presses(pen().hover(40).down(32).move(300, 32).up().hover(80).events), ['press', 'release']);
  // the button pressed twice while hovering (WebView's hover report), then writing on
  assert.deepEqual(presses(pen().hover(40).hover(70, 1).hover(90).hover(70, 1).hover(40).down().move(80).up().events), ['press', 'release', 'double', 'release']);
  // a double click made touching: two eraser-end contacts in quick succession
  assert.deepEqual(presses(pen().hover(40).down(32).move(40, 32).up().hover(70).down(32).move(40, 32).up().hover(80).events), ['press', 'release', 'double', 'release']);
  // mid-stroke the app cancels the stroke and starts the eraser end: a press; lifting ends it
  assert.deepEqual(presses(pen().hover(40).down().move(200).cancel().down(32).move(200, 32).up().hover(80).events), ['press', 'release']);
});

test('a desktop browser: the barrel button hovering and writing is one hold', () => {
  assert.deepEqual(presses(pen().hover(40).hover(100, 2).down(3).move(200, 3).up().hover(100, 2).hover(80).events), ['press', 'release']);
});

test('the tip touching ends a hold at once (the button is up when the pen draws)', () => {
  const w = buttonWatch();
  assert.equal(w.feed({ t: 0, held: true, contact: false }), 'press');
  assert.equal(w.down, true);
  assert.equal(w.feed({ t: 10, held: false, contact: true }), 'release');
  assert.equal(w.down, false);
  // forgotten when the pen leaves: the next press is a press, not a double
  w.feed({ t: 100, held: true, contact: false });
  w.reset();
  assert.equal(w.feed({ t: 150, held: true, contact: false }), 'press');
});

test('the side button choices: defaults, toolbar order, at least two of each', () => {
  assert.deepEqual(buttonPrefs(null), { double: 'colors', colors: [0, 1, 2], tools: ['pen', 'eraser'], triple: false });
  assert.deepEqual(buttonPrefs({ double: 'tools', colors: [4, 1, 1, 9], tools: ['lasso', 'pen', 'x'] }), { double: 'tools', colors: [1, 4], tools: ['pen', 'lasso'], triple: false });
  // fewer than two (or garbage): the default list
  assert.deepEqual(buttonPrefs({ double: 'nope', colors: [3], tools: 'pen', triple: 'yes' }), { double: 'colors', colors: [0, 1, 2], tools: ['pen', 'eraser'], triple: false });
  assert.equal(buttonPrefs({ double: 'off' }).double, 'off');
});

test('a cycle goes round, and starts at its first item from outside it', () => {
  assert.equal(nextInCycle([0, 1, 2], 0), 1);
  assert.equal(nextInCycle([0, 1, 2], 2), 0);
  assert.equal(nextInCycle([1, 4], 3), 1);
  assert.equal(nextInCycle(['pen', 'eraser'], 'lasso'), 'pen');
});

test('triple click off (the default): the double acts on its second press, and a third quick press starts over', () => {
  assert.equal(buttonPrefs({}).triple, false);
  const out = presses(triplePress().events, {}, { timed: true });
  assert.deepEqual(out.map(([ev]) => ev), ['press', 'release', 'double', 'release', 'press', 'release']);
  // no wait: the double comes with the second press itself
  const seconds = presses(triplePress().events, { triple: true }, { timed: true }).filter(([ev]) => ev === 'second');
  assert.equal(out.find(([ev]) => ev === 'double')[1], seconds[0][1]);
});

test('triple click on: three quick presses are a triple, never a double first', () => {
  assert.deepEqual(presses(triplePress().events, { triple: true }), ['press', 'release', 'second', 'release', 'triple', 'release']);
  // Learn's app: the eraser end touching three times
  const touches = pen().hover(40);
  for (let i = 0; i < 3; i++) touches.down(32).move(40, 32).up().hover(70);
  assert.deepEqual(presses(touches.hover(400).events, { triple: true }).filter((ev) => ev !== 'release'), ['press', 'second', 'triple']);
});

test('triple click on: two presses are a double once the window after the second has passed', () => {
  const out = presses(pen().hover(40).hover(80, 1).hover(90).hover(80, 1).hover(600).events, { triple: true }, { timed: true });
  assert.deepEqual(out.map(([ev]) => ev), ['press', 'release', 'second', 'release', 'double']);
  const second = out.find(([ev]) => ev === 'second')[1];
  assert.equal(out.find(([ev]) => ev === 'double')[1], second + DOUBLE_MS);
  // a third press after the window: the double, then a new press
  const late = pen().hover(40).hover(80, 1).hover(90).hover(80, 1).hover(DOUBLE_MS).hover(80, 1).hover(80).events;
  assert.deepEqual(presses(late, { triple: true }), ['press', 'release', 'second', 'release', 'double', 'press', 'release']);
});

test('triple click on: writing during the wait makes it a double at once', () => {
  // the tip comes down 30 ms after the second press (inside the flicker gap: that contact is its release too)
  const out = presses(pen().hover(40).hover(80, 1).hover(90).hover(80, 1).hover(30).down().move(80).up().hover(80, 1).hover(80).events, { triple: true }, { timed: true });
  assert.deepEqual(out.map(([ev]) => ev), ['press', 'release', 'second', 'double', 'release', 'press', 'release']);
  const second = out.find(([ev]) => ev === 'second')[1];
  assert.ok(out.find(([ev]) => ev === 'double')[1] < second + DOUBLE_MS);
});

test('a hold is one press however long: a long erase and two quick presses are a press and a double, not a triple', () => {
  // hold to erase for 600 ms, then two quick presses
  const seq = pen().hover(40).hover(600, 1).hover(90).hover(80, 1).hover(90).hover(80, 1).hover(500).events;
  assert.deepEqual(presses(seq, { triple: true }), ['press', 'release', 'press', 'release', 'second', 'release', 'double']);
  // the second press held on past the window: a double (not a triple, not an erase)
  const held = pen().hover(40).hover(80, 1).hover(90).hover(700, 1).hover(80).events;
  assert.deepEqual(presses(held, { triple: true }), ['press', 'release', 'second', 'double', 'release']);
});

test('the triple setting counts from a click\'s first press', () => {
  const w = buttonWatch();
  assert.equal(w.feed({ t: 0, held: true, contact: false }), 'press');
  w.triple = true; // turned on mid-click: this click stays a double
  w.feed({ t: 100, held: false, contact: false });
  assert.equal(w.feed({ t: 200, held: true, contact: false }), 'double');
  w.feed({ t: 300, held: false, contact: false });
  assert.equal(w.feed({ t: 1000, held: true, contact: false }), 'press');
  w.feed({ t: 1100, held: false, contact: false });
  assert.equal(w.feed({ t: 1200, held: true, contact: false }), 'second');
  assert.equal(w.due, 1200 + DOUBLE_MS);
  assert.equal(w.settle(1300), null);
  assert.equal(w.settle(1300, true), 'double');
  assert.equal(w.due, Infinity);
  // asked at a click's first press: a setting stored before the first click counts for it
  let on = false;
  const asked = buttonWatch({ triple: () => on });
  on = true;
  asked.feed({ t: 0, held: true, contact: false });
  asked.feed({ t: 100, held: false, contact: false });
  assert.equal(asked.feed({ t: 200, held: true, contact: false }), 'second');
});

test('a triple click\'s new cycle is kept: what is stored reads back, the setting and the lists with it', () => {
  const store = new Map();
  const write = (bp) => store.set('ink.button', JSON.stringify(bp));
  const read = () => buttonPrefs(JSON.parse(store.get('ink.button') ?? 'null'));
  write({ ...read(), triple: true, tools: ['pen', 'hl', 'lasso'] });
  // what the pad does on a triple click: the other cycle, written back over the record
  const bp = read();
  write({ ...bp, double: bp.double === 'colors' ? 'tools' : 'colors' });
  assert.deepEqual(read(), { double: 'tools', colors: [0, 1, 2], tools: ['pen', 'hl', 'lasso'], triple: true });
  // and the cycle moves on once from where it is
  assert.equal(nextInCycle(read().tools, 'pen'), 'hl');
});
