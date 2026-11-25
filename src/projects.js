// Projects live in the browser's local storage on this device.
// Each one is { id, name, source, thumb, updated }.
// The program itself is plain text, and can be saved out as a .logo file.

const KEY = 'turtle.projects.v1';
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
  return Object.values(read()).sort((a, b) => b.updated - a.updated);
}

export function get(id) {
  return read()[id] || null;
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

export function create({ name, source = '' } = {}) {
  const all = read();
  const names = new Set(Object.values(all).map((p) => p.name));
  if (!name) {
    let n = 1;
    while (names.has(`Project ${n}`)) n++;
    name = `Project ${n}`;
  }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const project = { id, name, source, thumb: null, updated: Date.now() };
  all[id] = project;
  write(all);
  return project;
}

export function currentId() {
  try { return localStorage.getItem(CURRENT); } catch { return null; }
}

export function setCurrentId(id) {
  try { localStorage.setItem(CURRENT, id); } catch { /* fine */ }
}

export function exportFile(project) {
  const blob = new Blob([project.source], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${project.name.replace(/[^\w\- ]+/g, '').trim() || 'project'}.logo`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export async function importFile(file) {
  const source = await file.text();
  const name = file.name.replace(/\.(logo|txt|lgo)$/i, '') || undefined;
  return create({ name, source });
}
