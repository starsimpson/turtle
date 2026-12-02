// Wires the page together: pad, instruments, program, turtle, projects.
//
// The program text is the truth. The picture is worked out from it whenever
// it changes (geometry.trace), so it always matches the words. Run and Step
// replay it with the turtle moving, for watching it happen.

import { VirtualTurtle, CanvasView, COLORS } from './turtle.js';
import { Engine } from './engine.js';
import { Editor, targetText } from './editor.js';
import { trace, seededRandom, partial, instancesOf, stateBefore, DEFAULT_SAT, DEFAULT_LIGHT } from './geometry.js';
import { AngleDial, Ruler, Stepper, ColorPicker } from './instruments.js';
import * as projects from './projects.js';
import { toSVG, toPNG, toCanvas, fileName, shareFiles } from './export.js';

const $ = (sel) => document.querySelector(sel);

const view = new CanvasView($('#stage'));
const turtle = new VirtualTurtle(view);
const message = $('#message');

const editor = new Editor({
  words: $('#words'),
  textarea: $('#code'),
  onTap: (target, instr) => {
    beginEdit(target);
    setFocus(instr ? instr.start : null);
  },
  onFocus: (instr) => {
    endEdit();
    // tapping the instruction that's already chosen lets it go
    setFocus(instr && instr.start !== focusStart ? instr.start : null);
  },
  onType: () => {
    if (focusStart !== null) setFocus(null);
    changed({ fromTyping: true });
  },
});

const engine = new Engine(turtle, {
  onState: updateButtons,
  onHighlight: (loc) => editor.setRunMark(loc),
  onError: (e) => showError(e),
});

let project = null;
let seed = 1; // for RANDOM; Run picks a new one
let lastTrace = null; // the whole drawing, worked out from the program
let focusStart = null; // the instruction being looked at (where it starts in the text)
let timePos = null; // how many steps in we're looking, or null for the end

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

function renderNow() {
  if (engine.state !== 'idle') return;
  const r = trace(editor.value, { maxMs: 150, random: seededRandom(seed) });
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
  if (focusStart === null || !lastTrace) {
    view.setFocus(null);
    return;
  }
  const r = lastTrace;
  let idx = instancesOf(r, focusStart);
  if (timePos !== null) idx = idx.filter((i) => i < timePos);
  const steps = new Set(idx);
  const turns = [];
  const moves = [];
  for (const i of idx.slice(0, 400)) {
    const s = r.steps[i];
    const before = stateBefore(r, i);
    if (s.op === 'RIGHT' || s.op === 'LEFT') {
      turns.push({ x: s.after.x, y: s.after.y, from: before.heading, by: s.op === 'RIGHT' ? s.args[0] : -s.args[0] });
    } else if ((s.op === 'FORWARD' || s.op === 'BACK' || s.op === 'HOME') && !before.penDown) {
      moves.push({ x1: before.x, y1: before.y, x2: s.after.x, y2: s.after.y });
    }
  }
  const first = idx.length ? stateBefore(r, idx[0]) : null;
  view.setFocus({ steps, turns, moves, ghost: idx.length > 1 || turns.length ? null : first });
}

view.onTap = (x, y) => {
  if (engine.state !== 'idle' || !lastTrace) return;
  const i = view.hitTest(x, y);
  endEdit();
  if (i === -1) { setFocus(null); return; }
  const step = lastTrace.steps[turtle.segments[i].step];
  setFocus(step ? step.loc.start : null);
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
  endEdit();
  history.future.push(editor.value);
  resetLooking();
  editor.value = history.past.pop();
  changed();
}

