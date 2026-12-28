// The program as cards: one card for each step, with a picture, the word and
// its number. A REPEAT is a bracket round some cards, with an edge at the top
// and bottom to pull. The cards are drawn from the text, and everything done
// to them is handed back to change the text.

import { COLORS, hslString } from './geometry.js';
import { TurnIcon } from './instruments.js';
import { repeatCount } from './blocks.js';
import { icon } from './icons.js';

export const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const swatchOf = (t) => (t.value.name ? COLORS[t.value.name] : hslString(...t.value.hsl));

// opts: { focus, selected, picked: Set of ids, showing: where a new word
// being shown begins, or null }
export function cardsHTML(text, tree, targets, { focus = null, selected = null, picked = new Set(), showing = null, newName = null, naming = false } = {}) {
  const comments = [...text.matchAll(/;.*$/gm)].map((m) => ({ start: m.index, text: m[0].slice(1).trim() }));
  const notesBefore = (pos) => {
    let out = '';
    while (comments.length && comments[0].start < pos) out += `<div class="card-note">${escape(comments.shift().text)}</div>`;
    return out;
  };

  // the words of an instruction, with its numbers as buttons
  const say = (a, b) => {
    let html = '';
    let pos = a;
    const words = (s) => (s.trim() ? `<span class="w">${escape(s.trim())}</span>` : '');
    targets.forEach((t, i) => {
      if (t.start < a || t.end > b) return;
      const from = t.kind === 'angle' ? t.numStart : t.start;
      html += words(text.slice(pos, from));
      const shown = t.kind === 'color'
        ? `<i class="swatch" style="background:${swatchOf(t)}"></i>${t.value.name ?? ''}`
        : escape(text.slice(from, t.end));
      html += `<button type="button" class="chip ${t.kind}${selected === t.start ? ' selected' : ''}" data-target="${i}">${shown}</button>`;
      pos = t.end;
    });
    return html + words(text.slice(pos, b));
  };

  const picture = (s) => {
    const own = targets.find((t) => t.start >= s.start && t.end <= s.end);
    switch (s.op) {
      case 'FORWARD': return icon('up');
      case 'BACK': return icon('down');
      case 'LEFT': return `<i class="turn" data-sign="-1" data-at="${s.start}"></i>`;
      case 'RIGHT': return `<i class="turn" data-sign="1" data-at="${s.start}"></i>`;
      case 'PENDOWN': return icon('pen');
      case 'PENUP': return icon('penoff');
      case 'SETPENCOLOR': return own ? `<i class="dot" style="background:${swatchOf(own)}"></i>` : icon('palette');
      case 'SETPENSIZE': return `<i class="thick" style="height:${Math.min(26, Math.max(1, own?.value ?? 3))}px"></i>`;
      case 'HOME': return icon('home');
      case 'CLEARSCREEN': return '🧽';
      default: return s.kind === 'call' ? icon('book') : '🐢';
    }
  };

  const card = (s) => {
    const cls = ['step-card', s.kind === 'call' ? 'is-word' : `is-${(s.op || '').toLowerCase()}`];
    if (focus === s.start) cls.push('focus');
    if (picked.has(s.id)) cls.push('picked');
    if (showing !== null && s.start < showing) cls.push('away');
    return `<div class="${cls.join(' ')}" role="button" tabindex="0" data-id="${s.id}" data-start="${s.start}" data-end="${s.end}">`
      + `<span class="pic" aria-hidden="true">${picture(s)}</span><span class="say">${say(s.start, s.end)}</span>${focus === s.start ? takeAway('Take this card away') : ''}</div>`;
  };

  const takeAway = (what) => `<button type="button" class="take" data-act="take" title="${what}" aria-label="${what}">${icon('cross')}</button>`;

  const repeat = (s) => {
    const n = repeatCount(text, s.start);
    const cls = ['rep'];
    if (focus === s.start) cls.push('focus');
    if (picked.has(s.id)) cls.push('picked');
    if (showing !== null && s.start < showing) cls.push('away');
    const step = (act, sign, title, off) => (n === null ? '' : `<button type="button" class="step" data-act="${act}" title="${title}" aria-label="${title}"${off ? ' disabled' : ''}>${sign}</button>`);
    const edge = (side, title) => `<button type="button" class="edge ${side}" data-edge="${side}" title="${title}" aria-label="${title}"><i></i></button>`;
    const head = say(s.start, s.open - 1);
    const at = head.indexOf('<button');
    const word = at < 0 ? head : head.slice(0, at);
    const count = at < 0 ? '' : head.slice(at);
    return `<div class="${cls.join(' ')}" data-id="${s.id}" data-start="${s.start}" data-end="${s.end}">`
      + edge('top', 'Pull up to take in the card above')
      + `<div class="step-card rep-head" role="button" tabindex="0"><span class="pic" aria-hidden="true">${icon('repeat')}</span><span class="say">${word}${step('less', '−', 'Fewer times', n <= 1)}${count}${step('more', '+', 'More times', n >= 99)}</span>${focus === s.start ? takeAway('Take the REPEAT away, keep its cards') : ''}</div>`
      + list(s.inner, s.end - 1)
      + edge('bottom', 'Pull down to take in the next card')
      + '</div>';
  };

  const list = (n, close) => {
    const inside = tree.lists[n].map((s) => notesBefore(s.start) + (s.kind === 'repeat' ? repeat(s) : card(s))).join('');
    return `<div class="list" data-list="${n}">${inside}${notesBefore(close)}</div>`;
  };

  // the main program and the new words, in the order they're written
  const main = tree.lists[0].map((s) => ({ at: s.start, html: () => (s.kind === 'repeat' ? repeat(s) : card(s)) }));
  const defs = tree.owners.map((o, n) => ({ ...o, n })).filter((o) => o.kind === 'to').map((o) => ({
    at: o.start,
    html: () => `<div class="def${showing !== null ? ' away' : ''}"><div class="def-head"><span class="pic" aria-hidden="true">${icon('book')}</span><span class="w">TO</span> <b>${escape(o.name)}</b> ${o.params.map((p) => `<span class="w">:${escape(p)}</span>`).join(' ')}</div>${list(o.n, o.close)}</div>`,
  }));
  // A word being made looks like a finished one, with its name still to come.
  // It can be named before or after its cards are made.
  // newName: the name so far, or null; naming: it's being typed just now.
  const opening = '<div class="def showing"><div class="def-head">'
    + `<span class="pic" aria-hidden="true">${icon('book')}</span><span class="w">TO</span> <button type="button" class="chip new-name" data-word="rename" title="Name the new word">${escape(newName || '?')}</button>`
    + (naming ? '' : `<button type="button" class="take" data-word="stop" title="Stop: keep the cards, no new word" aria-label="Stop making a new word">${icon('cross')}</button>`)
    + '</div>';
  const closing = (empty) => (empty
    ? '<div class="slot">Press the arrow buttons. The cards go in here.</div></div>'
    : `${naming ? '' : '<button type="button" class="cmd name-it" data-word="name">' + (newName ? 'Done' : 'Name it') + '</button>'}</div>`);
  let html = '';
  let shown = false;
  for (const part of [...main, ...defs].sort((a, b) => a.at - b.at)) {
    html += notesBefore(part.at);
    if (showing !== null && !shown && part.at >= showing) { html += opening; shown = true; }
    html += part.html();
  }
  html += notesBefore(Infinity);
  if (showing !== null) html += (shown ? '' : opening) + closing(!shown);
  return `<div class="list main" data-list="0">${html}</div>`;
}

