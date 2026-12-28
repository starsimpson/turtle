// The program as blocks of instructions, for changing its shape by touch:
// moving steps about, putting a REPEAT round them (or taking it away),
// stretching a REPEAT to take in more, and teaching the computer a new word.
//
// Everything here works on the text and gives back new text, so the text
// stays the truth and every change is ordinary, readable Logo.

import { parse, isBuiltinWord } from './logo.js';

// Every statement, and the lists they sit in.
//   lists[0] is the main program; each REPEAT and each TO has its own list.
//   stmt: { id, start, end, kind: 'prim' | 'call' | 'repeat', list, index,
//           parent (id of the REPEAT it's inside, or null), inner (list id) }
export function statementTree(text) {
  let program;
  try { program = parse(text); } catch { return null; }
  const all = [];
  const lists = [];
  const owners = [{ kind: 'main' }]; // what each list belongs to
  const walk = (stmts, parent) => {
    const list = lists.length;
    lists.push([]);
    for (const st of stmts) {
      const loc = st.full || st.loc;
      const s = { id: all.length, start: loc.start, end: loc.end, kind: st.k, list, index: lists[list].length, parent };
      if (st.k === 'repeat') s.open = st.loc.end; // just after the [
      if (st.k === 'prim') s.op = st.op;
      if (st.k === 'call') s.name = st.name;
      all.push(s);
      lists[list].push(s);
      if (st.k === 'repeat') {
        owners.push({ kind: 'repeat', id: s.id, close: s.end - 1 });
        s.inner = walk(st.body, s.id);
      }
    }
    return list;
  };
  walk(program.body, null);
  for (const p of program.procs.values()) {
    owners.push({ kind: 'to', name: p.name, params: p.params, start: p.full.start, end: p.full.end, close: p.full.end - 3 });
    walk(p.body || [], null);
  }
  return { all, lists, owners };
}

// The statement a place in the text belongs to (the innermost one).
export function statementAt(tree, pos) {
  let best = null;
  for (const s of tree.all) {
    if (s.start <= pos && pos < s.end && (!best || s.end - s.start < best.end - best.start)) best = s;
  }
  return best;
}

// A pick is a run of neighbouring statements in one list: { list, from, to }.
// Turn a selection of text into a pick: the whole instructions it touches,
// widened (out of REPEATs if need be) until they sit side by side in one list.
// Returns null if the selection doesn't touch any instruction.
export function pickFromSelection(tree, text, start, end) {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start >= end) return null;
  let touching = tree.all.filter((s) => s.start < end && s.end > start);
  if (!touching.length) return null;
  // a REPEAT the selection sits wholly inside isn't what was chosen, unless
  // it's all there is (e.g. just the words REPEAT 2 were selected)
  const inside = touching.filter((s) => !(s.start <= start && s.end >= end));
  if (inside.length) touching = inside;
  else touching = [touching.reduce((a, b) => (b.end - b.start < a.end - a.start ? b : a))];
  const first = touching.reduce((a, b) => (b.start < a.start || (b.start === a.start && b.end > a.end) ? b : a));
  const last = touching.reduce((a, b) => (b.end > a.end || (b.end === a.end && b.start < a.start) ? b : a));
  const up = (s) => (s.parent === null ? null : tree.all[s.parent]);
  for (let a = first; a; a = up(a)) {
    for (let b = last; b; b = up(b)) {
      if (a.list === b.list) return { list: a.list, from: Math.min(a.index, b.index), to: Math.max(a.index, b.index) };
    }
  }
  return null;
}

export function pickRange(tree, pick) {
  const list = tree.lists[pick.list];
  return { start: list[pick.from].start, end: list[pick.to].end };
}

const lineIndent = (text, pos) => {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  return text.slice(lineStart).match(/^[ \t]*/)[0];
};

// Lines of a piece of text that starts part-way along a line indented by
// `indent`, with that indent taken off the later lines.
function bodyLines(piece, indent) {
  return piece.split('\n').map((l, i) => (i > 0 && l.startsWith(indent) ? l.slice(indent.length) : l));
}

