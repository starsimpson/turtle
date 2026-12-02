import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trace } from '../src/geometry.js';
import { toSVG, strokes } from '../src/export.js';

test('lines that carry on in the same pen join into one stroke', () => {
  const r = trace('REPEAT 4 [ FD 100 RT 90 ] SETPC red FD 10 PU FD 10 PD FD 10');
  const s = strokes(r.segments);
  assert.equal(s.length, 3); // the square, the red line, then the line after the gap
  assert.equal(s[0].points.length, 5);
});

test('SVG has a viewBox around the drawing, with y flipped the right way', () => {
  const r = trace('FD 100 RT 90 FD 50');
  const svg = toSVG(r.segments, { margin: 10 });
  assert.match(svg, /^<\?xml/);
  // x from -1.5-10 to 51.5+10, y from -(101.5)-10 down to 1.5+10
  assert.match(svg, /viewBox="-11.5 -111.5 73 123"/);
  assert.match(svg, /points="0,0 0,-100 50,-100"/);
  assert.match(svg, /stroke-width="3"/);
  assert.match(svg, /<rect [^>]*fill="#fffdf7"/);
});

test('SVG keeps colours and widths, and can have no background', () => {
  const r = trace('SETPC HSL 200 80 50 SETPENSIZE 7 FD 10');
  const svg = toSVG(r.segments, { background: null });
  assert.match(svg, /stroke="hsl\(200, 80%, 50%\)"/);
  assert.match(svg, /stroke-width="7"/);
  assert.doesNotMatch(svg, /<rect/);
});

test('an empty drawing still makes a valid SVG', () => {
  assert.match(toSVG([]), /viewBox="-70 -70 140 140"/);
});
