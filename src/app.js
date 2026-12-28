// Wires the page together: pad, instruments, program, turtle, projects.
//
// The program text is the truth. The picture is worked out from it whenever
// it changes (geometry.trace), so it always matches the words. Run and Step
// replay it with the turtle moving, for watching it happen.

import { VirtualTurtle, CanvasView, COLORS } from './turtle.js';
import { Engine } from './engine.js';
import { Editor, targetText } from './editor.js';
import { trace, seededRandom, partial, stepsFrom, stateBefore, DEFAULT_SAT, DEFAULT_LIGHT } from './geometry.js';
import { AngleDial, Ruler, Stepper, ColorPicker, TurnIcon } from './instruments.js';
import * as projects from './projects.js';
import { parse } from './logo.js';
import * as blocks from './blocks.js';
import { icon, drawIcons } from './icons.js';
import { toSVG, toPNG, toCanvas, fileName, shareFiles } from './export.js';

const $ = (sel) => document.querySelector(sel);
drawIcons();

const view = new CanvasView($('#stage'));
const turtle = new VirtualTurtle(view);
const message = $('#message');

const editor = new Editor({
  words: $('#words'),
  textarea: $('#code'),
  on: {
    tap: tapCard,
    number: (i, start) => {
      const t = editor.targets[i];
      if (!t || engine.state !== 'idle' || picking) return;
      beginEdit(t);
      setFocus(start ?? null);
    },
    act: cardAct,
    word: (what) => { if (what === 'stop') { if (!picking) stopShowing(); } else afterPad(() => finishShowing(what === 'rename'))(); },
    away: () => { endEdit(); if (!picking) setFocus(null); },
    busy: () => engine.state !== 'idle' || !!picking,
    move: (id, list, index) => rearrange(blocks.moveStatement(editor.value, id, list, index), true),
    remove: (id) => rearrange(blocks.removeStatement(editor.value, id)),
    stretchStart: () => { endEdit(); resetLooking(); clearMessage(); remember(); },
    stretch: stretchRepeat,
  },
  onType: () => {
    if (focusStart !== null) setFocus(null);
    changed({ fromTyping: true });
  },
});

const engine = new Engine(turtle, {
  onState: updateButtons,
  onHighlight: (loc) => editor.setRunMark(loc, !playing), // a tapped card stays where it is
  onError: (e) => showError(e),
});

let project = null;
let seed = 1; // for RANDOM; Run picks a new one
let lastTrace = null; // the whole drawing, worked out from the program
let focusStart = null; // the instruction being looked at (where it starts in the text)
let timePos = null; // how many steps in we're looking, or null for the end
let editing = null; // { target } being changed with an instrument
let picking = null; // { start, end } of the steps while naming a new word
let showing = null; // { start, before, name } while a new word is being shown: where it starts, the text before it, and its name if it has one yet
let playing = false; // the turtle is acting out one card

// ---------------------------------------------------------------------------
// Messages

let errorTimer = null;

function clearMessage() {
  clearTimeout(errorTimer);
  message.textContent = '';
  message.className = 'message';
}

function showError({ message: text, loc }) {
  message.textContent = `🤔 ${text}`;
  message.className = 'message error';
  editor.setErrorMark(loc);
}

function showNote(text) {
  message.textContent = text;
  message.className = 'message note';
}

// ---------------------------------------------------------------------------
// Live drawing

let renderQueued = false;
let typingPause = false;

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderNow();
  });
}

// Draw the program (or, while choosing steps, what it would become).
function renderNow(source = editor.value) {
  if (engine.state !== 'idle') return;
  const r = trace(source, { maxMs: 150, random: seededRandom(seed) });
  if (source === editor.value) updatePadWords();
  clearTimeout(errorTimer);
  if (r.parseError) {
    // Keep the last good picture. While someone is typing, wait for them to
    // pause before pointing out what's wrong.
    const show = () => showError({ message: r.error.message, loc: r.error.loc });
    if (typingPause) errorTimer = setTimeout(show, 900);
    else show();
    return;
  }
  lastTrace = r;
  if (source === editor.value) {
    checkShowing();
    showTurns();
  }
  showTime();
  updatePenButton();
  if (r.error) showError({ message: r.error.message, loc: r.error.loc });
  else if (r.truncated) showNote('This one goes on and on. Press ▶ Run to watch it.');
  else clearMessage();
}

// ---------------------------------------------------------------------------
// Seeing what each instruction did

function setFocus(start) {
  focusStart = start;
  editor.setFocus(start);
  applyFocus();
}