// Put text[start, end) inside REPEAT count [ ... ].
// Returns the new text and where the count is, so it can be changed next.
export function wrapInRepeat(text, start, end, count = 4) {
  const piece = text.slice(start, end);
  const head = `REPEAT ${count} [`;
  const indent = lineIndent(text, start);
  let wrapped;
  const oneLine = piece.split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
  if (!piece.includes(';') && oneLine.length <= 48) {
    wrapped = `${head} ${oneLine} ]`;
  } else {
    const lines = bodyLines(piece, indent).map((l) => (l.trim() ? `${indent}  ${l}` : ''));
    wrapped = `${head}\n${lines.join('\n')}\n${indent}]`;
  }
  const countStart = start + 'REPEAT '.length;
  return {
    text: text.slice(0, start) + wrapped + text.slice(end),
    count: { start: countStart, end: countStart + String(count).length },
  };
}

// Teach a new word made of text[start, end): the instructions move into
// TO NAME ... END at the top of the program, and NAME takes their place.
export function teachWord(text, start, end, name) {
  const indent = lineIndent(text, start);
  const lines = bodyLines(text.slice(start, end), indent).map((l) => (l.trim() ? `  ${l}` : ''));
  const def = `TO ${name}\n${lines.join('\n')}\nEND\n`;
  const rest = text.slice(0, start) + name + text.slice(end);
  return def + '\n' + rest;
}

// The new words a program teaches, in order: [{ name, params }].
export function taughtWords(text) {
  try {
    return [...parse(text).procs.values()].map((p) => ({ name: p.name, params: p.params }));
  } catch {
    const out = [];
    for (const m of text.matchAll(/^[ \t]*to[ \t]+([a-z][\w.?]*)((?:[ \t]+:\w+)*)/gim)) {
      out.push({ name: m[1].toUpperCase(), params: (m[2].match(/:\w+/g) || []).map((v) => v.slice(1)) });
    }
    return out;
  }
}

// A name for a new word: letters (then letters or digits), and not a word
// the computer already knows. Returns an error message, or null if it's fine.
export function checkName(name, taken) {
  if (!name) return 'Type a name for the new word.';
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return 'A name is letters, like ZIGZAG (numbers can come after).';
  if (isBuiltinWord(name)) return `I already know ${name}. Pick a different name.`;
  if (taken.has(name)) return `You already taught me ${name}. Pick a different name.`;
  return null;
}

// ---------------------------------------------------------------------------
// Moving cards about. Each step is a card, and each card is a line, so the
// program is first tidied to one step a line; then changing its shape is
// just moving lines.

const INDENT = '  ';

// One step on each line, with REPEATs and new words indented inside.
// Returns null if the program has a mistake in it.
export function tidy(text) {
  const tree = statementTree(text);
  if (!tree) return null;
  const starts = [
    ...tree.all.map((s) => s.start),
    ...tree.owners.slice(1).map((o) => o.close),
    ...tree.owners.filter((o) => o.kind === 'to').map((o) => o.start),
  ].sort((a, b) => b - a);
  let out = text;
  for (const at of starts) {
    const lineStart = out.lastIndexOf('\n', at - 1) + 1;
    const before = out.slice(lineStart, at);
    if (before.trim()) out = `${out.slice(0, lineStart)}${before.trimEnd()}\n${out.slice(at)}`;
  }
  return reindent(out);
}

function reindent(text) {
  const tree = statementTree(text);
  if (!tree) return null;
  const insides = tree.owners.slice(1).map((o) => ({
    from: o.kind === 'repeat' ? tree.all[o.id].open : o.start + 1,
    to: o.close,
  }));
  let pos = 0;
  return text.split('\n').map((line) => {
    const at = pos + line.length - line.trimStart().length;
    pos += line.length + 1;
    if (!line.trim()) return '';
    return INDENT.repeat(insides.filter((r) => r.from <= at && at < r.to).length) + line.trim();
  }).join('\n');
}

const lineAt = (text, pos) => text.slice(0, pos).split('\n').length - 1;

// The lines a statement takes up: [first, last].
const linesOf = (text, s) => [lineAt(text, s.start), lineAt(text, s.end - 1)];

