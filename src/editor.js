// The program, shown two ways over the same text:
//
//  - Words view (the usual one): the program as readable words, where every
//    number and colour can be tapped to change it with an instrument, and
//    the instruction that's running is highlighted. No typing needed.
//  - Typing view: a plain text box, for grown-ups or a hardware keyboard.
//
// The text is always the truth. Instruments change it by replacing a span.

import { tokenize, parse, isBuiltinWord } from './logo.js';
import { COLORS, hslString } from './geometry.js';

const TURN_WORDS = { RIGHT: 1, RT: 1, LEFT: -1, LT: -1 };
const MOVE_WORDS = new Set(['FORWARD', 'FD', 'BACK', 'BK']);
const COLOR_WORDS = new Set(['SETPENCOLOR', 'SETPC']);
const SIZE_WORDS = new Set(['SETPENSIZE', 'SETPS']);
const OPS = new Set(['+', '-', '*', '/']);

// Find the things in the program that can be tapped and changed.
// Each target: { start, end, kind, ... } with kind one of
//   'distance' (FORWARD 50)   'angle' (RIGHT 90, with the word, so it can
//   flip to LEFT)   'count' (REPEAT 4)   'size'   'color'   'number'
export function findTargets(tokens) {
  const targets = [];
  const isLiteralArg = (i) => {
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    return prev && prev.type === 'word' && !(next && OPS.has(next.type));
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const prev = tokens[i - 1];

    // HSL h s l: the whole colour is one target
    if (t.type === 'word' && t.name === 'HSL') {
      const nums = tokens.slice(i + 1, i + 4);
      if (nums.length === 3 && nums.every((n) => n.type === 'number') && !(tokens[i + 4] && OPS.has(tokens[i + 4].type))) {
        targets.push({ start: t.start, end: nums[2].end, kind: 'color', value: { hsl: nums.map((n) => n.value) } });
        i += 3;
        continue;
      }
    }
    // SETPENCOLOR red
    if ((t.type === 'word' || t.type === 'quoted') && prev && prev.type === 'word' && COLOR_WORDS.has(prev.name)
      && !isBuiltinWord(t.name) && COLORS[t.name.toLowerCase()]) {
      targets.push({ start: t.start, end: t.end, kind: 'color', value: { name: t.name.toLowerCase() } });
      continue;
    }
    if (t.type !== 'number') continue;

    if (isLiteralArg(i)) {
      if (MOVE_WORDS.has(prev.name)) {
        targets.push({ start: t.start, end: t.end, kind: 'distance', value: t.value });
        continue;
      }
      if (prev.name in TURN_WORDS) {
        targets.push({
          start: prev.start, end: t.end, kind: 'angle',
          value: TURN_WORDS[prev.name] * t.value,
          word: prev.text, gap: null, numStart: t.start,
        });
        continue;
      }
      if (prev.name === 'REPEAT') {
        targets.push({ start: t.start, end: t.end, kind: 'count', value: t.value });
        continue;
      }
      if (SIZE_WORDS.has(prev.name)) {
        targets.push({ start: t.start, end: t.end, kind: 'size', value: t.value });
        continue;
      }
      if (COLOR_WORDS.has(prev.name)) {
        const h = ((t.value % 360) + 360) % 360;
        targets.push({ start: t.start, end: t.end, kind: 'color', value: { hsl: [h, 80, 50] }, bareHue: true });
        continue;
      }
    }
    targets.push({ start: t.start, end: t.end, kind: 'number', value: t.value, integer: Number.isInteger(t.value) });
  }
  return targets;
}

// The place in the text of every instruction that does something
// (FORWARD 50, RIGHT 90, PENUP...), wherever it is: inside REPEATs and
// inside new words too.
export function findInstructions(text) {
  let program;
  try { program = parse(text); } catch { return []; }
  const out = [];
  const walk = (stmts) => {
    for (const st of stmts) {
      if (st.k === 'prim') out.push({ start: st.loc.start, end: st.loc.end });
      else if (st.k === 'repeat') walk(st.body);
    }
  };
  walk(program.body);
  for (const p of program.procs.values()) walk(p.body || []);
  return out.sort((a, b) => a.start - b.start);
}