function applyFocus() {
  const s = editor.tree && focusStart !== null && blocks.statementAt(editor.tree, focusStart);
  if (!s || !lastTrace) {
    view.setFocus(null);
    return;
  }
  const r = lastTrace;
  let idx = stepsFrom(r, s.start, s.end);
  if (timePos !== null) idx = idx.filter((i) => i < timePos);
  if (s.kind !== 'prim') { // a REPEAT or a new word: just light up its lines
    view.setFocus({ steps: new Set(idx), turns: [], moves: [], ghost: null });
    return;
  }
  const steps = new Set(idx);
  const turns = [];
  const moves = [];
  for (const i of idx.slice(0, 400)) {
    const st = r.steps[i];
    const before = stateBefore(r, i);
    if (st.op === 'RIGHT' || st.op === 'LEFT') {
      turns.push({ x: st.after.x, y: st.after.y, from: before.heading, by: st.op === 'RIGHT' ? st.args[0] : -st.args[0] });
    } else if ((st.op === 'FORWARD' || st.op === 'BACK' || st.op === 'HOME') && !before.penDown) {
      moves.push({ x1: before.x, y1: before.y, x2: st.after.x, y2: st.after.y });
    }
  }
  const first = idx.length ? stateBefore(r, idx[0]) : null;
  view.setFocus({ steps, turns, moves, ghost: idx.length > 1 || turns.length ? null : first });
}

// Tapping a card: its lines light up, and the turtle acts out just that card
// from where it was the first time. The program and drawing don't change.
function tapCard(id) {
  if (engine.state !== 'idle' || picking) return;
  const s = editor.tree?.all[id];
  if (!s) return;
  endEdit();
  timePos = null;
  setFocus(s.start);
  showTime();
  playCard(s);
}

async function playCard(s) {
  const r = lastTrace;
  const idx = r ? stepsFrom(r, s.start, s.end) : [];
  if (!idx.length) return;
  let n = 1;
  if (s.kind !== 'prim') while (n < idx.length && idx[n] === idx[0] + n) n++;
  playing = true;
  const { segments, state } = { segments: [...r.segments], state: stateBefore(r, idx[0]) };
  turtle.load({ segments, state });
  await engine.run({ steps: r.steps.slice(idx[0], idx[0] + n) }, { fresh: false });
  if (!playing) return; // stopped
  playing = false;
  showTime();
}

function stopPlaying() {
  if (!playing) return;
  playing = false;
  engine.stop();
  showTime();
}
// Touching anything else doesn't have to wait for the turtle to finish.
document.addEventListener('pointerdown', stopPlaying, true);

// Which way the turtle was facing at each turn, for the pictures on the cards.
function showTurns() {
  const turns = new Map();
  lastTrace.steps.forEach((s, i) => {
    if ((s.op === 'LEFT' || s.op === 'RIGHT') && !turns.has(s.loc.start)) {
      turns.set(s.loc.start, { heading: stateBefore(lastTrace, i).heading, amount: s.args[0] });
    }
  });
  editor.setTurns(turns);
}

view.onTap = (x, y) => {
  if (engine.state !== 'idle' || !lastTrace || picking) return;
  const i = view.hitTest(x, y);
  endEdit();
  if (i === -1) { setFocus(null); return; }
  const step = lastTrace.steps[turtle.segments[i].step];
  if (step) setFocus(step.loc.start);
};

// The timeline: drag back and forth through every step the turtle took.
const tl = {
  slider: $('#tlSlider'),
  label: $('#tlLabel'),
};

function showTime() {
  const r = lastTrace;
  if (!r) return;
  const n = r.steps.length;
  if (timePos !== null && timePos >= n) timePos = null;
  if (timePos === null) {
    turtle.load(r);
    editor.setRunMark(null);
  } else {
    turtle.load(partial(r, timePos));
    editor.setRunMark(timePos > 0 ? r.steps[timePos - 1].loc : null);
  }
  tl.slider.max = String(n);
  tl.slider.value = String(timePos ?? n);
  tl.label.textContent = n ? `${timePos ?? n} of ${n}` : '';
  $('#timeline').classList.toggle('scrubbing', timePos !== null);
  $('#timeline').hidden = n === 0;
  applyFocus();
  updateTurnPreview();
}

function goTo(k) {
  if (engine.state !== 'idle' || !lastTrace) return;
  const n = lastTrace.steps.length;
  k = Math.max(0, Math.min(n, k));
  timePos = k >= n ? null : k;
  showTime();
}

tl.slider.addEventListener('input', () => goTo(Number(tl.slider.value)));
$('#tlBack').addEventListener('click', () => goTo((timePos ?? lastTrace.steps.length) - 1));
$('#tlFwd').addEventListener('click', () => goTo((timePos ?? lastTrace.steps.length) + 1));

function resetLooking() {
  timePos = null;
  setFocus(null);
}

// Something changed the program text.
function changed({ fromTyping = false } = {}) {
  typingPause = fromTyping;
  if (!fromTyping) clearMessage();
  saveSoon();
  scheduleRender();
  updateUndoButtons();
}

// ---------------------------------------------------------------------------
// Undo: the history is just earlier copies of the text.

const history = { past: [], future: [] };