// Put lines back together. Returns { text, start }, where start is the place
// of the statement that begins on line `line`; or null if that isn't a program.
function rejoin(lines, line) {
  const text = reindent(lines.join('\n'));
  if (text === null) return null;
  const all = text.split('\n');
  const before = all.slice(0, line).reduce((n, l) => n + l.length + 1, 0);
  return { text, start: before + (all[line] ?? '').search(/\S|$/) };
}

// Move a statement to just before place `index` of list `list` (or to the
// end of it). Statements keep their ids when a program is tidied, so ids and
// lists here are the ones from statementTree(text).
export function moveStatement(text, id, list, index) {
  const t = tidy(text);
  if (t === null) return null;
  const tree = statementTree(t);
  const s = tree.all[id];
  const to = tree.lists[list];
  if (!s || !to) return null;
  const [a, b] = linesOf(t, s);
  let at;
  if (index < to.length) at = linesOf(t, to[index])[0];
  else if (list > 0) at = lineAt(t, tree.owners[list].close);
  else at = to.length ? linesOf(t, to[to.length - 1])[1] + 1 : t.split('\n').length;
  if (at > a && at <= b) return null; // inside itself
  const lines = t.split('\n');
  const piece = lines.splice(a, b - a + 1);
  if (at > b) at -= piece.length;
  lines.splice(at, 0, ...piece);
  return rejoin(lines, at);
}

export function removeStatement(text, id) {
  const t = tidy(text);
  if (t === null) return null;
  const [a, b] = linesOf(t, statementTree(t).all[id]);
  const lines = t.split('\n');
  lines.splice(a, b - a + 1);
  return rejoin(lines, a);
}

// Put a bracket round one statement: REPEAT count [ it ].
export function repeatStatement(text, id, count = 2) {
  const t = tidy(text);
  if (t === null) return null;
  const [a, b] = linesOf(t, statementTree(t).all[id]);
  const lines = t.split('\n');
  lines.splice(b + 1, 0, ']');
  lines.splice(a, 0, `REPEAT ${count} [`);
  return rejoin(lines, a);
}

// Take the bracket away, keeping what was in it.
export function unbracket(text, id) {
  const t = tidy(text);
  if (t === null) return null;
  const [a, b] = linesOf(t, statementTree(t).all[id]);
  const lines = t.split('\n');
  lines.splice(b, 1);
  lines.splice(a, 1);
  return rejoin(lines, a);
}

// Pull one edge of a REPEAT past one card: 'top' or 'bottom', taking a card
// in (by = 1) or letting one go (by = -1). null when there's nothing there
// to take, or only one card left inside.
export function stretchRepeat(text, id, edge, by) {
  const t = tidy(text);
  if (t === null) return null;
  const tree = statementTree(t);
  const rep = tree.all[id];
  const inside = tree.lists[rep.inner];
  const beside = tree.lists[rep.list];
  if (by < 0 && inside.length < 2) return null;
  const top = edge === 'top';
  const past = by > 0
    ? beside[rep.index + (top ? -1 : 1)]
    : inside[top ? 0 : inside.length - 1];
  if (!past) return null;
  const [a, b] = linesOf(t, rep);
  const [c, d] = linesOf(t, past);
  const lines = t.split('\n');
  const [bracket] = lines.splice(top ? a : b, 1);
  let at;
  if (top) at = by > 0 ? c : d; // d + 1, less the line just taken out
  else at = by > 0 ? d : c;
  lines.splice(at, 0, bracket);
  return rejoin(lines, top ? at : a);
}

// How many times the REPEAT at `start` goes round, if it's a plain number.
export function repeatCount(text, start) {
  const m = text.slice(start).match(/^REPEAT\s+(\d+)\s*\[/i);
  return m ? Number(m[1]) : null;
}

export function setRepeatCount(text, start, n) {
  const m = text.slice(start).match(/^(REPEAT\s+)(\d+)/i);
  if (!m) return text;
  const a = start + m[1].length;
  return text.slice(0, a) + String(n) + text.slice(a + m[2].length);
}
