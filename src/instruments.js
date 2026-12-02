// Touch instruments for changing numbers by hand: an angle dial, a ruler,
// a stepper, a colour picker, and a number pad for exact values.
//
// Each one calls onInput(value, phase) as it's used. phase is 'start' when a
// gesture begins, 'input' while it moves, and 'end' when it's let go, so the
// app can record one undo step per gesture while still redrawing live.

import { COLORS, hslString } from './geometry.js';

const SVG = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, parent) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.appendChild(el);
  return el;
}

// Point at angle a (degrees, 0 = up, clockwise) and radius r.
const polar = (a, r) => {
  const rad = (a * Math.PI) / 180;
  return [r * Math.sin(rad), -r * Math.cos(rad)];
};

const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

function plural(n, word) {
  return n === 1 ? `1 ${word}` : `${n} ${word}s`;
}

// ---------------------------------------------------------------------------
// Angle dial. The value is a turn: positive is clockwise (RIGHT), negative is
// anticlockwise (LEFT). It can go past 360: a whole turn still counts.

export const ANGLE_SNAPS = [0, 15, 30, 45, 60, 72, 90, 120, 135, 144, 180, 270, 360];

export function snapAngle(raw, tolerance = 4) {
  const sign = raw < 0 ? -1 : 1;
  const a = Math.abs(raw);
  const turns = Math.floor(a / 360);
  for (const s of ANGLE_SNAPS) {
    for (const base of [turns * 360, (turns - 1) * 360]) {
      if (base < 0) continue;
      const target = base + s;
      if (Math.abs(a - target) <= tolerance) return sign * target;
    }
  }
  return sign * Math.round(a);
}

export class AngleDial {
  // amount: true makes it just "how much", with no direction: a plain slice,
  // never negative. That's for the pad, where the LEFT and RIGHT buttons
  // either side each show their own way of turning (see TurnIcon).
  constructor(el, { value = 90, amount = false, onInput = () => {} } = {}) {
    this.el = el;
    this.amount = amount; // the value is a size, not signed
    this.value = amount ? Math.abs(value) : value;
    this.onInput = onInput;
    el.classList.add('dial');
    el.classList.toggle('amount', amount);

    const svg = svgEl('svg', { viewBox: '-100 -100 200 200', class: 'dial-svg' }, el);
    this.svg = svg;
    svgEl('circle', { r: 84, class: 'dial-face' }, svg);
    const ticks = svgEl('g', { class: 'dial-ticks' }, svg);
    for (let a = 0; a < 360; a += 15) {
      const major = a % 90 === 0;
      const [x1, y1] = polar(a, major ? 70 : 76);
      const [x2, y2] = polar(a, 84);
      svgEl('line', { x1, y1, x2, y2, class: major ? 'major' : '' }, ticks);
    }
    this.turnsGroup = svgEl('g', { class: 'dial-turns' }, svg);
    const side = (cls) => ({
      wedge: svgEl('path', { class: `dial-wedge ${cls}` }, svg),
      arc: svgEl('path', { class: `dial-arc ${cls}` }, svg),
      arrow: svgEl('path', { class: `dial-arrow ${cls}` }, svg),
    });
    this.sides = [side('')];
    const [sx, sy] = polar(0, 84);
    svgEl('line', { x1: 0, y1: 0, x2: sx, y2: sy, class: 'dial-start' }, svg);
    this.rays = this.sides.map(() => svgEl('line', { x1: 0, y1: 0, class: 'dial-ray' }, svg));
    // a little turtle in the middle, facing the way it starts
    const t = svgEl('g', { class: 'dial-turtle' }, svg);
    svgEl('ellipse', { cx: 0, cy: -11, rx: 4, ry: 5 }, t);
    svgEl('ellipse', { cx: 0, cy: 1, rx: 8, ry: 10 }, t);
    this.handles = this.sides.map(() => svgEl('circle', { r: 11, class: 'dial-handle' }, svg));

    this.label = document.createElement('button');
    this.label.className = 'dial-value';
    this.label.type = 'button';
    el.appendChild(this.label);
    this.label.addEventListener('click', () => {
      openKeypad({
        title: 'How far to turn?',
        value: Math.abs(this.value),
        onDone: (n) => {
          const v = (this.value < 0 ? -1 : 1) * n;
          this.onInput(v, 'start');
          this.set(v);
          this.onInput(v, 'end');
        },
      });
    });

    this.render();
    this.setupDrag();
  }

