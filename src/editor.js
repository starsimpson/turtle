// The program, shown two ways over the same text:
//
//  - Cards (the usual one): every step is a card to tap, drag and change,
//    and the one that's running is lit up. No typing needed. See cards.js.
//  - Typing view: a plain text box, for grown-ups or a hardware keyboard.
//
// The text is always the truth. Instruments change it by replacing a span.

import { tokenize, isBuiltinWord } from './logo.js';
import { COLORS } from './geometry.js';
import { statementTree, statementAt } from './blocks.js';
import { cardsHTML, drawTurns, cardGestures, escape } from './cards.js';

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
  // on: what to do when the cards are touched (see cardGestures)
  constructor({ words, textarea, on, onType = () => {} }) {
    this.words = words;
    this.ta = textarea;
    this.text = '';
    this.tree = null; // the program's statements, or null if it has a mistake
    this.targets = [];
    this.runAt = null; // start of the instruction that's running
    this.error = null; // place of a mistake
    this.selected = null; // start of the number being changed
    this.focus = null; // start of the card being looked at
    this.picked = new Set(); // ids of the cards becoming a new word
    this.showing = null; // where a new word being shown begins
    this.newName = null; // its name so far, if it has one
    this.naming = false; // its name is being typed
    this.turns = new Map(); // for the turn pictures
    this.typing = false;

    this.ta.addEventListener('input', () => {
      this.text = this.ta.value;
      this.error = null;
      onType(this.text);
    });
    cardGestures(words, on);
    // when every card fits, a finger can drag one any way; otherwise up and
    // down scrolls, unless it starts on the picture
    new ResizeObserver(() => this.fit()).observe(words);
  }

  get value() { return this.text; }

  set value(v) {
    this.text = v;
    if (this.typing) this.ta.value = v;
    this.runAt = null;
    this.error = null;
    this.render();
  }

  // Replace part of the text (used by instruments). Returns the new end.
  replace(start, end, str) {
    this.text = this.text.slice(0, start) + str + this.text.slice(end);
    this.error = null;
    this.render();
    return start + str.length;
  }

  appendLine(line) {
    let v = this.text;
    if (v.length && !v.endsWith('\n')) v += '\n';
    const start = v.length;
    this.text = v + line + '\n';
    if (this.typing) this.ta.value = this.text;
    this.error = null;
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

  // The cards chosen to be a new word (from blocks.pickRange), or null.
  setPicked(tree, pick) {
    this.picked = new Set(tree ? tree.lists[pick.list].slice(pick.from, pick.to + 1).map((s) => s.id) : []);
    this.render();
    if (tree) this.reveal('.picked');
  }

  // Someone is showing the computer a new word: cards from here on are in it.
  setShowing(start) {
    if (this.showing === start) return;
    this.showing = start;
    this.newName = null;
    this.naming = false;
    this.words.classList.remove('naming');
    this.render();
  }

  // The new word's name so far, or null, and whether it's being typed now.
  setNewName(name, naming) {
    if (this.newName === name && this.naming === naming) return;
    this.newName = name;
    this.naming = naming;
    this.words.classList.toggle('naming', naming);
    this.render();
    // up to the top, clear of the on-screen keyboard
    const el = naming && this.words.querySelector('.showing');
    if (el) this.words.scrollTop += el.getBoundingClientRect().top - this.words.getBoundingClientRect().top - 8;
  }

  setTurns(turns) {
    this.turns = turns;
    drawTurns(this.words, turns);
  }

  setRunMark(loc, follow = true) {
    this.runAt = loc ? loc.start : null;
    this.markRunning();
    if (loc && follow) this.reveal('.run');
  }

  markRunning() {
    this.words.querySelector('.run')?.classList.remove('run');
    if (this.runAt !== null) this.words.querySelector(`.step-card[data-start="${this.runAt}"]`)?.classList.add('run');
  }

  setErrorMark(loc) {
    this.error = loc;
    this.render();
    if (loc) this.reveal('.err');
  }

  card(start) { return this.words.querySelector(`[data-start="${start}"]`); }

  render() {
    if (this.typing) return;
    const { text, words } = this;
    this.tree = statementTree(text);
    words.classList.toggle('empty', !text.trim() && this.showing === null);
    words.classList.toggle('plain', !this.tree);
    if (!this.tree) {
      // a mistake: show the text as it is, with the spot marked
      this.targets = [];
      const { start, end } = this.error || { start: 0, end: 0 };
      words.innerHTML = `${escape(text.slice(0, start))}<span class="err">${escape(text.slice(start, end))}</span>${escape(text.slice(end))}\n`;
      return;
    }
    this.targets = findTargets(tokenize(text));
    const top = words.scrollTop;
    words.innerHTML = cardsHTML(text, this.tree, this.targets, this);
    words.scrollTop = top;
    drawTurns(words, this.turns);
    this.markRunning();
    if (this.error) {
      const s = statementAt(this.tree, this.error.start);
      const el = s && this.card(s.start);
      if (el) el.classList.add('err');
    }
    this.fit();
  }

  fit() {
    this.words.classList.toggle('fits', this.words.scrollHeight <= this.words.clientHeight + 1);
  }

  reveal(selector) {
    const el = this.words.querySelector(selector);
    if (!el) return;
    const box = this.words.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < box.top + 8 || (r.bottom > box.bottom - 8 && r.height < box.height)) {
      this.words.scrollTop += r.top - box.top - box.height / 3;
    }
  }
}