function redo() {
  if (!history.future.length || engine.state !== 'idle') return;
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

$('#undoBtn').addEventListener('click', undo);
$('#redoBtn').addEventListener('click', redo);

// ---------------------------------------------------------------------------
// Running (animated playback)

async function runProgram() {
  if (engine.state === 'paused') return engine.resume();
  if (engine.state !== 'idle') return;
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
  endEdit();
  resetLooking();
  clearMessage();
  engine.run(editor.value, { paused: true, random: seededRandom(seed) }).then(() => renderNow());
}

// A pad button adds an instruction to the program and the turtle walks it,
// starting from the end of the picture. Quick taps wait their turn.
let padQueue = Promise.resolve();

function doCommand(lineOrFn) {
  padQueue = padQueue.then(async () => {
    if (engine.state !== 'idle') return;
    endEdit();
    const line = typeof lineOrFn === 'function' ? lineOrFn() : lineOrFn;
    if (!line) return;
    resetLooking();
    remember();
    clearMessage();
    renderNow(); // make sure the turtle is at the end of the program
    const offset = editor.appendLine(line);
    saveSoon();
    updateUndoButtons();
    await engine.run(line, { fresh: false, offset });
    renderNow();
    saveThumb();
  });
  return padQueue;
}

function updateButtons(state) {
  const idle = state === 'idle';
  $('#runBtn').textContent = state === 'paused' ? '▶ Keep going' : '▶ Run';
  $('#runBtn').disabled = state === 'running';
  $('#stepBtn').disabled = state === 'running';
  $('#stopBtn').disabled = idle;
  $('#projectsBtn').disabled = !idle;
  $('#shareBtn').disabled = !idle;
  $('#typeBtn').disabled = !idle;
  document.body.dataset.state = state;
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

// On the pad the dial says how much to turn; LEFT and RIGHT sit either side.
const dial = new AngleDial($('#dial'), {
  value: turnBy,
  mirror: true,
  onInput: (v, phase) => {
    turnBy = v;
    updatePadLabels();
    ghost({ turn: v, mirror: true }, phase);
  },
});

function updatePadLabels() {
  $('#fwdBtn .word').textContent = `FORWARD ${moveBy}`;
  $('#backBtn .word').textContent = `BACK ${moveBy}`;
  $('#leftBtn .word').textContent = `LEFT ${turnBy}`;
  $('#rightBtn .word').textContent = `RIGHT ${turnBy}`;
}
updatePadLabels();

$('#fwdBtn').addEventListener('click', () => doCommand(`FORWARD ${moveBy}`));
$('#backBtn').addEventListener('click', () => doCommand(`BACK ${moveBy}`));
$('#leftBtn').addEventListener('click', () => doCommand(`LEFT ${turnBy}`));
$('#rightBtn').addEventListener('click', () => doCommand(`RIGHT ${turnBy}`));

const penBtn = $('#penBtn');
function updatePenButton() {
  penBtn.textContent = turtle.penDown ? '✏️ PENUP' : '✏️ PENDOWN';
}
penBtn.addEventListener('click', () => doCommand(() => (turtle.penDown ? 'PENUP' : 'PENDOWN')));
updatePenButton();

const colorBox = $('#colors');
for (const name of ['black', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink']) {
  const b = document.createElement('button');
  b.type = 'button';
  b.style.background = COLORS[name];
  b.title = name;
  b.setAttribute('aria-label', `SETPENCOLOR ${name}`);
  b.addEventListener('click', () => doCommand(`SETPENCOLOR ${name}`));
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

let editing = null; // { target } being changed

function beginEdit(target) {
  if (engine.state !== 'idle') return;
  endEdit();
  editing = { target: { ...target } };
  editor.select(target.start);
  $('#pad').hidden = true;
  $('#editCard').hidden = false;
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
}

$('#editDone').addEventListener('click', endEdit);

// ---------------------------------------------------------------------------
// Typing (for grown-ups, or with a hardware keyboard)

const typeBtn = $('#typeBtn');
typeBtn.addEventListener('click', () => {
  if (editor.typing) {
    editor.setTyping(false);
    typeBtn.textContent = '⌨ Type';
    typingPause = false;
    renderNow();
  } else {
    endEdit();
    resetLooking();
    remember();
    editor.setTyping(true);
    typeBtn.textContent = '✓ Done typing';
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
  engine.stop();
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
      btn.textContent = label;
      btn.addEventListener('click', fn);
      return btn;
    };
    const share = action('⤴ Share', () => {
      const q = projects.get(p.id);
      openShare(q.name, q.source, trace(q.source, { maxMs: 500, random: seededRandom(1) }).segments);
    });
    const copy = action('Copy', () => {
      if (project && p.id === project.id) saveThumb();
      projects.duplicate(p.id);
      showProjects();
    });
    const del = action('🗑', () => {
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