  set(v) {
    this.value = this.amount ? Math.abs(v) : v;
    this.render();
  }

  render() {
    const v = this.value;
    const a = Math.abs(v);
    const turns = Math.floor(a / 360);
    const rem = a - turns * 360;
    const R = 62;

    this.turnsGroup.textContent = '';
    for (let i = 0; i < Math.min(turns, 4); i++) {
      svgEl('circle', { r: R - 8 * (i + 1), class: 'dial-fullturn' }, this.turnsGroup);
    }

    const signs = [v < 0 ? -1 : 1];
    signs.forEach((sign, k) => {
      const els = this.sides[k];
      const end = sign * rem;
      const [ex, ey] = polar(end, R);
      const large = rem > 180 ? 1 : 0;
      const sweep = sign > 0 ? 1 : 0;
      if (rem > 0.01) {
        els.arc.setAttribute('d', `M 0 ${-R} A ${R} ${R} 0 ${large} ${sweep} ${ex} ${ey}`);
        els.wedge.setAttribute('d', `M 0 0 L 0 ${-R} A ${R} ${R} 0 ${large} ${sweep} ${ex} ${ey} Z`);
        // arrowhead at the end of the arc, pointing along it
        const tangent = end + sign * 90;
        const [tx, ty] = polar(tangent, 9);
        const [lx, ly] = polar(end, 5);
        els.arrow.setAttribute('d', `M ${ex + tx} ${ey + ty} L ${ex + lx} ${ey + ly} L ${ex - lx} ${ey - ly} Z`);
      } else {
        els.arc.setAttribute('d', '');
        els.wedge.setAttribute('d', '');
        els.arrow.setAttribute('d', '');
      }
      const [hx, hy] = polar(end, 84);
      this.rays[k].setAttribute('x2', hx);
      this.rays[k].setAttribute('y2', hy);
      this.handles[k].setAttribute('cx', hx);
      this.handles[k].setAttribute('cy', hy);
    });
    this.el.classList.toggle('left', !this.amount && v < 0);

    let extra = '';
    if (turns > 0) extra = rem ? `${plural(turns, 'whole turn')} and ${Math.round(rem)}°` : plural(turns, 'whole turn');
    const dir = this.amount ? '' : (v < 0 ? '↺ left' : '↻ right');
    const sub = [dir, extra].filter(Boolean).join(' · ');
    this.label.innerHTML = `<b>${Math.round(a)}°</b>${sub ? `<span>${sub}</span>` : ''}`;
  }

  setupDrag() {
    const svg = this.svg;
    let last = null;
    const angleAt = (e) => {
      const r = svg.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      return (Math.atan2(dx, -dy) * 180) / Math.PI;
    };
    let raw = 0;
    svg.addEventListener('pointerdown', (e) => {
      svg.setPointerCapture(e.pointerId);
      const phi = angleAt(e);
      // jump to the touched angle, choosing the version nearest the current value
      const from = this.value;
      raw = from + wrap180(phi - from);
      last = phi;
      this.onInput(this.value, 'start');
      this.update(raw);
    });
    svg.addEventListener('pointermove', (e) => {
      if (last === null) return;
      const phi = angleAt(e);
      raw += wrap180(phi - last);
      last = phi;
      this.update(raw);
    });
    const end = () => {
      if (last === null) return;
      last = null;
      this.onInput(this.value, 'end');
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  }

  update(raw) {
    let v = snapAngle(raw);
    if (this.amount) v = Math.max(0, v);
    if (v === this.value) return;
    this.set(v);
    this.onInput(v, 'input');
  }
}

// ---------------------------------------------------------------------------
// TurnIcon. A small picture for a LEFT or RIGHT button: the turtle, facing
// the way it's facing on the drawing, and an arrow curving round the way it
// will turn, as far as it will turn.

export class TurnIcon {
  constructor(el, sign) {
    this.sign = sign;
    const cls = sign < 0 ? 'left' : '';
    const root = svgEl('svg', { viewBox: '-50 -50 100 100', class: `turn-icon ${cls}`, 'aria-hidden': 'true' }, el);
    // everything turns with the turtle, so the arrow curves the way it
    // really will on the drawing
    const svg = svgEl('g', {}, root);
    this.g = svg;
    const [sx, sy] = polar(0, 44);
    svgEl('line', { x1: 0, y1: 0, x2: sx, y2: sy, class: 'dial-start' }, svg);
    this.wedge = svgEl('path', { class: `dial-wedge ${cls}` }, svg);
    this.full = svgEl('circle', { r: 36, class: `dial-fullturn ${cls}` }, svg);
    this.arc = svgEl('path', { class: `dial-arc ${cls}` }, svg);
    this.arrow = svgEl('path', { class: `dial-arrow ${cls}` }, svg);
    this.turtle = svgEl('g', { class: 'dial-turtle' }, svg);
    svgEl('ellipse', { cx: 0, cy: -11, rx: 4, ry: 5 }, this.turtle);
    svgEl('ellipse', { cx: 0, cy: 1, rx: 8, ry: 10 }, this.turtle);
  }