function remember() {
  const text = editor.value;
  if (history.past[history.past.length - 1] === text) return;
  history.past.push(text);
  if (history.past.length > 200) history.past.shift();
  history.future = [];
  updateUndoButtons();
}

function undo() {
  if (!history.past.length || engine.state !== 'idle') return;
  cancelPicking();
  endEdit();
  history.future.push(editor.value);
  resetLooking();
  editor.value = history.past.pop();
  changed();
}

function redo() {
  if (!history.future.length || engine.state !== 'idle') return;
  cancelPicking();
  endEdit();
  history.past.push(editor.value);
  resetLooking();
  editor.value = history.future.pop();
  changed();
}

function updateUndoButtons() {
  $('#undoBtn').disabled = !history.past.length;
  $('#redoBtn').disabled = !history.future.length;
}

$('#undoBtn').addEventListener('click', () => queue(undo)); // after any steps still being walked
$('#redoBtn').addEventListener('click', () => queue(redo));

// ---------------------------------------------------------------------------
// Running (animated playback)

async function runProgram() {
  if (engine.state === 'paused') return engine.resume();
  if (engine.state !== 'idle') return;
  cancelPicking();
  endEdit();
  resetLooking();
  clearMessage();
  seed = (Math.random() * 2 ** 31) | 0;
  const done = await engine.run(editor.value, { random: seededRandom(seed) });
  renderNow();
  if (done) saveThumb();
}

function stepProgram() {
  if (engine.state === 'paused') return engine.step();
  if (engine.state !== 'idle') return;
  cancelPicking();
  endEdit();
  resetLooking();
  clearMessage();
  engine.run(editor.value, { paused: true, random: seededRandom(seed) }).then(() => renderNow());
}

// A pad button adds an instruction to the program and the turtle walks it,
// starting from the end of the picture. Quick taps wait their turn.
let padQueue = Promise.resolve();
let padBusy = false; // the turtle is walking a step from the pad

// Do something once the turtle has finished the steps already tapped.
// (If something goes wrong with one, the next still gets its turn.)
function queue(fn) {
  padQueue = padQueue.then(fn).catch((e) => console.error(e));
  return padQueue;
}
const afterPad = (fn) => () => queue(fn);

function doCommand(lineOrFn, button) {
  return queue(async () => {
    if (engine.state !== 'idle') return;
    cancelPicking();
    endEdit();
    const line = typeof lineOrFn === 'function' ? lineOrFn() : lineOrFn;
    if (!line) return;
    resetLooking();
    remember();
    clearMessage();
    renderNow(); // make sure the turtle is at the end of the program
    const offset = editor.appendLine(line);
    flyCard(button, offset);
    saveSoon();
    updateUndoButtons();
    // Run just the new line, but knowing the whole program's new words.
    let program = line;
    let at = offset;
    try {
      const whole = parse(editor.value);
      program = { body: whole.body.filter((st) => st.loc.start >= offset), procs: whole.procs };
      at = 0;
    } catch { /* a mistake elsewhere: run the line on its own */ }
    padBusy = true;
    try { await engine.run(program, { fresh: false, offset: at }); } finally { padBusy = false; }
    renderNow();
    saveThumb();
  });
}

// The new card flies from the button that made it to its place in the program,
// so it's plain that the button and the words are the same thing.
function flyCard(button, start) {
  const card = button && editor.card(start);
  if (!card || editor.typing || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = button.getBoundingClientRect();
  const to = card.getBoundingClientRect();
  if (!from.width || !to.width) return;
  const ghost = card.cloneNode(true);
  ghost.classList.add('carried', 'flying');
  ghost.style.width = `${to.width}px`;
  document.body.appendChild(ghost);
  const x = from.left + from.width / 2 - to.width / 2;
  const y = from.top + from.height / 2 - to.height / 2;
  ghost.animate([
    { transform: `translate(${x}px, ${y}px) scale(0.7)`, opacity: 0.6 },
    { transform: `translate(${to.left}px, ${to.top}px)`, opacity: 1 },
  ], { duration: 420, easing: 'cubic-bezier(.3,.7,.3,1)' }).finished.finally(() => ghost.remove());
}

function updateButtons(state) {
  // Acting out a card, or walking a step from the pad, doesn't lock anything:
  // quick taps wait their turn.
  if (playing || padBusy) state = 'idle';
  const idle = state === 'idle';
  $('#runBtn span').textContent = state === 'paused' ? 'Keep going' : 'Run';
  $('#runBtn').disabled = state === 'running';
  $('#stepBtn').disabled = state === 'running';
  $('#stopBtn').disabled = idle;
  $('#projectsBtn').disabled = !idle;
  $('#shareBtn').disabled = !idle;
  $('#typeBtn').disabled = !idle;
  $('#repeatBtn').disabled = !idle;
  $('#teachBtn').disabled = !idle || !!showing;
  document.body.dataset.state = state;
  updateTurnPreview();
}

$('#runBtn').addEventListener('click', runProgram);
$('#stepBtn').addEventListener('click', stepProgram);
$('#stopBtn').addEventListener('click', () => engine.stop());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    runProgram();
  } else if (e.key === 'Escape' && engine.state !== 'idle') {
    engine.stop();
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !editor.typing) {
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
  }
});