// Write a new value for a target in the program's own style.
export function targetText(target, value, original) {
  switch (target.kind) {
    case 'angle': {
      const w = target.word;
      const upper = w === w.toUpperCase();
      const short = w.length === 2;
      let word = value < 0 ? (short ? 'LT' : 'LEFT') : (short ? 'RT' : 'RIGHT');
      if (!upper) word = word.toLowerCase();
      const gap = original.slice(target.start + w.length, target.numStart);
      return word + gap + fmt(Math.abs(value));
    }
    case 'color':
      return value.name ? value.name : `HSL ${value.hsl.map(fmt).join(' ')}`;
    default:
      return fmt(value);
  }
}

const fmt = (n) => String(Math.round(n * 10) / 10);

export class Editor {
  constructor({ words, textarea, onTap = () => {}, onType = () => {}, onFocus = () => {}, onPick = () => {} }) {
    this.words = words;
    this.ta = textarea;
    this.text = '';
    this.marks = { run: null, error: null };
    this.selected = null; // start of the target being changed
    this.focus = null; // start of the instruction being looked at
    this.picking = null; // { tree, pick } while choosing instructions
    this.onTap = onTap;
    this.typing = false;
    this.renderQueued = false;

    this.ta.addEventListener('input', () => {
      this.text = this.ta.value;
      this.marks.error = null;
      onType(this.text);
    });

    words.addEventListener('click', (e) => {
      // the end of pressing and dragging to select text isn't a tap
      if (!document.getSelection()?.isCollapsed) return;
      if (this.picking) {
        const el = e.target.closest('[data-s]');
        if (el) onPick(this.picking.tree.all[Number(el.dataset.s)]);
        return;
      }
      const b = e.target.closest('[data-target]');
      const ins = e.target.closest('[data-instr]');
      const instr = ins ? this.instructions[Number(ins.dataset.instr)] : null;
      if (b) {
        const t = this.targets[Number(b.dataset.target)];
        if (t) onTap(t, instr);
        return;
      }
      onFocus(instr);
    });
  }

  get value() { return this.text; }

  set value(v) {
    this.text = v;
    if (this.typing) this.ta.value = v;
    this.marks = { run: null, error: null };
    this.render();
  }

  // Replace part of the text (used by instruments). Returns the new end.
  replace(start, end, str) {
    this.text = this.text.slice(0, start) + str + this.text.slice(end);
    this.marks.error = null;
    this.render();
    return start + str.length;
  }

  appendLine(line) {
    let v = this.text;
    if (v.length && !v.endsWith('\n')) v += '\n';
    const start = v.length;
    this.text = v + line + '\n';
    if (this.typing) this.ta.value = this.text;
    this.marks.error = null;
    this.render();
    this.words.scrollTop = this.words.scrollHeight;
    return start;
  }

  setTyping(on) {
    this.typing = on;
    this.ta.hidden = !on;
    this.words.hidden = on;
    if (on) {
      this.ta.value = this.text;
      this.ta.focus();
    } else {
      this.render();
    }
  }

  select(start) {
    this.selected = start;
    this.render();
  }

  setFocus(start) {
    if (this.focus === start) return;
    this.focus = start;
    this.render();
    if (start !== null) this.reveal('.focus');
  }

  // Choosing instructions (to repeat, or to make a new word from).
  // tree comes from blocks.statementTree; null ends choosing.
  setPicking(tree, pick) {
    this.picking = tree ? { tree, pick } : null;
    this.render();
    if (tree) this.reveal('.picked');
  }

  setRunMark(loc) {
    this.marks.run = loc;
    this.queueRender(!!loc);
  }

  setErrorMark(loc) {
    this.marks.error = loc;
    this.render();
    if (loc) this.reveal('.err');
  }