  set(amount, heading = 0) {
    this.g.setAttribute('transform', `rotate(${heading})`);
    const R = 36;
    const sign = this.sign;
    const rem = amount % 360;
    this.full.style.display = amount >= 360 ? '' : 'none';
    const end = sign * rem;
    const [ex, ey] = polar(end, R);
    const large = rem > 180 ? 1 : 0;
    const sweep = sign > 0 ? 1 : 0;
    if (rem > 0.01) {
      this.arc.setAttribute('d', `M 0 ${-R} A ${R} ${R} 0 ${large} ${sweep} ${ex} ${ey}`);
      this.wedge.setAttribute('d', `M 0 0 L 0 ${-R} A ${R} ${R} 0 ${large} ${sweep} ${ex} ${ey} Z`);
      const [tx, ty] = polar(end + sign * 90, 12);
      const [lx, ly] = polar(end, 7);
      this.arrow.setAttribute('d', `M ${ex + tx} ${ey + ty} L ${ex + lx} ${ey + ly} L ${ex - lx} ${ey - ly} Z`);
    } else {
      for (const p of [this.arc, this.wedge, this.arrow]) p.setAttribute('d', '');
    }
    // the turtle faces the way it will end up
    this.turtle.setAttribute('transform', `rotate(${end})`);
  }
}

// ---------------------------------------------------------------------------
// Ruler. A length from 0 upwards. Dragging past the end makes the ruler
// longer, so there's no maximum.

const NICE = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
const niceRange = (v) => NICE.find((n) => n >= v * 1.2) ?? NICE[NICE.length - 1];

export class Ruler {
  constructor(el, { value = 50, onInput = () => {} } = {}) {
    this.el = el;
    this.value = value;
    this.range = niceRange(value);
    this.onInput = onInput;
    el.classList.add('ruler');
    this.svg = svgEl('svg', { class: 'ruler-svg' }, el);
    this.label = document.createElement('button');
    this.label.type = 'button';
    this.label.className = 'ruler-value';
    el.appendChild(this.label);
    this.label.addEventListener('click', () => {
      openKeypad({
        title: 'How far?',
        value: this.value,
        onDone: (n) => {
          this.onInput(n, 'start');
          this.set(n, true);
          this.onInput(n, 'end');
        },
      });
    });
    new ResizeObserver(() => this.render()).observe(el);
    this.setupDrag();
  }

  set(v, refit = false) {
    this.value = v;
    if (refit || v > this.range) this.range = niceRange(v);
    this.render();
  }

  geometry() {
    const w = this.el.clientWidth || 300;
    return { w, x0: 14, x1: w - 84 }; // room on the right for the number
  }