// ---------------------------------------------------------------------------
// The pad: a ruler for moving, a dial for turning, the pen.

let moveBy = 50;
let turnBy = 90;
let ghostTimer = null;

function ghost(g, phase) {
  clearTimeout(ghostTimer);
  view.setGhost(g);
  if (phase === 'end') ghostTimer = setTimeout(() => view.setGhost(null), 1200);
}

const ruler = new Ruler($('#ruler'), {
  value: moveBy,
  onInput: (v, phase) => {
    moveBy = v;
    updatePadLabels();
    ghost({ move: v }, phase);
  },
});

// On the pad the dial only says how much to turn. LEFT and RIGHT sit either
// side, each showing its own way round.
const dial = new AngleDial($('#dial'), {
  value: turnBy,
  amount: true,
  onInput: (v) => {
    turnBy = v;
    updatePadLabels();
  },
});
const leftIcon = new TurnIcon($('#leftBtn .arrow'), -1);
const rightIcon = new TurnIcon($('#rightBtn .arrow'), 1);

function updatePadLabels() {
  $('#fwdBtn .word').textContent = `FORWARD ${moveBy}`;
  $('#backBtn .word').textContent = `BACK ${moveBy}`;
  $('#leftBtn .word').textContent = `LEFT ${turnBy}`;
  $('#rightBtn .word').textContent = `RIGHT ${turnBy}`;
  updateTurnPreview();
}

// Which way LEFT and RIGHT would turn the turtle from where it is now, shown
// on the drawing (a see-through blue and green turtle) and on the buttons.
// Pressing and holding a button shows just its own turn; let go to do it,
// or slide off the button to change your mind.
let turnPressed = 0;
function updateTurnPreview() {
  const show = engine.state === 'idle' && timePos === null && !editing && !picking;
  view.setTurnPreview(show ? { amount: turnBy, pressed: turnPressed } : null);
  leftIcon.set(turnBy, turtle.heading);
  rightIcon.set(turnBy, turtle.heading);
}
for (const [id, sign] of [['#leftBtn', -1], ['#rightBtn', 1]]) {
  const btn = $(id);
  btn.addEventListener('pointerdown', () => { turnPressed = sign; updateTurnPreview(); });
  const letGo = () => { if (turnPressed === sign) { turnPressed = 0; updateTurnPreview(); } };
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, letGo);
}
updatePadLabels();

$('#fwdBtn').addEventListener('click', (e) => doCommand(`FORWARD ${moveBy}`, e.currentTarget));
$('#backBtn').addEventListener('click', (e) => doCommand(`BACK ${moveBy}`, e.currentTarget));
$('#leftBtn').addEventListener('click', (e) => doCommand(`LEFT ${turnBy}`, e.currentTarget));
$('#rightBtn').addEventListener('click', (e) => doCommand(`RIGHT ${turnBy}`, e.currentTarget));

const penBtn = $('#penBtn');
function updatePenButton() {
  penBtn.innerHTML = turtle.penDown ? `${icon('penoff')}PENUP` : `${icon('pen')}PENDOWN`;
}
penBtn.addEventListener('click', () => doCommand(() => (turtle.penDown ? 'PENUP' : 'PENDOWN'), penBtn));
updatePenButton();