  queueRender(reveal) {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.render();
      if (reveal) this.reveal('.run');
    });
  }

  render() {
    if (this.typing) return;
    this.words.classList.toggle('picking', !!this.picking);
    if (this.picking) { this.renderPicking(); return; }
    const text = this.text;
    let tokens = [];
    try { tokens = tokenize(text); } catch { tokens = []; }
    this.targets = findTargets(tokens);
    this.instructions = findInstructions(text);

    // Cut the text at every place something starts or stops. Targets always
    // sit inside one instruction (or outside all of them), so the buttons
    // nest neatly inside the instruction spans.
    const cuts = new Set([0, text.length]);
    const ranges = [this.marks.run, this.marks.error].filter(Boolean);
    for (const r of ranges) { cuts.add(clamp(r.start, text)); cuts.add(clamp(r.end, text)); }
    for (const t of this.targets) { cuts.add(t.start); cuts.add(t.end); }
    for (const t of this.instructions) { cuts.add(t.start); cuts.add(t.end); }
    const points = [...cuts].sort((a, b) => a - b);

    let html = '';
    let openT = -1; // target button that's open
    let openI = -1; // instruction span that's open
    for (let k = 0; k < points.length - 1; k++) {
      const a = points[k];
      const b = points[k + 1];
      const ti = this.targets.findIndex((t) => t.start <= a && t.end >= b);
      const ii = this.instructions.findIndex((t) => t.start <= a && t.end >= b);
      if (openT !== -1 && ti !== openT) { html += '</button>'; openT = -1; }
      if (openI !== -1 && ii !== openI) { html += '</span>'; openI = -1; }
      if (ii !== -1 && openI === -1) {
        const focused = this.instructions[ii].start === this.focus ? ' focus' : '';
        html += `<span class="instr${focused}" data-instr="${ii}">`;
        openI = ii;
      }
      if (ti !== -1 && openT === -1) {
        const t = this.targets[ti];
        const cls = ['tap', t.kind, this.selected === t.start ? 'selected' : ''].join(' ');
        html += `<button type="button" class="${cls}" data-target="${ti}">`;
        if (t.kind === 'color') html += `<i class="swatch" style="background:${swatch(t)}"></i>`;
        openT = ti;
      }
      const classes = [];
      if (inRange(this.marks.run, a, b)) classes.push('run');
      if (inRange(this.marks.error, a, b)) classes.push('err');
      const piece = escape(text.slice(a, b));
      html += classes.length ? `<span class="${classes.join(' ')}">${piece}</span>` : piece;
    }
    if (openT !== -1) html += '</button>';
    if (openI !== -1) html += '</span>';
    this.words.innerHTML = html + '\n';
    this.words.classList.toggle('empty', !text.trim());
  }

  // While choosing: every statement (REPEATs and new words too) is a
  // tappable block, and the chosen ones are marked.
  renderPicking() {
    const text = this.text;
    const { tree, pick } = this.picking;
    const sorted = [...tree.all].sort((a, b) => a.start - b.start || b.end - a.end);
    const stack = [];
    let html = '';
    let pos = 0;
    const closeUntil = (p) => {
      while (stack.length && stack[stack.length - 1].end <= p) {
        const s = stack.pop();
        html += escape(text.slice(pos, s.end)) + '</span>';
        pos = s.end;
      }
    };
    for (const s of sorted) {
      closeUntil(s.start);
      html += escape(text.slice(pos, s.start));
      pos = s.start;
      const picked = pick && s.list === pick.list && s.index >= pick.from && s.index <= pick.to;
      html += `<span class="stmt${picked ? ' picked' : ''}" data-s="${s.id}">`;
      stack.push(s);
    }
    closeUntil(Infinity);
    html += escape(text.slice(pos));
    this.words.innerHTML = html + '\n';
  }

  reveal(selector) {
    const el = this.words.querySelector(selector);
    if (!el) return;
    const box = this.words.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < box.top + 8 || r.bottom > box.bottom - 8) {
      this.words.scrollTop += r.top - box.top - box.height / 3;
    }
  }
}

function swatch(t) {
  if (t.value.name) return COLORS[t.value.name];
  return hslString(...t.value.hsl);
}

const clamp = (n, text) => Math.max(0, Math.min(text.length, n));
const inRange = (r, a, b) => r && r.start <= a && r.end >= b && r.end > r.start;

function escape(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