  tickStep() {
    return [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((s) => this.range / s <= 10);
  }

  render() {
    const { w, x0, x1 } = this.geometry();
    const H = 64;
    const svg = this.svg;
    svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', H);
    svg.textContent = '';
    const xOf = (v) => x0 + (v / this.range) * (x1 - x0);
    const base = 44;

    svgEl('rect', { x: x0, y: base - 6, width: x1 - x0, height: 12, rx: 6, class: 'ruler-track' }, svg);
    svgEl('rect', { x: x0, y: base - 6, width: Math.max(0, xOf(Math.min(this.value, this.range)) - x0), height: 12, rx: 6, class: 'ruler-fill' }, svg);
    const step = this.tickStep();
    const minor = step / 5 >= 1 ? step / 5 : step / 2;
    for (let v = 0; v <= this.range + 1e-9; v += minor) {
      const major = Math.abs(v / step - Math.round(v / step)) < 1e-9;
      const x = xOf(v);
      svgEl('line', { x1: x, x2: x, y1: base - 6 - (major ? 10 : 5), y2: base - 6, class: major ? 'ruler-major' : 'ruler-minor' }, svg);
      if (major) {
        const t = svgEl('text', { x, y: base - 20, class: 'ruler-num' }, svg);
        t.textContent = String(Math.round(v));
      }
    }
    svgEl('circle', { cx: x0, cy: base, r: 4, class: 'ruler-origin' }, svg);
    svgEl('circle', { cx: xOf(Math.min(this.value, this.range)), cy: base, r: 13, class: 'ruler-handle' }, svg);
    this.label.textContent = String(Math.round(this.value * 10) / 10);
  }

  setupDrag() {
    const svg = this.svg;
    let dragging = false;
    let lastGrow = 0;
    const valueAt = (e) => {
      const r = svg.getBoundingClientRect();
      const { x0, x1 } = this.geometry();
      const px = e.clientX - r.left;
      const raw = Math.max(0, ((px - x0) / (x1 - x0)) * this.range);
      // grow the ruler when pushing against its end
      const now = performance.now();
      if (px > x1 - 6 && now - lastGrow > 350 && this.range < NICE[NICE.length - 1]) {
        this.range = NICE[NICE.indexOf(this.range) + 1] ?? this.range * 2;
        lastGrow = now;
      }
      const step = this.tickStep();
      const pxPerUnit = (x1 - x0) / this.range;
      const near = Math.round(raw / step) * step;
      if (Math.abs(raw - near) * pxPerUnit < 9) return near;
      const fine = step >= 10 ? 1 : 0.5;
      return Math.round(raw / fine) * fine;
    };
    svg.addEventListener('pointerdown', (e) => {
      svg.setPointerCapture(e.pointerId);
      dragging = true;
      this.onInput(this.value, 'start');
      this.update(valueAt(e));
    });
    svg.addEventListener('pointermove', (e) => {
      if (dragging) this.update(valueAt(e));
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      // shrink back if the ruler has become much longer than needed
      if (this.value < this.range * 0.25 && this.range > 100) this.range = niceRange(this.value);
      this.render();
      this.onInput(this.value, 'end');
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  }

  update(v) {
    if (v === this.value) { this.render(); return; }
    this.value = v;
    this.render();
    this.onInput(v, 'input');
  }
}

// ---------------------------------------------------------------------------
// Stepper: − value +. Hold a button to keep going, drag the number sideways
// to scrub through values quickly, tap the number to type it on a number pad.

export class Stepper {
  constructor(el, { value = 0, min = -Infinity, max = Infinity, integer = true, title = 'Number', onInput = () => {} } = {}) {
    this.el = el;
    this.value = value;
    this.min = min;
    this.max = max;
    this.integer = integer;
    this.onInput = onInput;
    el.classList.add('stepper');
    el.innerHTML = '<button type="button" class="step-minus" aria-label="less">−</button>'
      + '<button type="button" class="step-value"></button>'
      + '<button type="button" class="step-plus" aria-label="more">+</button>';
    this.valueBtn = el.querySelector('.step-value');
    this.render();

    for (const [sel, delta] of [['.step-minus', -1], ['.step-plus', 1]]) {
      const b = el.querySelector(sel);
      let timer = null;
      const stop = () => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        this.onInput(this.value, 'end');
      };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onInput(this.value, 'start');
        this.bump(delta);
        let wait = 400;
        const again = () => {
          this.bump(delta);
          wait = Math.max(40, wait * 0.8);
          timer = setTimeout(again, wait);
        };
        timer = setTimeout(again, wait);
      });
      b.addEventListener('pointerup', stop);
      b.addEventListener('pointerleave', stop);
      b.addEventListener('pointercancel', stop);
    }

    // drag sideways on the number to scrub; a plain tap opens the number pad
    const v = this.valueBtn;
    let start = null;
    v.addEventListener('pointerdown', (e) => {
      v.setPointerCapture(e.pointerId);
      start = { x: e.clientX, value: this.value, moved: false };
    });
    v.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      if (!start.moved && Math.abs(dx) < 6) return;
      if (!start.moved) { start.moved = true; this.onInput(this.value, 'start'); }
      const steps = Math.sign(dx) * Math.floor(Math.abs(dx) / 8) ** 1.25;
      this.setClamped(start.value + Math.round(steps), true);
    });
    v.addEventListener('pointerup', () => {
      if (!start) return;
      const moved = start.moved;
      start = null;
      if (moved) { this.onInput(this.value, 'end'); return; }
      openKeypad({
        title,
        value: this.value,
        allowNegative: this.min < 0,
        allowDecimal: !this.integer,
        onDone: (n) => {
          this.onInput(this.value, 'start');
          this.setClamped(n, true);
          this.onInput(this.value, 'end');
        },
      });
    });
    v.addEventListener('pointercancel', () => {
      if (start?.moved) this.onInput(this.value, 'end');
      start = null;
    });
  }

  bump(delta) {
    this.setClamped(this.value + delta, true);
  }

  setClamped(n, emit) {
    let v = Math.min(this.max, Math.max(this.min, n));
    v = this.integer ? Math.round(v) : Math.round(v * 10) / 10;
    if (v === this.value) return;
    this.value = v;
    this.render();
    if (emit) this.onInput(v, 'input');
  }

  set(v) {
    this.value = v;
    this.render();
  }

  render() {
    this.valueBtn.textContent = String(this.value);
  }
}