const colorBox = $('#colors');
for (const name of ['black', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink']) {
  const b = document.createElement('button');
  b.type = 'button';
  b.style.background = COLORS[name];
  b.title = name;
  b.setAttribute('aria-label', `SETPENCOLOR ${name}`);
  b.addEventListener('click', () => doCommand(`SETPENCOLOR ${name}`, b));
  colorBox.appendChild(b);
}

// "more" opens the full pen: any colour, and thickness.
const penDialog = $('#penDialog');
let penChoice = { color: { hsl: [200, DEFAULT_SAT, DEFAULT_LIGHT] }, size: 3 };
const penPicker = new ColorPicker($('#penPicker'), {
  value: penChoice.color,
  onInput: (v) => { penChoice.color = v; },
});
const penSize = new Stepper($('#penSize'), {
  value: 3, min: 1, max: 100, title: 'How thick?',
  onInput: (v) => { penChoice.size = v; penPicker.setSize(v); },
});
$('#moreColorsBtn').addEventListener('click', () => {
  penChoice.size = turtle.size;
  penSize.set(turtle.size);
  penPicker.setSize(turtle.size);
  penDialog.showModal();
});
$('#penCancel').addEventListener('click', () => penDialog.close());
$('#penUse').addEventListener('click', () => {
  penDialog.close();
  const c = penChoice.color;
  doCommand(`SETPENCOLOR ${c.name ? c.name : `HSL ${c.hsl.join(' ')}`}`);
  if (penChoice.size !== turtle.size) doCommand(() => `SETPENSIZE ${penChoice.size}`);
});

// ---------------------------------------------------------------------------
// Changing a number (or colour) that's already in the program.
// Tap it in the words, and the right instrument appears in place of the pad.


function beginEdit(target) {
  if (engine.state !== 'idle') return;
  endEdit();
  editing = { target: { ...target } };
  editor.select(target.start);
  $('#pad').hidden = true;
  $('#editCard').hidden = false;
  updateTurnPreview();
  const body = $('#editBody');
  body.innerHTML = '';
  body.className = `edit-body ${target.kind}`;
  const holder = document.createElement('div');
  body.appendChild(holder);

  const onInput = (v, phase) => {
    if (phase === 'start') { remember(); return; }
    apply(v); // presets and the number pad only send start and end

  };
  const t = target;
  switch (t.kind) {
    case 'distance': new Ruler(holder, { value: t.value, onInput }); break;
    case 'angle': new AngleDial(holder, { value: t.value, onInput }); break;
    case 'count': new Stepper(holder, { value: t.value, min: 0, title: 'How many times?', onInput }); break;
    case 'size': new Stepper(holder, { value: t.value, min: 1, title: 'How thick?', onInput }); break;
    case 'color': new ColorPicker(holder, { value: t.value, size: turtle.size, onInput }); break;
    default:
      new Stepper(holder, { value: t.value, integer: t.integer, title: 'Number', onInput });
  }
  showEditWhat();
}

function apply(value) {
  if (!editing) return;
  const t = editing.target;
  const original = editor.value;
  const str = targetText(t, value, original);
  const end = editor.replace(t.start, t.end, str);
  if (t.kind === 'angle') {
    t.word = str.match(/^[A-Za-z]+/)[0];
    t.numStart = t.start + str.length - String(Math.round(Math.abs(value) * 10) / 10).length;
  }
  t.end = end;
  t.value = value;
  editor.select(t.start);
  showEditWhat();
  changed();
}

function showEditWhat() {
  if (!editing) return;
  // show the whole instruction the number belongs to, e.g. "FORWARD 50"
  const text = editor.value;
  const t = editing.target;
  let a = t.start;
  while (a > 0 && !/[\n[\]]/.test(text[a - 1])) a--;
  let b = t.end;
  while (b < text.length && !/[\n[\]]/.test(text[b])) b++;
  $('#editWhat').textContent = text.slice(a, b).trim();
}

function endEdit() {
  if (!editing) return;
  editing = null;
  editor.select(null);
  $('#pad').hidden = false;
  $('#editCard').hidden = true;
  $('#editBody').innerHTML = '';
  updateTurnPreview();
}

$('#editDone').addEventListener('click', endEdit);

// ---------------------------------------------------------------------------
// Changing the program's shape: moving cards, REPEAT brackets, new words.

// The result of a blocks.js change ({ text, start } or null) becomes the
// program, as one undo step.
function rearrange(r, look = false) {
  if (!r || engine.state !== 'idle' || !allowed(r.text)) return false;
  if (r.text === editor.value) return false;
  endEdit();
  reshape(r.text);
  if (look) setFocus(r.start);
  return true;
}

// While a new word is being shown, what came before it stays put.
const allowed = (text) => !showing || text.startsWith(showing.before);

function cardAct(name, id) {
  const s = editor.tree?.all[id];
  if (!s || engine.state !== 'idle' || picking) return;
  if (name === 'take') {
    rearrange(s.kind === 'repeat' ? blocks.unbracket(editor.value, id) : blocks.removeStatement(editor.value, id));
    return;
  }
  const n = blocks.repeatCount(editor.value, s.start);
  if (n === null) return;
  const next = Math.max(1, Math.min(99, n + (name === 'more' ? 1 : -1)));
  if (next === n) return;
  endEdit();
  resetLooking();
  remember();
  editor.value = blocks.setRepeatCount(editor.value, s.start, next);
  changed();
}

// One edge of a REPEAT has been pulled past a card. Returns the REPEAT's new
// id, or null if it can't go that way.
function stretchRepeat(id, edge, by) {
  const r = blocks.stretchRepeat(editor.value, id, edge, by);
  if (!r || !allowed(r.text)) return null;
  editor.value = r.text;
  changed();
  return editor.tree.all.find((s) => s.start === r.start).id;
}

// Steps selected in the ⌨ Type box, widened to whole instructions, or null.
function selectedSteps() {
  if (!editor.typing) return null;
  const { selectionStart: a, selectionEnd: b } = $('#code');
  const tree = b > a && blocks.statementTree(editor.value);
  const pick = tree && blocks.pickFromSelection(tree, editor.value, a, b);
  return pick ? blocks.pickRange(tree, pick) : null;
}

// 🔁 Repeat puts a bracket round the card being looked at, or else the last
// one. Then its edges can be pulled to take in more cards.
function repeatCard() {
  if (engine.state !== 'idle' || picking) return;
  endEdit();
  const chosen = selectedSteps();
  if (editor.typing) typeBtn.click();
  if (chosen) {
    reshape(blocks.wrapInRepeat(editor.value, chosen.start, chosen.end, 2).text);
    return;
  }
  const tree = editor.tree;
  if (!tree) { showNote('First fix the 🤔 in the program.'); return; }
  const last = tree.lists[0][tree.lists[0].length - 1];
  const s = (focusStart !== null && tree.all.find((x) => x.start === focusStart)) || last;
  if (!s || (showing && s.start < showing.start)) { showNote('First press an arrow to make a card.'); return; }
  const r = blocks.repeatStatement(editor.value, s.id, 2);
  if (rearrange(r)) editor.reveal(`[data-start="${r.start}"]`);
}

// 📖 New word. The computer starts watching: the cards made from now on are
// the new word. ✓ Done finishes it, and then it needs a name.
function startWord() {
  if (engine.state !== 'idle' || picking || showing) return;
  endEdit();
  const chosen = selectedSteps();
  if (editor.typing) typeBtn.click();
  if (chosen) { askName(chosen); return; }
  if (!editor.tree) { showNote('First fix the 🤔 in the program.'); return; }
  let before = blocks.tidy(editor.value);
  if (before && !before.endsWith('\n')) before += '\n';
  resetLooking();
  editor.value = before;
  showing = { start: before.length, before, name: null };
  updateShowing();
  renderNow();
  editor.reveal('.showing');
}

function updateShowing() {
  $('#teachBtn').disabled = !!showing;
  editor.setShowing(showing ? showing.start : null);
}

// ↶ Undo can go back to before the new word was begun.
function checkShowing() {
  if (showing && !editor.value.startsWith(showing.before)) stopShowing();
}

function stopShowing() {
  showing = null;
  updateShowing();
}

// Name it: the cards made since New word are the word. Its block stays open
// while it's named, so Cancel goes back to adding cards. Tapping the name
// itself (rename) only names it: that works any time, even before the cards.
function finishShowing(rename) {
  if (!showing || picking || engine.state !== 'idle') return;
  endEdit();
  const cards = editor.tree ? editor.tree.lists[0].filter((s) => s.start >= showing.start) : [];
  if (!cards.length && !rename) return;
  const range = cards.length ? { start: cards[0].start, end: cards[cards.length - 1].end } : { start: showing.start, end: showing.start };
  if (showing.name && !rename) makeWord(range, showing.name);
  else askName({ ...range, justName: rename });
}

// The steps for a new word are chosen: ask for its name.
function askName({ start, end, justName = false }) {
  timePos = null;
  setFocus(null);
  clearMessage();
  picking = { start, end, justName };
  $('#pad').hidden = true;
  $('#pickCard').hidden = false;
  $('#wordName').value = showing?.name ?? '';
  $('#wordError').textContent = '';
  const { tree } = editor;
  if (showing) editor.setNewName(showing.name, true);
  else editor.setPicked(tree, blocks.pickFromSelection(tree, editor.value, start, end));
  renderNow();
  if (end > start) view.setFocus({ steps: new Set(stepsFrom(lastTrace, start, end)), turns: [], moves: [], ghost: null });
  $('#wordName').focus();
}

function stopPicking() {
  if (!picking) return;
  picking = null;
  editor.setPicked(null);
  editor.setNewName(showing ? showing.name : null, false);
  $('#wordName').blur();
  $('#pickCard').hidden = true;
  $('#pad').hidden = false;
}

function cancelPicking() {
  if (!picking) return;
  stopPicking();
  renderNow();
}

function finishWord() {
  if (!picking) return;
  const name = $('#wordName').value.trim().toUpperCase();
  const taken = new Set(blocks.taughtWords(editor.value).map((w) => w.name));
  const problem = blocks.checkName(name, taken);
  if (problem) {
    $('#wordError').textContent = problem;
    $('#wordName').focus();
    return;
  }
  if (showing && picking.justName) { // back to its cards
    showing.name = name;
    cancelPicking();
    return;
  }
  makeWord(picking, name);
}

function makeWord({ start, end }, name) {
  const text = blocks.teachWord(editor.value, start, end, name);
  const atEnd = !!showing;
  stopShowing();
  reshape(text);
  if (!message.textContent) showNote(`📖 Now the computer knows ${name}. It's on the buttons too.`);
  if (atEnd) editor.words.scrollTop = editor.words.scrollHeight; // the new word's first card
}

// The program becomes new text, as one undo step.
function reshape(text) {
  remember();
  stopPicking();
  resetLooking();
  editor.value = text;
  saveSoon();
  updateUndoButtons();
  renderNow();
}

// Pressing these mustn't take the selection away from the ⌨ Type box.
for (const id of ['#repeatBtn', '#teachBtn']) {
  $(id).addEventListener('pointerdown', (e) => { if (editor.typing) e.preventDefault(); });
}
$('#repeatBtn').addEventListener('click', afterPad(repeatCard));
$('#teachBtn').addEventListener('click', afterPad(startWord));
$('#pickCancel').addEventListener('click', cancelPicking);
$('#wordTeach').addEventListener('click', finishWord);
$('#wordName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finishWord(); } });
$('#wordName').addEventListener('input', () => {
  $('#wordError').textContent = '';
  if (showing && picking) editor.setNewName($('#wordName').value.trim().toUpperCase(), true);
});

// New words the program has taught get their own buttons on the pad.
let padWordsKey = null;
function updatePadWords() {
  const words = blocks.taughtWords(editor.value);
  const key = words.map((w) => `${w.name}:${w.params.length}`).join(' ');
  if (key === padWordsKey) return;
  padWordsKey = key;
  const row = $('#padWords');
  row.innerHTML = '';
  row.hidden = !words.length;
  for (const w of words) {
    const line = [w.name, ...w.params.map(() => '50')].join(' ');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmd';
    b.innerHTML = `${icon('book')}${line}`; // a word's name is only letters and numbers
    b.addEventListener('click', () => doCommand(line, b));
    row.appendChild(b);
  }
}

// ---------------------------------------------------------------------------
// Typing (for grown-ups, or with a hardware keyboard)

const typeBtn = $('#typeBtn');
typeBtn.addEventListener('click', () => {
  if (editor.typing) {
    editor.setTyping(false);
    typeBtn.innerHTML = `${icon('keyboard')}<span>Type</span>`;
    typingPause = false;
    renderNow();
  } else {
    cancelPicking();
    endEdit();
    stopShowing();
    resetLooking();
    remember();
    editor.setTyping(true);
    typeBtn.innerHTML = `${icon('check')}<span>Done typing</span>`;
  }
});

// ---------------------------------------------------------------------------
// View tools

const gridBtn = $('#gridBtn');
gridBtn.addEventListener('click', () => {
  view.showGrid = !view.showGrid;
  gridBtn.setAttribute('aria-pressed', String(view.showGrid));
  pref('grid', view.showGrid);
  view.redraw();
});
$('#zoomInBtn').addEventListener('click', () => view.zoomBy(1.25));
$('#zoomOutBtn').addEventListener('click', () => view.zoomBy(0.8));
$('#centerBtn').addEventListener('click', () => view.resetView());

const speedButtons = document.querySelectorAll('[data-speed]');
function setSpeed(name) {
  engine.setSpeed(name);
  for (const b of speedButtons) b.setAttribute('aria-pressed', String(b.dataset.speed === name));
  pref('speed', name);
}
for (const b of speedButtons) b.addEventListener('click', () => setSpeed(b.dataset.speed));

// The grown-up tools (sharing, speed, stepping, zoom, typing, more colours).
// They're put away again each time the page opens.
$('#extrasBtn').addEventListener('click', () => {
  const show = document.body.classList.toggle('extras');
  $('#extrasBtn').setAttribute('aria-pressed', String(show));
  if (!show && !$('#code').hidden) $('#typeBtn').click(); // its Done button is going away
});

function pref(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem(`turtle.pref.${key}`));
    localStorage.setItem(`turtle.pref.${key}`, JSON.stringify(value));
  } catch { return null; }
  return null;
}

