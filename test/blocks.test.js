import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statementTree, pickRange, wrapInRepeat, teachWord, taughtWords, pickFromSelection, checkName,
  tidy, moveStatement, removeStatement, repeatStatement, unbracket, stretchRepeat, repeatCount, setRepeatCount } from '../src/blocks.js';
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
  const src = 'TO SQ\n REPEAT 4 [ FD 10 RT 90 ]\nEND\nREPEAT 2 [ SQ RT 45 ]';
  const r = trace(src);
  assert.equal(r.steps[0].via.start, src.lastIndexOf('SQ'));
  assert.equal(r.steps[0].via.up, null);
  assert.equal(r.steps[8].via, null);
  const spiral = 'TO S :N\nFD :N\nS :N + 1\nEND\nS 1';
  const s = trace(spiral, { maxSteps: 50 }).steps[40];
  assert.equal(s.via.up.start, spiral.lastIndexOf('S 1')); // endless words don't build up
  assert.equal(s.via.up.up, null);
});

test('tidying puts one step on each line and keeps the picture', () => {
  const src = 'TO SQ :S REPEAT 4 [ FD :S RT 90 ] END\nSQ 10 FD 5 ; go\nREPEAT 2 [ SQ 5 REPEAT 3 [ RT 9 ] ]';
  const out = tidy(src);
  assert.equal(out, 'TO SQ :S\n  REPEAT 4 [\n    FD :S\n    RT 90\n  ]\nEND\nSQ 10\nFD 5 ; go\nREPEAT 2 [\n  SQ 5\n  REPEAT 3 [\n    RT 9\n  ]\n]');
  assert.equal(tidy(out), out);
  assert.deepEqual(trace(out).segments.map((s) => s.x2), trace(src).segments.map((s) => s.x2));
  assert.equal(tidy('FD ['), null);
});

const id = (src, piece) => statementTree(src).all.find((s) => src.slice(s.start).startsWith(piece)).id;

test('moving a card: along, into a REPEAT, out again, and not into itself', () => {
  const src = 'FD 1\nFD 2\nREPEAT 2 [ FD 3 ]\n';
  assert.equal(moveStatement(src, 0, 0, 2).text, 'FD 2\nFD 1\nREPEAT 2 [\n  FD 3\n]\n');
  assert.equal(moveStatement(src, 0, 0, 3).text, 'FD 2\nREPEAT 2 [\n  FD 3\n]\nFD 1\n');
  const inn = moveStatement(src, 0, 1, 1);
  assert.equal(inn.text, 'FD 2\nREPEAT 2 [\n  FD 3\n  FD 1\n]\n');
  assert.equal(inn.text.slice(inn.start), 'FD 1\n]\n');
  const out = moveStatement(src, id(src, 'FD 3'), 0, 0);
  assert.equal(out.text, 'FD 3\nFD 1\nFD 2\nREPEAT 2 [\n]\n');
  assert.equal(moveStatement(out.text, 0, 1, 0).text, 'FD 1\nFD 2\nREPEAT 2 [\n  FD 3\n]\n');
  assert.equal(moveStatement(src, id(src, 'REPEAT'), 1, 0), null);
});

test('taking a card away, and taking just the bracket away', () => {
  const src = 'FD 1\nREPEAT 2 [ FD 3 RT 4 ]\nFD 5\n';
  assert.equal(removeStatement(src, 0).text, 'REPEAT 2 [\n  FD 3\n  RT 4\n]\nFD 5\n');
  assert.equal(removeStatement(src, 1).text, 'FD 1\nFD 5\n');
  assert.equal(unbracket(src, 1).text, 'FD 1\nFD 3\nRT 4\nFD 5\n');
});

test('a REPEAT bracket goes round one card and stretches from either edge', () => {
  let r = repeatStatement('FD 1\nRT 2\nFD 3\n', 1, 4);
  assert.equal(r.text, 'FD 1\nREPEAT 4 [\n  RT 2\n]\nFD 3\n');
  const pull = (edge, by) => stretchRepeat(r.text, id(r.text, 'REPEAT'), edge, by);
  assert.equal(pull('top', -1), null); // one card has to stay
  r = pull('top', 1);
  assert.equal(r.text, 'REPEAT 4 [\n  FD 1\n  RT 2\n]\nFD 3\n');
  assert.equal(pull('top', 1), null); // nothing more up there
  r = pull('bottom', 1);
  assert.equal(r.text, 'REPEAT 4 [\n  FD 1\n  RT 2\n  FD 3\n]\n');
  r = pull('bottom', -1);
  assert.equal(r.text, 'REPEAT 4 [\n  FD 1\n  RT 2\n]\nFD 3\n');
  r = pull('top', -1);
  assert.equal(r.text, 'FD 1\nREPEAT 4 [\n  RT 2\n]\nFD 3\n');
  assert.equal(r.start, 5);
  assert.equal(repeatCount(setRepeatCount(r.text, 5, 12), 5), 12);
});

test('stretching takes in a whole REPEAT, and never swallows a TO', () => {
  const src = 'REPEAT 2 [ FD 1 ]\nRT 5\n';
  const r = stretchRepeat(repeatStatement(src, 2, 6).text, 2, 'top', 1);
  assert.equal(r.text, 'REPEAT 6 [\n  REPEAT 2 [\n    FD 1\n  ]\n  RT 5\n]\n');
  const to = 'FD 1\nTO A\n  FD 9\nEND\nREPEAT 2 [\n  A\n]\n';
  assert.equal(stretchRepeat(to, id(to, 'REPEAT'), 'top', 1), null);
});
