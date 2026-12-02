// Projects live in the browser's local storage on this device.
// Each one is { v, id, name, source, thumb, created, updated }.
// The program itself is plain text, and can be saved out as a .logo file.

const KEY = 'turtle.projects.v1'; // the storage key; each project has its own version, v
const VERSION = 1;

// Names are two friendly words, so nobody has to type one.
const FIRST = ['Sleepy', 'Purple', 'Bouncy', 'Golden', 'Fuzzy', 'Zippy', 'Giant', 'Tiny',
  'Sparkly', 'Brave', 'Wobbly', 'Snowy', 'Sunny', 'Stripy', 'Spotty', 'Swirly', 'Speedy',
  'Gentle', 'Shiny', 'Jolly', 'Curly', 'Dizzy', 'Fluffy', 'Mighty', 'Quiet', 'Rainbow',
  'Rocket', 'Silver', 'Starry', 'Windy', 'Cozy', 'Happy', 'Frosty', 'Twisty', 'Cheerful', 'Polka'];
const SECOND = ['Comet', 'Walrus', 'Tractor', 'Glider', 'Dragon', 'Penguin', 'Robot', 'Volcano',
  'Pancake', 'Otter', 'Rocket', 'Kite', 'Turtle', 'Zeppelin', 'Dinosaur', 'Moon', 'Pebble',
  'Snail', 'Owl', 'Submarine', 'Biplane', 'Starfish', 'Bulldozer', 'Hedgehog', 'Waffle',
  'Lighthouse', 'Octopus', 'Balloon', 'Puffin', 'Spaceship', 'Flamingo', 'Seaplane',
  'Pretzel', 'Rainbow', 'Teapot', 'Jellyfish'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function randomName(taken = new Set()) {
  for (let i = 0; i < 50; i++) {
    const a = pick(FIRST);
    const b = pick(SECOND);
    const name = `${a} ${b}`;
    if (a !== b && !taken.has(name)) return name;
  }
  return `${pick(FIRST)} ${pick(SECOND)} ${Math.floor(Math.random() * 100)}`;
}

// Bring a saved project up to date without losing anything.
function upgrade(p) {
  if (!p) return p;
  if (!p.v) {
    p.v = VERSION;
    p.created = p.created ?? p.updated ?? Date.now();
  }
  return p;
}

const CURRENT = 'turtle.current';

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

function write(all) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch (e) {
    console.warn('Could not save projects', e);
    return false;
  }
}

export function list() {
  return Object.values(read()).map(upgrade).sort((a, b) => b.updated - a.updated);
}

export function get(id) {
  return upgrade(read()[id] || null);
}

export function names() {
  return new Set(Object.values(read()).map((p) => p.name));
}

export function save(project) {
  const all = read();
  all[project.id] = { ...project, updated: Date.now() };
  return write(all);
}

export function remove(id) {
  const all = read();
  delete all[id];
  write(all);
}

export function create({ name, source = '', thumb = null } = {}) {
  const all = read();
  if (!name) name = randomName(new Set(Object.values(all).map((p) => p.name)));
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const now = Date.now();
  const project = { v: VERSION, id, name, source, thumb, created: now, updated: now };
  all[id] = project;
  write(all);
  return project;
}

// A copy to experiment on, keeping the original safe.
export function duplicate(id) {
  const p = get(id);
  if (!p) return null;
  return create({ name: `${p.name} copy`, source: p.source, thumb: p.thumb });
}

export function currentId() {
  try { return localStorage.getItem(CURRENT); } catch { return null; }
}

export function setCurrentId(id) {
  try { localStorage.setItem(CURRENT, id); } catch { /* fine */ }
}

export async function importFile(file) {
  const source = await file.text();
  const name = file.name.replace(/\.(logo|txt|lgo)$/i, '') || undefined;
  return create({ name, source });
}
