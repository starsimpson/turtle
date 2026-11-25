// Wires the page together: buttons, editor, turtle, engine, projects.

import { VirtualTurtle, CanvasView, COLORS } from './turtle.js';
import { Engine } from './engine.js';
import { Editor } from './editor.js';
import * as projects from './projects.js';

const $ = (sel) => document.querySelector(sel);

const view = new CanvasView($('#stage'));
const turtle = new VirtualTurtle(view);
const editor = new Editor($('#code'), $('.editor .backdrop'));
const message = $('#message');

const engine = new Engine(turtle, {
  onState: updateButtons,
  onHighlight: (loc) => editor.setRunMark(loc),
  onError: ({ message: text, loc }) => {
    message.textContent = `🤔 ${text}`;
    message.className = 'message error';
    editor.setErrorMark(loc);
  },
});

let project = null;

// ---------------------------------------------------------------------------
// Running

function clearMessage() {
  message.textContent = '';
  message.className = 'message';
}

async function runProgram() {
  if (engine.state === 'paused') return engine.resume();
  if (engine.state !== 'idle') return;
  clearMessage();
  editor.setErrorMark(null);
  programRunning = true;
  const done = await engine.run(editor.value);
  if (done) saveThumb();
}

function stepProgram() {
  if (engine.state === 'paused') return engine.step();
  if (engine.state !== 'idle') return;
  clearMessage();
  editor.setErrorMark(null);
  programRunning = true;
  engine.run(editor.value, { paused: true }).then((done) => { if (done) saveThumb(); });
}

// A pad button adds an instruction to the program, and the turtle does it
// straight away (without starting the whole program again). Quick taps wait
// their turn rather than getting lost.
let padQueue = Promise.resolve();
let programRunning = false;

function doCommand(lineOrFn) {
  if (programRunning) return padQueue;
  padQueue = padQueue.then(async () => {
    if (programRunning) return;
    const line = typeof lineOrFn === 'function' ? lineOrFn() : lineOrFn;
    clearMessage();
    const offset = editor.appendLine(line);
    saveSoon();
    await engine.run(line, { fresh: false, offset });
    saveThumb();
  });
  return padQueue;
}

function updateButtons(state) {
  const idle = state === 'idle';
  if (idle) programRunning = false;
  $('#runBtn').textContent = state === 'paused' ? '▶ Keep going' : '▶ Run';
  $('#runBtn').disabled = state === 'running';
  $('#stepBtn').disabled = state === 'running';
  $('#stopBtn').disabled = idle;
  $('#clearBtn').disabled = !idle;
  $('#projectsBtn').disabled = !idle;
  for (const b of document.querySelectorAll('#pad button')) b.disabled = programRunning;
  editor.readOnly = !idle;
  document.body.dataset.state = state;
}

$('#runBtn').addEventListener('click', runProgram);
$('#stepBtn').addEventListener('click', stepProgram);
$('#stopBtn').addEventListener('click', () => engine.stop());
$('#clearBtn').addEventListener('click', () => {
  if (engine.state === 'idle') turtle.reset();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    runProgram();
  } else if (e.key === 'Escape' && engine.state !== 'idle') {
    engine.stop();
  }
});

// ---------------------------------------------------------------------------
// The pad

for (const b of document.querySelectorAll('#pad button[data-input]')) {
  b.addEventListener('click', () => {
    const input = document.getElementById(b.dataset.input);
    const n = Number(input.value.trim());
    if (input.value.trim() === '' || !Number.isFinite(n)) {
      input.classList.add('bad');
      input.focus();
      return;
    }
    input.classList.remove('bad');
    doCommand(`${b.dataset.cmd} ${n}`);
  });
}
for (const input of document.querySelectorAll('#pad input')) {
  input.addEventListener('input', () => input.classList.remove('bad'));
}

const penBtn = $('#penBtn');
function updatePenButton() {
  penBtn.dataset.cmd = turtle.penDown ? 'PENUP' : 'PENDOWN';
  penBtn.textContent = turtle.penDown ? '✏️ PENUP' : '✏️ PENDOWN';
}
penBtn.addEventListener('click', () => {
  // decided when its turn comes, in case an earlier tap changed the pen
  doCommand(() => (turtle.penDown ? 'PENUP' : 'PENDOWN'));
});
// keep the pen button honest when a program lifts or drops the pen
const setPen = turtle.setPen.bind(turtle);
turtle.setPen = (down) => { setPen(down); updatePenButton(); };
const reset = turtle.reset.bind(turtle);
turtle.reset = () => { reset(); updatePenButton(); };

const colorBox = $('#colors');
for (const name of ['black', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink']) {
  const b = document.createElement('button');
  b.style.background = COLORS[name];
  b.title = name;
  b.setAttribute('aria-label', `SETPENCOLOR ${name}`);
  b.addEventListener('click', () => doCommand(`SETPENCOLOR ${name}`));
  colorBox.appendChild(b);
}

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
function saveThumb() {
  if (!project) return;
  project.thumb = view.thumbnail();
  saveNow();
}

$('#code').addEventListener('input', () => {
  clearMessage();
  saveSoon();
});
$('#projectName').addEventListener('input', saveSoon);
$('#projectName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

async function openProject(p) {
  engine.stop();
  saveNow();
  project = p;
  projects.setCurrentId(p.id);
  $('#projectName').value = p.name;
  editor.value = p.source;
  clearMessage();
  turtle.reset();
  view.resetView();
  // Show the picture the program makes. Give up quietly if it runs forever.
  if (p.source.trim()) {
    programRunning = true;
    await engine.run(p.source, { speed: 'instant', timeLimit: 2000 });
  }
}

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
    const exp = document.createElement('button');
    exp.className = 'tool';
    exp.textContent = 'Save as file';
    exp.addEventListener('click', () => projects.exportFile(projects.get(p.id)));
    const del = document.createElement('button');
    del.className = 'tool';
    del.textContent = 'Throw away';
    del.addEventListener('click', () => {
      if (!confirm(`Throw away "${p.name}"? It can't be brought back.`)) return;
      projects.remove(p.id);
      if (project && project.id === p.id) {
        const rest = projects.list();
        project = null;
        openProject(rest[0] || projects.create());
      }
      showProjects();
    });
    actions.append(exp, del);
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

// Ask the browser not to clear our storage when space runs low.
navigator.storage?.persist?.().catch(() => {});

// Work offline once loaded (only on https or localhost).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