// ---------------------------------------------------------------------------
// Projects

let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
function saveNow() {
  clearTimeout(saveTimer);
  if (!project) return;
  project.source = editor.value;
  project.name = $('#projectName').value.trim() || project.name;
  projects.save(project);
}
let thumbTimer = null;
function saveThumb() {
  clearTimeout(thumbTimer);
  if (!project) return;
  project.thumb = view.thumbnail();
  saveNow();
}
function saveThumbSoon() {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(saveThumb, 1500);
}

$('#projectName').addEventListener('input', saveSoon);
$('#projectName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
window.addEventListener('pagehide', saveThumb);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveThumb(); });

// keep the gallery picture up to date after changes settle
document.addEventListener('pointerup', () => { if (project) saveThumbSoon(); });

function openProject(p) {
  stopPlaying();
  engine.stop();
  cancelPicking();
  stopShowing();
  endEdit();
  if (editor.typing) typeBtn.click();
  saveNow();
  project = p;
  projects.setCurrentId(p.id);
  $('#projectName').value = p.name;
  timePos = null;
  focusStart = null;
  editor.setFocus(null);
  editor.value = p.source;
  history.past = [];
  history.future = [];
  updateUndoButtons();
  clearMessage();
  view.resetView();
  seed = 1;
  renderNow();
}

