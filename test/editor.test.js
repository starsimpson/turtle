import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../src/logo.js';
import { findTargets, targetText } from '../src/editor.js';

const targets = (src) => findTargets(tokenize(src)).map((t) => [src.slice(t.start, t.end), t.kind]);

test('numbers are tagged with what they mean', () => {
  assert.deepEqual(targets('FD 50 RT 90 REPEAT 4 [ BK 10 ] SETPENSIZE 3'), [
    ['50', 'distance'], ['RT 90', 'angle'], ['4', 'count'], ['10', 'distance'], ['3', 'size'],
  ]);
});

test('numbers inside sums or procedure calls are plain numbers', () => {
  assert.deepEqual(targets('FD 50 * 2 SQUARE 100 RT -30'), [
    ['50', 'number'], ['2', 'number'], ['100', 'number'], ['30', 'number'],
  ]);
});

test('colours: names, quoted names, HSL and bare hues', () => {
  assert.deepEqual(targets('SETPC red SETPENCOLOR "blue SETPC HSL 200 80 50 SETPC 120'), [
    ['red', 'color'], ['"blue', 'color'], ['HSL 200 80 50', 'color'], ['120', 'color'],
  ]);
});

test('turning past zero flips RIGHT to LEFT, keeping the spelling style', () => {
  const src = 'rt 90';
  const [t] = findTargets(tokenize(src));
  assert.equal(t.value, 90);
  assert.equal(targetText(t, -45, src), 'lt 45');
  const src2 = 'LEFT  30';
  const [u] = findTargets(tokenize(src2));
  assert.equal(u.value, -30);
  assert.equal(targetText(u, 400, src2), 'RIGHT  400');
});

test('colour text', () => {
  const [t] = findTargets(tokenize('SETPC red'));
  assert.equal(targetText(t, { hsl: [10, 80, 50] }, ''), 'HSL 10 80 50');
  assert.equal(targetText(t, { name: 'blue' }, ''), 'blue');
});

test('a word being made is an open block holding only the cards made since', async () => {
  const { cardsHTML } = await import('../src/cards.js');
  const { statementTree } = await import('../src/blocks.js');
  const draw = (text, opts) => cardsHTML(text, statementTree(text), [], opts);
  const before = 'FORWARD 50\n';
  const empty = draw(before, { showing: before.length });
  assert.match(empty, /class="def showing"/);
  assert.match(empty, /class="slot"/);
  assert.doesNotMatch(empty, /data-word="name"/);
  const some = draw(`${before}RIGHT 90\n`, { showing: before.length });
  assert.ok(some.indexOf('is-forward') < some.indexOf('def showing'));
  assert.ok(some.indexOf('is-right') > some.indexOf('def showing'));
  assert.match(some, /data-word="name"/);
  assert.doesNotMatch(some, /class="slot"/);
  const named = draw(`${before}RIGHT 90\n`, { showing: before.length, newName: 'HO<', naming: true });
  assert.match(named, /HO&lt;/);
  assert.doesNotMatch(named, /data-word="(name|stop)"/);
  // named first: the name is on the block while the cards are made
  assert.match(draw(before, { showing: before.length, newName: 'HOOK' }), /HOOK<\/button>[\s\S]*class="slot"/);
  assert.match(draw(`${before}RIGHT 90\n`, { showing: before.length, newName: 'HOOK' }), />Done</);
});
