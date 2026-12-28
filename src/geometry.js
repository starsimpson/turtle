// Works out the whole drawing a program makes, all at once, without any
// animation or screen. This is what lets the picture update live while
// numbers are being changed, and later what SVG/PNG export and "which
// instruction drew this line?" are built on.
//
// trace() returns
//   segments: [{ x1, y1, x2, y2, color, size, step }]  the lines, in order
//   steps:    [{ op, args, loc, after }]  every instruction that ran, and
//             the turtle's state right after it
//   state:    where the turtle ends up
//   error:    a LogoError if the program broke part-way (what came before
//             it is still drawn), or null
//   truncated: true if it was still going when the budget ran out

import { parse, run, LogoError } from './logo.js';

export const COLORS = {
  black: '#222222',
  gray: '#868e96',
  grey: '#868e96',
  white: '#ffffff',
  red: '#e03131',
  orange: '#f76707',
  yellow: '#f5c400',
  green: '#2f9e44',
  blue: '#1c7ed6',
  purple: '#7048e8',
  pink: '#e64980',
  brown: '#8d5a2b',
};

export const DEFAULT_SAT = 80;
export const DEFAULT_LIGHT = 50;

// Turn a SETPENCOLOR input into a CSS colour, or null if it isn't one.
//   'red'               a colour name
//   { hsl: [h, s, l] }  from HSL h s l
//   200                 a plain number is a hue (an angle)
export function resolveColor(v) {
  if (typeof v === 'string') return COLORS[v.toLowerCase()] ?? null;
  if (typeof v === 'number' && Number.isFinite(v)) {
    return hslString(((v % 360) + 360) % 360, DEFAULT_SAT, DEFAULT_LIGHT);
  }
  if (v && Array.isArray(v.hsl)) return hslString(...v.hsl);
  return null;
}

export function hslString(h, s, l) {
  const r = (n) => Math.round(n * 10) / 10;
  return `hsl(${r(h)}, ${r(s)}%, ${r(l)}%)`;
}

export function colorNames() {
  return Object.keys(COLORS).filter((c) => c !== 'grey');
}

export function initialState() {
  return { x: 0, y: 0, heading: 0, penDown: true, color: COLORS.black, size: 3, visible: true };
}

// Check an instruction's inputs and apply it to a turtle state.
// Returns the line it drew, if any. Used by trace() and by the animated turtle
// so both agree exactly on what each instruction means.
export function checkArgs(step) {
  const [a] = step.args;
  const needNumber = (name) => {
    if (typeof a !== 'number') throw new LogoError(`${name} needs a number.`, step.loc);
  };
  switch (step.op) {
    case 'FORWARD': case 'BACK': case 'RIGHT': case 'LEFT':
      needNumber(step.op);
      return a;
    case 'SETPENSIZE':
      needNumber('SETPENSIZE');
      if (a <= 0) throw new LogoError('SETPENSIZE needs a number bigger than 0.', step.loc);
      return a;
    case 'SETPENCOLOR': {
      const color = resolveColor(a);
      if (!color) {
        throw new LogoError(`I don't know the color ${a}. I know ${colorNames().join(', ')}.`, step.loc);
      }
      return color;
    }
    default:
      return a;
  }
}

export function trace(source, { maxSteps = 300000, maxMs = Infinity, random } = {}) {
  const result = {
    segments: [], allSegments: [], clears: [], steps: [],
    state: initialState(), error: null, truncated: false,
  };
  let program;
  try {
    program = typeof source === 'string' ? parse(source) : source;
  } catch (e) {
    if (!(e instanceof LogoError)) throw e;
    result.error = e;
    result.parseError = true;
    return result;
  }

  const st = result.state;
  const started = Date.now();
  let ticks = 0;

  const moveTo = (x, y, stepIndex) => {
    if (st.penDown) {
      result.allSegments.push({ x1: st.x, y1: st.y, x2: x, y2: y, color: st.color, size: st.size, step: stepIndex });
    }
    st.x = x;
    st.y = y;
  };

  try {
    for (const step of run(program, { random })) {
      if (++ticks % 512 === 0 && Date.now() - started > maxMs) { result.truncated = true; break; }
      if (step.op === 'TICK') continue;
      if (result.steps.length >= maxSteps) { result.truncated = true; break; }

      const i = result.steps.length;
      const v = checkArgs(step);
      switch (step.op) {
        case 'FORWARD':
        case 'BACK': {
          const d = step.op === 'FORWARD' ? v : -v;
          const rad = (st.heading * Math.PI) / 180;
          moveTo(st.x + d * Math.sin(rad), st.y + d * Math.cos(rad), i);
          break;
        }
        case 'RIGHT': st.heading = norm(st.heading + v); break;
        case 'LEFT': st.heading = norm(st.heading - v); break;
        case 'PENUP': st.penDown = false; break;
        case 'PENDOWN': st.penDown = true; break;
        case 'CLEARSCREEN':
          result.clears.push(i);
          st.x = 0; st.y = 0; st.heading = 0;
          break;
        case 'HOME':
          moveTo(0, 0, i);
          st.heading = 0;
          break;
        case 'HIDETURTLE': st.visible = false; break;
        case 'SHOWTURTLE': st.visible = true; break;
        case 'SETPENCOLOR': st.color = v; break;
        case 'SETPENSIZE': st.size = v; break;
        default: throw new Error(`no geometry for ${step.op}`);
      }
      result.steps.push({ op: step.op, args: step.args, loc: step.loc, via: step.via, after: { ...st } });
    }
  } catch (e) {
    if (!(e instanceof LogoError)) throw e;
    result.error = e;
  }
  const lastClear = result.clears.length ? result.clears[result.clears.length - 1] : -1;
  result.segments = result.allSegments.filter((s) => s.step > lastClear);
  return result;
}

// The turtle's state just before step i runs.
export function stateBefore(result, i) {
  return i <= 0 ? initialState() : result.steps[i - 1].after;
}

// The drawing as it was after the first k steps: for scrubbing through time.
export function partial(result, k) {
  let lastClear = -1;
  for (const c of result.clears) if (c < k) lastClear = c;
  return {
    segments: result.allSegments.filter((s) => s.step > lastClear && s.step < k),
    state: stateBefore(result, k),
  };
}

// Every time the instruction starting at this place in the text ran.
export function instancesOf(result, start) {
  return stepsFrom(result, start, start + 1);
}

// Every step that came from text[a, b): written there, or inside a new word
// that's used there.
export function stepsFrom(result, a, b) {
  const inside = (p) => p >= a && p < b;
  const out = [];
  result.steps.forEach((s, i) => {
    let hit = inside(s.loc.start);
    for (let v = s.via; v && !hit; v = v.up) hit = inside(v.start);
    if (hit) out.push(i);
  });
  return out;
}

function norm(h) {
  return ((h % 360) + 360) % 360;
}

// The smallest box around all the lines (or null if nothing is drawn).
export function bounds(segments) {
  if (!segments.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of segments) {
    const pad = s.size / 2;
    minX = Math.min(minX, s.x1 - pad, s.x2 - pad);
    maxX = Math.max(maxX, s.x1 + pad, s.x2 + pad);
    minY = Math.min(minY, s.y1 - pad, s.y2 - pad);
    maxY = Math.max(maxY, s.y1 + pad, s.y2 + pad);
  }
  return { minX, minY, maxX, maxY };
}

// A small seeded random number generator, so RANDOM draws the same picture
// every time the drawing is redrawn, until Run picks a new seed.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
