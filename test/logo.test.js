import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, run, collect, LogoError, MAX_DEPTH } from '../src/logo.js';

const errorOf = (src) => {
  try {
    collect(src);
  } catch (e) {
    if (e instanceof LogoError) return e;
    throw e;
  }
  assert.fail(`expected an error for: ${src}`);
};

test('basic movement and abbreviations', () => {
  assert.deepEqual(collect('FORWARD 50 fd 10 BK 5 RT 90 lt 45'), [
    ['FORWARD', 50], ['FORWARD', 10], ['BACK', 5], ['RIGHT', 90], ['LEFT', 45],
  ]);
});

test('pen and screen commands', () => {
  assert.deepEqual(collect('PU PD CS HOME HT ST'), [
    ['PENUP'], ['PENDOWN'], ['CLEARSCREEN'], ['HOME'], ['HIDETURTLE'], ['SHOWTURTLE'],
  ]);
});

test('REPEAT with brackets across lines', () => {
  const out = collect('REPEAT 4 [\n  FORWARD 100\n  RIGHT 90\n]');
  assert.equal(out.length, 8);
  assert.deepEqual(out[0], ['FORWARD', 100]);
  assert.deepEqual(out[7], ['RIGHT', 90]);
});

test('nested REPEAT', () => {
  assert.equal(collect('REPEAT 3 [ REPEAT 2 [ FD 1 ] RT 1 ]').length, 9);
});

test('REPEAT 0 does nothing', () => {
  assert.deepEqual(collect('REPEAT 0 [ FD 1 ]'), []);
});

test('procedures can be defined after use', () => {
  const out = collect('SQUARE\nTO SQUARE\n  REPEAT 4 [ FD 100 RT 90 ]\nEND');
  assert.equal(out.length, 8);
});

test('procedures with inputs and arithmetic', () => {
  const out = collect('TO BOX :SIZE\n REPEAT 4 [ FD :SIZE * 2 RT 360 / 4 ]\nEND\nBOX 10');
  assert.deepEqual(out.slice(0, 2), [['FORWARD', 20], ['RIGHT', 90]]);
});

test('arithmetic precedence, parentheses and negatives', () => {
  assert.deepEqual(collect('FD 2 + 3 * 4 FD (2 + 3) * 4 FD -5 FD 10 - -5'), [
    ['FORWARD', 14], ['FORWARD', 20], ['FORWARD', -5], ['FORWARD', 15],
  ]);
});

test('procedures calling procedures with inputs (dynamic scope)', () => {
  const out = collect('TO A :N\n B\nEND\nTO B\n FD :N\nEND\nA 7');
  assert.deepEqual(out, [['FORWARD', 7]]);
});

test('SETPENCOLOR takes a bare or quoted color word', () => {
  assert.deepEqual(collect('SETPC red SETPENCOLOR "Blue SETPENSIZE 4'), [
    ['SETPENCOLOR', 'red'], ['SETPENCOLOR', 'blue'], ['SETPENSIZE', 4],
  ]);
});

test('RANDOM reports a whole number below its input', () => {
  const out = collect('FD RANDOM 10', { random: () => 0.99 });
  assert.deepEqual(out, [['FORWARD', 9]]);
});

test('comments are ignored', () => {
  assert.deepEqual(collect('FD 10 ; go forward\n; a whole line\nRT 5'), [['FORWARD', 10], ['RIGHT', 5]]);
});

test('tail recursion runs on and on without running out of room', () => {
  const out = collect('TO SPIRAL :S\n FD :S RT 90\n SPIRAL :S + 1\nEND\nSPIRAL 1', { limit: 5000 });
  assert.equal(out.length, 5000);
  assert.deepEqual(out[4998], ['FORWARD', 2500]);
});

test('non-tail recursion is stopped with a friendly message', () => {
  const e = errorOf('TO DEEP\n DEEP FD 1\nEND\nDEEP');
  assert.match(e.message, new RegExp(String(MAX_DEPTH)));
});

test('instructions carry their location in the source', () => {
  const src = 'FD 10\nREPEAT 2 [ RT 90 ]';
  const steps = [...run(parse(src))].filter((s) => s.op !== 'TICK');
  assert.equal(src.slice(steps[0].loc.start, steps[0].loc.end), 'FD 10');
  assert.equal(src.slice(steps[1].loc.start, steps[1].loc.end), 'RT 90');
  assert.equal(steps[1].loc.line, 2);
});

test('loops yield TICKs so empty loops can be stopped', () => {
  const gen = run(parse('REPEAT 1000000000 [ ]'));
  for (let i = 0; i < 10; i++) assert.equal(gen.next().value.op, 'TICK');
});

// --- Friendly errors -------------------------------------------------------

const errors = [
  ['FORWARD', /FORWARD needs a number/],
  ['fd', /FD needs a number/],
  ['FORWARD RIGHT 90', /FORWARD needs a number/],
  ['RUNWAY', /I don't know how to RUNWAY yet/],
  ['REPEAT 4 [ FD 10', /missing its closing \]/],
  ['REPEAT 4 FD 10', /REPEAT needs \[ \]/],
  ['REPEAT [ FD 10 ]', /REPEAT needs a number/],
  ['FD 10 ]', /doesn't have a \[/],
  ['50', /didn't say what to do with it/],
  ['TO SQUARE FD 10', /TO SQUARE needs an END/],
  ['END', /doesn't have a TO/],
  ['TO FORWARD END', /already know FORWARD/],
  ['TO A END TO A END', /already taught me A/],
  ['TO\nEND', /TO needs a name/],
  ['FD :SIZE', /:SIZE doesn't have a value/],
  ['FD 10 / 0', /divide by zero/],
  ['TO BOX :S FD :S END BOX', /BOX needs 1 number/],
  ['SETPC', /needs a color/],
  ['FD (10', /missing its closing \)/],
  ['FD 10 @', /don't know what "@" means/],
  ['RANDOM 5', /gives back a number/],
  ['REPEAT -1 [ FD 1 ]', /isn't below zero/],
];

for (const [src, pattern] of errors) {
  test(`error: ${JSON.stringify(src)}`, () => {
    const e = errorOf(src);
    assert.match(e.message, pattern);
    assert.ok(e.loc && e.loc.end > e.loc.start, 'error has a location');
  });
}

test('error location points at the unknown word', () => {
  const src = 'FD 10\nRT 90\nRUNWAY';
  const e = errorOf(src);
  assert.equal(src.slice(e.loc.start, e.loc.end), 'RUNWAY');
  assert.equal(e.loc.line, 3);
});