// ---------------------------------------------------------------------------
// Colour picker: a ring of hues (hue is an angle, 0 at the top, going
// clockwise just like the turtle's heading), sliders for how colourful and
// how light, and the named colours as presets.
//
// value is { name: 'red' } or { hsl: [h, s, l] }.

export const PRESETS = ['black', 'gray', 'white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown'];

export function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export function colorCss(value) {
  if (value.name) return COLORS[value.name];
  return hslString(...value.hsl);
}

export class ColorPicker {
  constructor(el, { value = { name: 'black' }, size = 3, onInput = () => {} } = {}) {
    this.el = el;
    this.onInput = onInput;
    this.size = size;
    el.classList.add('picker');
    el.innerHTML = `
      <div class="picker-main">
        <div class="hue-ring"><div class="hue-hole"><svg class="stroke-preview" viewBox="0 0 100 60"><path d="M10 45 C 30 5, 70 5, 90 45"/></svg></div><div class="hue-handle"></div></div>
        <div class="picker-sliders">
          <label>Colorful<input type="range" min="0" max="100" class="sat"></label>
          <label>Light<input type="range" min="0" max="100" class="light"></label>
          <div class="picker-readout"></div>
        </div>
      </div>
      <div class="presets"></div>`;
    this.ring = el.querySelector('.hue-ring');
    this.handle = el.querySelector('.hue-handle');
    this.sat = el.querySelector('.sat');
    this.light = el.querySelector('.light');
    this.readout = el.querySelector('.picker-readout');
    this.path = el.querySelector('.stroke-preview path');

    const presets = el.querySelector('.presets');
    for (const name of PRESETS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.style.background = COLORS[name];
      b.title = name;
      b.setAttribute('aria-label', name);
      b.dataset.name = name;
      b.addEventListener('click', () => {
        this.onInput(this.value, 'start');
        this.set({ name });
        this.onInput(this.value, 'end');
      });
      presets.appendChild(b);
    }

    const fromSliders = (phase) => {
      const [h] = this.hsl();
      this.set({ hsl: [h, Number(this.sat.value), Number(this.light.value)] });
      this.onInput(this.value, phase);
    };
    for (const s of [this.sat, this.light]) {
      s.addEventListener('pointerdown', () => this.onInput(this.value, 'start'));
      s.addEventListener('input', () => fromSliders('input'));
      s.addEventListener('change', () => fromSliders('end'));
    }

    let dragging = false;
    const hueAt = (e) => {
      const r = this.ring.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      let h = (Math.atan2(dx, -dy) * 180) / Math.PI;
      h = ((h % 360) + 360) % 360;
      // gentle snap to every 30 degrees (red, orange, yellow, ...)
      const near = Math.round(h / 30) * 30;
      if (Math.abs(h - near) < 4) h = near % 360;
      return Math.round(h);
    };
    const setHue = (e, phase) => {
      const [, s, l] = this.hsl();
      // picking a hue from a grey makes it colourful
      this.set({ hsl: [hueAt(e), s < 15 ? 80 : s, l < 10 || l > 90 ? 50 : l] });
      this.onInput(this.value, phase);
    };
    this.ring.addEventListener('pointerdown', (e) => {
      this.ring.setPointerCapture(e.pointerId);
      dragging = true;
      this.onInput(this.value, 'start');
      setHue(e, 'input');
    });
    this.ring.addEventListener('pointermove', (e) => { if (dragging) setHue(e, 'input'); });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      this.onInput(this.value, 'end');
    };
    this.ring.addEventListener('pointerup', end);
    this.ring.addEventListener('pointercancel', end);