// The turn pictures curve the way they really do on the drawing.
// turns: Map from where the instruction is to { heading, amount }
export function drawTurns(root, turns) {
  for (const el of root.querySelectorAll('.turn')) {
    const { heading = 0, amount = 90 } = turns.get(Number(el.dataset.at)) || {};
    const sign = Number(el.dataset.sign) * (amount < 0 ? -1 : 1);
    if (!el.icon || el.icon.sign !== sign) {
      el.innerHTML = '';
      el.icon = new TurnIcon(el, sign);
    }
    el.icon.set(Math.abs(amount), heading);
  }
}

// ---------------------------------------------------------------------------
// Touching the cards. on: {
//   tap(id), number(targetIndex), act(name, id), away()
//   word('name', 'rename' or 'stop'): the buttons on a word being made
//   move(id, list, index), remove(id)
//   stretch(id, edge, by) → the REPEAT's id afterwards, or null if it can't
//   stretchStart(), busy() → true while cards can't be moved }
export function cardGestures(words, on) {
  const START = 7; // px of movement before it's a drag and not a tap
  let press = null;
  let ignoreClick = false;
  let frame = 0;

  const byId = (id) => words.querySelector(`[data-id="${id}"]`);
  const middle = (el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; };

  words.addEventListener('pointerdown', (e) => {
    if (press || !e.isPrimary || e.button > 0) return;
    ignoreClick = false;
    const el = e.target.closest('[data-id]');
    if (!el || el.closest('.away') || on.busy()) return;
    const edge = e.target.closest('.edge');
    if (!edge && e.target.closest('[data-act]')) return;
    press = { el, edge: edge && edge.dataset.edge, id: Number(el.dataset.id), x: e.clientX, y: e.clientY, pointer: e.pointerId, going: false };
  });

  // on the window, as a quick flick can leave the list straight away
  window.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.pointer) return;
    press.nowX = e.clientX;
    press.nowY = e.clientY;
    if (!press.going) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < START) return;
      if (on.busy()) { press = null; return; }
      press.going = true;
      // words stays put while the cards in it are redrawn
      words.setPointerCapture(press.pointer);
      if (press.edge) on.stretchStart(); else pickUp();
      frame = requestAnimationFrame(follow);
    }
    e.preventDefault();
    track();
  });

  const finish = (e) => {
    if (!press || e.pointerId !== press.pointer) return;
    const p = press;
    press = null;
    cancelAnimationFrame(frame);
    if (!p.going) return;
    ignoreClick = true; // the click that ends a drag, if there is one, comes at once
    setTimeout(() => { ignoreClick = false; }, 60);
    words.classList.remove('stretching');
    if (p.edge) return;
    p.ghost.remove();
    p.line.remove();
    p.el.classList.remove('lifted');
    words.classList.remove('carrying');
    if (e.type === 'pointercancel') return;
    if (p.off) on.remove(p.id);
    else if (p.drop) on.move(p.id, p.drop.list, p.drop.index);
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  function track() {
    if (press.edge) stretch(); else carry();
  }

  // keep going (and scroll) while the finger rests near the top or bottom
  function follow() {
    if (!press || !press.going) return;
    const box = words.getBoundingClientRect();
    const by = press.nowY < box.top + 36 ? -7 : press.nowY > box.bottom - 36 ? 7 : 0;
    if (by && !press.off) {
      const was = words.scrollTop;
      words.scrollTop += by;
      if (words.scrollTop !== was) track();
    }
    frame = requestAnimationFrame(follow);
  }

  function pickUp() {
    const r = press.el.getBoundingClientRect();
    const ghost = press.el.cloneNode(true);
    ghost.classList.add('carried');
    ghost.style.width = `${r.width}px`;
    document.body.appendChild(ghost);
    press.ghost = ghost;
    press.dx = press.x - r.left;
    press.dy = press.y - r.top;
    press.line = document.createElement('div');
    press.line.className = 'drop-line';
    words.appendChild(press.line);
    press.el.classList.add('lifted');
    words.classList.add('carrying');
  }

  function carry() {
    const { ghost, nowX: x, nowY: y } = press;
    ghost.style.transform = `translate(${x - press.dx}px, ${y - press.dy}px)`;
    const box = words.getBoundingClientRect();
    // off the side; where the list is against the edge of the screen, the edge counts
    const right = Math.min(box.right + 20, window.innerWidth - 12);
    press.off = x < box.left - 20 || x >= right || y < box.top - 50 || y > box.bottom + 50;
    ghost.classList.toggle('leaving', press.off);
    press.drop = press.off ? null : nearestGap(y - press.dy + Math.min(28, press.dy + 14));
    press.line.hidden = !press.drop;
    if (press.drop) {
      const d = press.drop;
      press.line.style.top = `${d.y - box.top + words.scrollTop - 3}px`;
      press.line.style.left = `${d.left - box.left}px`;
      press.line.style.width = `${d.width}px`;
    }
  }

  // Every place between cards: the closest one to y.
  function nearestGap(y) {
    let best = null;
    const offer = (at, list, index, r) => {
      const far = Math.abs(at - y);
      if (!best || far < best.far) best = { far, y: at, list, index, left: r.left, width: r.width };
    };
    for (const el of words.querySelectorAll('.list')) {
      if (press.el.contains(el) || el.closest('.away')) continue;
      const list = Number(el.dataset.list);
      const cards = [...el.querySelectorAll('[data-id]')].filter((c) => c.closest('.list') === el);
      const box = el.getBoundingClientRect();
      cards.forEach((c, i) => {
        if (c.classList.contains('away')) return;
        const r = c.getBoundingClientRect();
        offer(r.top - 3, list, i, r);
        offer(r.bottom + 3, list, i + 1, r);
      });
      if (!cards.length) offer((box.top + box.bottom) / 2, list, 0, box);
    }
    return best;
  }

  // Take in cards the edge has been pulled past, and let go of cards it's
  // been pushed back over.
  function stretch() {
    words.classList.add('stretching');
    const top = press.edge === 'top';
    for (let i = 0; i < 40; i++) {
      const rep = byId(press.id);
      if (!rep) return;
      const beside = top ? rep.previousElementSibling : rep.nextElementSibling;
      const cards = [...rep.querySelector('.list').children].filter((c) => c.dataset.id);
      const last = top ? cards[0] : cards[cards.length - 1];
      const past = (el) => (top ? press.nowY < middle(el) : press.nowY > middle(el));
      let by = 0;
      if (beside?.dataset.id && !beside.classList.contains('away') && past(beside)) by = 1;
      else if (cards.length > 1 && !past(last)) by = -1;
      const id = by ? on.stretch(press.id, press.edge, by) : null;
      if (id === null) return;
      press.id = id;
    }
  }

  words.addEventListener('click', (e) => {
    if (ignoreClick) { ignoreClick = false; return; }
    if (e.target.closest('.away')) return;
    const word = e.target.closest('[data-word]');
    if (word) { on.word(word.dataset.word); return; }
    const el = e.target.closest('[data-id]');
    const chip = e.target.closest('[data-target]');
    if (chip) { on.number(Number(chip.dataset.target), el && Number(el.dataset.start)); return; }
    if (!el) { on.away(); return; }
    const id = Number(el.dataset.id);
    const act = e.target.closest('[data-act]');
    if (act) { on.act(act.dataset.act, id); return; }
    const edge = e.target.closest('.edge');
    if (edge) { // a tap on an edge takes in one more card
      if (on.busy()) return;
      on.stretchStart();
      if (on.stretch(id, edge.dataset.edge, 1) === null) {
        edge.classList.add('no');
        setTimeout(() => edge.classList.remove('no'), 400);
      }
      return;
    }
    on.tap(id);
  });
  words.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.metaKey && !e.ctrlKey && e.target.matches('.step-card')) { e.preventDefault(); e.target.click(); }
  });
}