$('#renameBtn').addEventListener('click', () => {
  if (!project) return;
  $('#projectName').value = projects.randomName(projects.names());
  saveNow();
});

// ---------------------------------------------------------------------------
// Sharing: the picture, the exact drawing (SVG), or the program itself.

const shareDialog = $('#shareDialog');
let shareJob = null;

async function openShare(name, source, segments) {
  shareJob = { name, source, segments, files: {} };
  $('#shareTitle').textContent = name;
  $('#shareStatus').textContent = '';
  await prepareShare();
  if (!shareDialog.open) shareDialog.showModal();
}

// Make the files ahead of time, so tapping a button can hand them straight
// to the share sheet (Safari only allows that right after a tap).
async function prepareShare() {
  const job = shareJob;
  const clear = $('#shareClear').checked;
  const background = clear ? null : undefined;
  for (const b of ['#sharePng', '#shareSvg', '#shareLogo']) $(b).disabled = true;
  $('#sharePreview').src = toCanvas(job.segments, { background, size: 700 }).toDataURL('image/png');
  const png = await toPNG(job.segments, { background });
  if (job !== shareJob) return;
  job.files = {
    png: new File([png], fileName(job.name, 'png'), { type: 'image/png' }),
    svg: new File([toSVG(job.segments, { background, title: job.name })], fileName(job.name, 'svg'), { type: 'image/svg+xml' }),
    logo: new File([job.source], fileName(job.name, 'logo'), { type: 'text/plain' }),
  };
  for (const b of ['#sharePng', '#shareSvg', '#shareLogo']) $(b).disabled = false;
}

