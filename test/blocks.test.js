import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statementTree, updatePick, pickRange, wrapInRepeat, unwrapRepeat, teachWord, taughtWords, pickFromSelection, checkName } from '../src/blocks.js';
import { trace } from '../src/geometry.js';

test('wrapping the last two steps in a REPEAT makes a square', () => {
  const src = 'FORWARD 50\nRIGHT 90\n';
  const tree = statementTree(src);
  const pick = pickFromSelection(tree, src, 0, src.length);
  const { start, end } = pickRange(tree, pick);
  const r = wrapInRepeat(src, start, end, 4);
  assert.equal(r.text, 'REPEAT 4 [ FORWARD 50 RIGHT 90 ]\n');
  assert.equal(r.text.slice(r.count.start, r.count.end), '4');
  assert.equal(trace(r.text).segments.length, 4);
});

test('long or commented picks wrap over several lines, keeping indents', () => {
  const src = 'TO A\n  FD 10 ; go\n  RT 90\nEND\nA\n';
  const tree = statementTree(src);
  const body = tree.lists.find((l) => l.length === 2);
  const r = wrapInRepeat(src, body[0].start, body[1].end, 3);
  assert.equal(r.text, 'TO A\n  REPEAT 3 [\n    FD 10 ; go\n    RT 90\n  ]\nEND\nA\n');
  assert.equal(trace(r.text).segments.length, 3);
});

test('unwrapping a REPEAT leaves its inside, once', () => {
  assert.equal(unwrapRepeat('FD 1 REPEAT 4 [ FD 50 RT 90 ] FD 2', statementTree('FD 1 REPEAT 4 [ FD 50 RT 90 ] FD 2').all[1]), 'FD 1 FD 50 RT 90 FD 2');
  const multi = 'TO A\n  REPEAT 3 [\n    FD 10\n    RT 90\n  ]\nEND\nA\n';
  const rep = statementTree(multi).all.find((s) => s.kind === 'repeat');
  assert.equal(unwrapRepeat(multi, rep), 'TO A\n  FD 10\n  RT 90\nEND\nA\n');
});

test('picking: grow to reach, let go at the ends, climb out of a REPEAT', () => {
  const src = 'FD 1\nFD 2\nREPEAT 2 [ FD 3 RT 4 ]\nFD 5\n';
  const tree = statementTree(src);
  const [a, b, rep, e] = tree.lists[0];
  let p = updatePick(tree, null, a);
  p = updatePick(tree, p, e);
  assert.deepEqual(p, { list: 0, from: 0, to: 3 });
  p = updatePick(tree, p, e);
  assert.deepEqual(p, { list: 0, from: 0, to: 2 });
  p = updatePick(tree, p, a);
  assert.deepEqual(p, { list: 0, from: 1, to: 2 });
  // tapping inside the REPEAT, with a pick outside it, means the whole REPEAT
  const inner = tree.lists[rep.inner][0];
  assert.deepEqual(updatePick(tree, { list: 0, from: 3, to: 3 }, inner), { list: 0, from: 2, to: 3 });
  // starting inside a REPEAT picks within it
  assert.deepEqual(updatePick(tree, null, inner), { list: rep.inner, from: 0, to: 0 });
  assert.equal(b.kind, 'prim');
});

test('teaching a word moves the steps into TO ... END and uses the word', () => {
  const src = 'FD 50 RT 90\nFD 50 RT 90\n';
  const out = teachWord(src, 0, src.length - 1, 'STEP');
  assert.equal(out, 'TO STEP\n  FD 50 RT 90\n  FD 50 RT 90\nEND\n\nSTEP\n');
  assert.equal(trace(out).segments.length, 2);
  assert.deepEqual(taughtWords(out), [{ name: 'STEP', params: [] }]);
});

test('taught words are found even while the program has a mistake', () => {
  assert.deepEqual(taughtWords('to box :size\nfd :size\nend\nRUNWAY').map((w) => w.name), ['BOX']);
  assert.deepEqual(taughtWords('TO BOX :SIZE\nFD :SIZE\nEND\nBOX 10')[0].params, ['SIZE']);
});

test('a selection snaps to whole instructions', () => {
  const src = 'FD 10 RT 90\nREPEAT 2 [ FD 5 RT 45 ]\nFD 1\n';
  const tree = statementTree(src);
  const sel = (a, b) => {
    const p = pickFromSelection(tree, src, a, b);
    if (!p) return null;
    const r = pickRange(tree, p);
    return src.slice(r.start, r.end);
  };
  assert.equal(sel(1, 8), 'FD 10 RT 90'); // part of each, snapped out
  assert.equal(sel(src.indexOf('FD 5'), src.indexOf('RT 45') + 2), 'FD 5 RT 45'); // inside the REPEAT
  assert.equal(sel(src.indexOf('RT 45'), src.lastIndexOf('FD 1') + 1), 'REPEAT 2 [ FD 5 RT 45 ]\nFD 1'); // climbs out
  assert.equal(sel(0, 0), null);
  assert.equal(sel(11, 12), null); // just a line break
});

test('new word names are checked', () => {
  assert.equal(checkName('ZIGZAG', new Set()), null);
  assert.match(checkName('FORWARD', new Set()), /already know/);
  assert.match(checkName('BOX', new Set(['BOX'])), /already taught/);
  assert.match(checkName('2FAST', new Set()), /letters/);
});

test('steps inside a new word remember where the word was used', () => {
  const src = 'TO SQ\n REPEAT 4 [ FD 10 RT 90 ]\nEND\nSQ RT 45';
  const r = trace(src);
  assert.equal(src.slice(r.steps[0].root.start, r.steps[0].root.end), 'SQ');
  assert.equal(src.slice(r.steps[8].root.start, r.steps[8].root.end), 'RT 45');
});
