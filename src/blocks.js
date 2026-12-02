// The program as blocks of instructions, for changing its shape by touch:
// picking some instructions, wrapping them in a REPEAT (or taking a REPEAT
// away), and teaching the computer a new word made of them.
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
  const walk = (stmts, parent) => {
    const list = lists.length;
    lists.push([]);
    for (const st of stmts) {
      const loc = st.full || st.loc;
      const s = { id: all.length, start: loc.start, end: loc.end, kind: st.k, list, index: lists[list].length, parent };
      if (st.k === 'repeat') s.open = st.loc.end; // just after the [
      if (st.k === 'call') s.name = st.name;
      all.push(s);
      lists[list].push(s);
      if (st.k === 'repeat') s.inner = walk(st.body, s.id);
    }
    return list;
  };
  walk(program.body, null);
  for (const p of program.procs.values()) walk(p.body || [], null);
  return { all, lists };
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
// Tapping a statement changes it: outside it grows to reach it, at either
// end it lets that one go, in the middle it starts again from there.
export function updatePick(tree, pick, stmt) {
  if (!pick) return { list: stmt.list, from: stmt.index, to: stmt.index };
  let s = stmt;
  while (s && s.list !== pick.list) s = s.parent === null ? null : tree.all[s.parent];
  if (!s) return { list: stmt.list, from: stmt.index, to: stmt.index };
  const i = s.index;
  if (i < pick.from) return { ...pick, from: i };
  if (i > pick.to) return { ...pick, to: i };
  if (pick.from === pick.to) return pick;
  if (i === pick.from) return { ...pick, from: i + 1 };
  if (i === pick.to) return { ...pick, to: i - 1 };
  return { ...pick, from: i, to: i };
}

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

// Take a REPEAT away, leaving what was inside it to happen once.
export function unwrapRepeat(text, stmt) {
  const inner = text.slice(stmt.open, stmt.end - 1);
  let out;
  if (!inner.includes('\n')) {
    out = inner.trim();
  } else {
    const indent = lineIndent(text, stmt.start);
    const lines = inner.split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    out = lines.map((l) => (l.startsWith(indent + '  ') ? indent + l.slice(indent.length + 2) : l))
      .join('\n').replace(/^[ \t]+/, '');
  }
  return text.slice(0, stmt.start) + out + text.slice(stmt.end);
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