async function shareOne(kind) {
  const file = shareJob?.files[kind];
  if (!file) return;
  const how = await shareFiles([file], shareJob.name);
  $('#shareStatus').textContent = how === 'downloaded' ? `Saved ${file.name}` : '';
}

$('#shareBtn').addEventListener('click', () => {
  if (!project) return;
  saveNow();
  renderNow();
  openShare(project.name, editor.value, lastTrace ? lastTrace.segments : []);
});
$('#shareClear').addEventListener('change', () => { if (shareJob) prepareShare(); });
$('#sharePng').addEventListener('click', () => shareOne('png'));
$('#shareSvg').addEventListener('click', () => shareOne('svg'));
$('#shareLogo').addEventListener('click', () => shareOne('logo'));
$('#shareClose').addEventListener('click', () => shareDialog.close());

const dialog = $('#projectsDialog');
const gallery = $('#gallery');

function showProjects() {
  saveThumb();
  gallery.innerHTML = '';
  for (const p of projects.list()) {
    const card = document.createElement('div');
    card.className = 'card' + (project && p.id === project.id ? ' current' : '');

    const open = document.createElement('button');
    open.className = 'open';
    if (p.thumb) {
      const img = document.createElement('img');
      img.src = p.thumb;
      img.alt = '';
      open.appendChild(img);
    } else {
      const blank = document.createElement('span');
      blank.className = 'blank';
      open.appendChild(blank);
    }
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = p.name;
    const date = document.createElement('span');
    date.className = 'date';
    date.textContent = new Date(p.updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    open.append(title, date);
    open.addEventListener('click', () => {
      dialog.close();
      openProject(projects.get(p.id));
    });

    const actions = document.createElement('div');
    actions.className = 'actions';
    const action = (label, fn) => {
      const btn = document.createElement('button');
      btn.className = 'tool';
      btn.type = 'button';
      btn.innerHTML = label;
      btn.addEventListener('click', fn);
      return btn;
    };
    const share = action(`${icon('share')}Share`, () => {
      const q = projects.get(p.id);
      openShare(q.name, q.source, trace(q.source, { maxMs: 500, random: seededRandom(1) }).segments);
    });
    const copy = action('Copy', () => {
      if (project && p.id === project.id) saveThumb();
      projects.duplicate(p.id);
      showProjects();
    });
    const del = action(icon('trash'), () => {
      if (!confirm(`Throw away "${p.name}"? It can't be brought back.`)) return;
      projects.remove(p.id);
      if (project && project.id === p.id) {
        const rest = projects.list();
        project = null;
        openProject(rest[0] || projects.create());
      }
      showProjects();
    });
    del.title = 'Throw away';
    actions.append(share, copy, del);
    card.append(open, actions);
    gallery.appendChild(card);
  }
  if (!dialog.open) dialog.showModal();
}

$('#projectsBtn').addEventListener('click', showProjects);
$('#closeDialogBtn').addEventListener('click', () => dialog.close());
$('#newBtn').addEventListener('click', () => {
  dialog.close();
  openProject(projects.create());
});
$('#importInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const p = await projects.importFile(file);
  dialog.close();
  openProject(p);
});

// ---------------------------------------------------------------------------
// Start up

view.showGrid = pref('grid') === true;
gridBtn.setAttribute('aria-pressed', String(view.showGrid));
setSpeed(pref('speed') || 'quick');
updateButtons('idle');

openProject(projects.get(projects.currentId()) || projects.list()[0] || projects.create());

navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