    this.set(value);
  }

  hsl() {
    return this.value.name ? hexToHsl(COLORS[this.value.name]) : this.value.hsl;
  }

  setSize(size) {
    this.size = size;
    this.render();
  }

  set(value) {
    this.value = value;
    this.render();
  }

  render() {
    const [h, s, l] = this.hsl();
    const css = colorCss(this.value);
    const [x, y] = polar(h, 1);
    this.handle.style.left = `${50 + x * 43}%`;
    this.handle.style.top = `${50 + y * 43}%`;
    this.handle.style.background = hslString(h, 80, 50);
    this.sat.value = s;
    this.light.value = l;
    this.sat.style.background = `linear-gradient(to right, ${hslString(h, 0, l)}, ${hslString(h, 100, l)})`;
    this.light.style.background = `linear-gradient(to right, #000, ${hslString(h, s, 50)}, #fff)`;
    this.path.style.stroke = css;
    this.path.style.strokeWidth = Math.min(24, Math.max(1, this.size));
    this.readout.textContent = this.value.name ? this.value.name : `HSL ${h} ${s} ${l}`;
    for (const b of this.el.querySelectorAll('.presets button')) {
      b.classList.toggle('on', b.dataset.name === this.value.name);
    }
  }
}

// ---------------------------------------------------------------------------
// Number pad, for typing an exact number without the keyboard.

export function openKeypad({ title = 'Number', value = 0, allowNegative = false, allowDecimal = false, onDone }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'keypad';
  let text = '';
  dlg.innerHTML = `<div class="keypad-title"></div><div class="keypad-display"></div><div class="keypad-keys"></div>`;
  dlg.querySelector('.keypad-title').textContent = title;
  const display = dlg.querySelector('.keypad-display');
  const keys = dlg.querySelector('.keypad-keys');
  const show = () => {
    display.textContent = text === '' ? String(value) : text;
    display.classList.toggle('placeholder', text === '');
  };
  const layout = ['7', '8', '9', '4', '5', '6', '1', '2', '3',
    allowNegative ? '±' : '', '0', allowDecimal ? '.' : '', '⌫', 'Cancel', 'OK'];
  for (const k of layout) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = k;
    if (!k) { b.disabled = true; b.className = 'blank'; }
    if (k === 'OK') b.className = 'ok';
    b.addEventListener('click', () => {
      if (k === 'OK') {
        const n = Number(text === '' ? value : text);
        dlg.close();
        if (Number.isFinite(n) && text !== '-' && text !== '.') onDone(n);
      } else if (k === 'Cancel') {
        dlg.close();
      } else if (k === '⌫') {
        text = text.slice(0, -1);
      } else if (k === '±') {
        text = text.startsWith('-') ? text.slice(1) : `-${text}`;
      } else if (k === '.') {
        if (!text.includes('.')) text += text === '' ? '0.' : '.';
      } else if (text.replace(/[-.]/g, '').length < 7) {
        text = text === '0' ? k : text + k;
      }
      show();
    });
    keys.appendChild(b);
  }
  dlg.addEventListener('close', () => dlg.remove());
  document.body.appendChild(dlg);
  show();
  dlg.showModal();
}
