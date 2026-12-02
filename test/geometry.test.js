import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trace, resolveColor, bounds, seededRandom } from '../src/geometry.js';

const close = (a, b) => Math.abs(a - b) < 1e-9;

test('a square comes back to where it started', () => {
  const r = trace('REPEAT 4 [ FORWARD 100 RIGHT 90 ]');
  assert.equal(r.segments.length, 4);
  assert.ok(close(r.state.x, 0) && close(r.state.y, 0));
  assert.equal(r.state.heading, 0);
  assert.deepEqual(bounds(r.segments).maxY, 101.5); // 100 plus half the pen
});

test('heading 0 is up, RIGHT is clockwise', () => {
  const r = trace('RIGHT 90 FORWARD 10');
  assert.ok(close(r.state.x, 10) && close(r.state.y, 0));
});

test('the acceptance-test programs trace', () => {
  assert.equal(trace('REPEAT 36 [ REPEAT 4 [ FORWARD 80 RIGHT 90 ] RIGHT 10 ]').segments.length, 144);
  assert.equal(trace('REPEAT 24 [ REPEAT 120 [ FORWARD 2 RIGHT 3 ] RIGHT 15 ]').segments.length, 2880);
});

test('pen up moves without drawing; HOME draws when the pen is down', () => {
  assert.equal(trace('PU FD 50 PD FD 50').segments.length, 1);
  assert.equal(trace('FD 50 HOME').segments.length, 2);
});

test('CLEARSCREEN wipes earlier lines', () => {
  const r = trace('FD 10 CS FD 20');
  assert.equal(r.segments.length, 1);
  assert.equal(r.segments[0].y2, 20);
});

test('each line remembers which instruction drew it', () => {
  const src = 'FD 10 RT 90 FD 20';
  const r = trace(src);
  const s = r.steps[r.segments[1].step];
  assert.equal(src.slice(s.loc.start, s.loc.end), 'FD 20');
});

test('colours: names, HSL and bare hues', () => {
  assert.equal(resolveColor('Red'), '#e03131');
  assert.equal(resolveColor({ hsl: [200, 80, 50] }), 'hsl(200, 80%, 50%)');
  assert.equal(resolveColor(-160), 'hsl(200, 80%, 50%)');
  assert.equal(resolveColor('sparkly'), null);
  const r = trace('SETPENCOLOR HSL 200 80 50 FD 10 SETPC 380 FD 10');
  assert.equal(r.segments[0].color, 'hsl(200, 80%, 50%)');
  assert.equal(r.segments[1].color, 'hsl(20, 80%, 50%)');
});

test('HSL hue can be worked out, e.g. changing as a loop goes round', () => {
  const r = trace('TO PETAL :H\n SETPC HSL :H 80 50 FD 10\nEND\nPETAL 30 PETAL 30 + 360');
  assert.equal(r.segments[1].color, 'hsl(30, 80%, 50%)');
});

test('doing sums with a colour is a friendly error', () => {
  const r = trace('FD HSL 1 2 3');
  assert.match(r.error.message, /FORWARD needs a number/);
  assert.match(trace('FD 10 + HSL 1 2 3').error.message, /makes a color/);
});

test('a runtime error keeps what was drawn before it', () => {
  const r = trace('FD 10 SETPC sparkly FD 10');
  assert.equal(r.segments.length, 1);
  assert.match(r.error.message, /don't know the color sparkly/);
});

test('a parse error draws nothing and says so', () => {
  const r = trace('FD 10 RUNWAY');
  assert.equal(r.parseError, true);
  assert.equal(r.segments.length, 0);
});

test('endless programs stop at the budget', () => {
  const r = trace('TO GO\n FD 1 RT 1\n GO\nEND\nGO', { maxSteps: 1000 });
  assert.equal(r.truncated, true);
  assert.equal(r.steps.length, 1000);
  assert.equal(trace('REPEAT 1000000000 [ ]', { maxMs: 30 }).truncated, true);
});

test('seeded RANDOM draws the same picture each time', () => {
  const a = trace('REPEAT 5 [ FD RANDOM 100 RT 90 ]', { random: seededRandom(7) });
  const b = trace('REPEAT 5 [ FD RANDOM 100 RT 90 ]', { random: seededRandom(7) });
  assert.deepEqual(a.segments, b.segments);
});

import { partial, instancesOf, stateBefore } from '../src/geometry.js';

test('every run of an instruction inside a repeat can be found', () => {
  const src = 'REPEAT 3 [ FD 10 RT 120 ]';
  const r = trace(src);
  assert.deepEqual(instancesOf(r, src.indexOf('FD')), [0, 2, 4]);
  assert.deepEqual(instancesOf(r, src.indexOf('RT')), [1, 3, 5]);
});

test('scrubbing: the drawing and turtle part-way through', () => {
  const r = trace('FD 10 RT 90 FD 20');
  const p = partial(r, 2);
  assert.equal(p.segments.length, 1);
  assert.equal(p.state.heading, 90);
  assert.equal(partial(r, 0).segments.length, 0);
  assert.equal(stateBefore(r, 0).heading, 0);
});

test('scrubbing back before a CLEARSCREEN shows what it wiped', () => {
  const r = trace('FD 10 CS FD 20 FD 5');
  assert.equal(r.segments.length, 2);
  assert.equal(partial(r, 1).segments.length, 1);
  assert.equal(partial(r, 2).segments.length, 0);
  assert.equal(partial(r, 3).segments.length, 1);
});
