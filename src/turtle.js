// The on-screen turtle.
//
// VirtualTurtle is a "device": it knows how to move, turn and draw, and does
// it with animation. A physical turtle robot can later offer the same methods
// (forward, turn, setPen, ...) and the engine won't know the difference.
//
// Units: 1 step = 1 unit. Heading 0 points up, and RIGHT turns clockwise,
// the same as classic Logo. (For a robot we might say 1 unit = 1 millimetre.)

export { COLORS } from './geometry.js';
import { COLORS } from './geometry.js';

export class VirtualTurtle {
  constructor(view) {
    this.view = view;
    view.turtle = this;
    this.speed = { move: 300, turn: 540 }; // units/sec and degrees/sec; Infinity = instant
    this.generation = 0; // bumped by stop(); animations from before then end
    this.reset();
  }

  // ---- device interface ----

  reset() {
    this.x = 0;
    this.y = 0;
    this.heading = 0;
    this.penDown = true;
    this.color = COLORS.black;
    this.size = 3;
    this.visible = true;
    this.segments = [];
    this.view.redraw();
  }

  // Show a finished drawing all at once (from geometry.trace).
  load(result) {
    this.generation++;
    Object.assign(this, {
      x: result.state.x,
      y: result.state.y,
      heading: result.state.heading,
      penDown: result.state.penDown,
      color: result.state.color,
      size: result.state.size,
      visible: result.state.visible,
    });
    this.segments = result.segments;
    this.view.redraw();
  }

  clear() {
    this.segments = [];
    this.x = 0;
    this.y = 0;
    this.heading = 0;
    this.view.redraw();
  }

  async forward(distance) {
    const rad = (this.heading * Math.PI) / 180;
    return this.moveTo(this.x + distance * Math.sin(rad), this.y + distance * Math.cos(rad));
  }

  async moveTo(tx, ty) {
    const x0 = this.x;
    const y0 = this.y;
    const seg = this.penDown
      ? { x1: x0, y1: y0, x2: x0, y2: y0, color: this.color, size: this.size }
      : null;
    if (seg) this.segments.push(seg);
    const dist = Math.hypot(tx - x0, ty - y0);
    await this.animate(dist / this.speed.move, (t) => {
      const nx = x0 + (tx - x0) * t;
      const ny = y0 + (ty - y0) * t;
      if (seg) {
        this.view.drawLine(seg.x2, seg.y2, nx, ny, seg.color, seg.size);
        seg.x2 = nx;
        seg.y2 = ny;
      }
      this.x = nx;
      this.y = ny;
      this.view.drawTurtle();
    });
  }

  async turn(degrees) {
    const h0 = this.heading;
    await this.animate(Math.abs(degrees) / this.speed.turn, (t) => {
      this.heading = h0 + degrees * t;
      this.view.drawTurtle();
    });
    this.heading = ((this.heading % 360) + 360) % 360;
  }

  async home() {
    await this.moveTo(0, 0);
    this.heading = 0;
    this.view.drawTurtle();
  }

  setPen(down) {
    this.penDown = down;
    this.view.drawTurtle();
  }

  setColor(color) {
    this.color = color;
    this.view.drawTurtle();
  }

  setSize(size) {
    this.size = size;
  }

  setVisible(visible) {
    this.visible = visible;
    this.view.drawTurtle();
  }

  stop() {
    this.generation++;
  }

  // ---- animation ----

  // Calls update(t) with t going from 0 to 1 over `seconds`, one call per
  // animation frame. Finishes early (leaving things part-way) if stopped.
  animate(seconds, update) {
    if (!(seconds > 0) || !Number.isFinite(seconds)) {
      update(1);
      return Promise.resolve();
    }
    const gen = this.generation;
    return new Promise((resolve) => {
      const start = performance.now();
      const frame = (now) => {
        if (this.generation !== gen) return resolve();
        const t = Math.min(1, (now - start) / (seconds * 1000));
        update(t);
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }
}

// ---------------------------------------------------------------------------
// Drawing on three stacked canvases: grid, picture, turtle.

const TINTS = {
  turtle: { legs: '#a9d86e', shell: '#3fae6a', edge: '#1d5b45', lines: 'rgba(222, 250, 205, 0.75)' },
  left: { legs: '#a5d8ff', shell: '#4dabf7', edge: '#1864ab', lines: 'rgba(24, 100, 171, 0.55)' },
  right: { legs: '#b2f2bb', shell: '#51cf66', edge: '#2b8a3e', lines: 'rgba(43, 138, 62, 0.55)' },
};

export class CanvasView {
  constructor(container) {
    this.container = container;
    this.gridCanvas = this.makeCanvas('grid');
    this.drawCanvas = this.makeCanvas('drawing');
    this.turtleCanvas = this.makeCanvas('turtle');
    this.grid = this.gridCanvas.getContext('2d');
    this.ink = this.drawCanvas.getContext('2d');
    this.top = this.turtleCanvas.getContext('2d');
    this.turtle = null;
    this.showGrid = false;
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
    this.setupGestures();
  }

  makeCanvas(name) {
    const c = document.createElement('canvas');
    c.className = `layer layer-${name}`;
    this.container.appendChild(c);
    return c;
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = r.width;
    this.h = r.height;
    for (const c of [this.gridCanvas, this.drawCanvas, this.turtleCanvas]) {
      c.width = Math.round(r.width * this.dpr);
      c.height = Math.round(r.height * this.dpr);
    }
    this.redraw();
  }

  // world (turtle units, y up) -> CSS pixels
  sx(x) { return this.w / 2 + this.panX + x * this.scale; }
  sy(y) { return this.h / 2 + this.panY - y * this.scale; }

  redraw() {
    this.drawGrid();
    const ctx = this.ink;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.turtle) {
      const f = this.focus;
      if (!f) {
        for (const s of this.turtle.segments) this.drawLine(s.x1, s.y1, s.x2, s.y2, s.color, s.size);
      } else {
        // Fade everything, then draw the lines the chosen instruction made on
        // top, with a glow so even thin lines stand out.
        ctx.globalAlpha = 0.22;
        for (const s of this.turtle.segments) this.drawLine(s.x1, s.y1, s.x2, s.y2, s.color, s.size);
        ctx.globalAlpha = 1;
        const mine = this.turtle.segments.filter((s) => f.steps.has(s.step));
        for (const s of mine) this.drawLine(s.x1, s.y1, s.x2, s.y2, 'rgba(255, 212, 59, 0.85)', s.size + 8 / this.scale);
        for (const s of mine) this.drawLine(s.x1, s.y1, s.x2, s.y2, s.color, s.size);
      }
    }
    this.drawTurtle();
  }

  drawLine(x1, y1, x2, y2, color, size) {
    const ctx = this.ink;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.5, size * this.scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.sx(x1), this.sy(y1));
    ctx.lineTo(this.sx(x2), this.sy(y2));
    ctx.stroke();
  }

  drawGrid() {
    const ctx = this.grid;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.showGrid) return;

    // Pick a spacing that's never too cramped on screen: 10, 50, 100, 500...
    const steps = [10, 50, 100, 500, 1000, 5000, 10000];
    const step = steps.find((s) => s * this.scale >= 28) ?? steps[steps.length - 1];
    const left = -(this.w / 2 + this.panX) / this.scale;
    const right = (this.w / 2 - this.panX) / this.scale;
    const bottom = -(this.h / 2 - this.panY) / this.scale;
    const topY = (this.h / 2 + this.panY) / this.scale;

    ctx.lineWidth = 1;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#9aa4ae';
    for (let x = Math.ceil(left / step) * step; x <= right; x += step) {
      ctx.strokeStyle = x === 0 ? '#9aa4ae' : '#e4e8ec';
      ctx.beginPath();
      ctx.moveTo(Math.round(this.sx(x)) + 0.5, 0);
      ctx.lineTo(Math.round(this.sx(x)) + 0.5, this.h);
      ctx.stroke();
      if (x !== 0) ctx.fillText(String(x), this.sx(x) + 3, this.sy(0) - 4);
    }
    for (let y = Math.ceil(bottom / step) * step; y <= topY; y += step) {
      ctx.strokeStyle = y === 0 ? '#9aa4ae' : '#e4e8ec';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(this.sy(y)) + 0.5);
      ctx.lineTo(this.w, Math.round(this.sy(y)) + 0.5);
      ctx.stroke();
      if (y !== 0) ctx.fillText(String(y), this.sx(0) + 4, this.sy(y) - 3);
    }
  }

  // A preview of what a FORWARD or a turn from the pad would do:
  // { move: 50 } or { turn: -90 }, or null to hide it.
  setGhost(ghost) {
    this.ghost = ghost;
    this.drawTurtle();
  }

  drawGhost(ctx) {
    const t = this.turtle;
    const g = this.ghost;
    if (!t || !g) return;
    const x = this.sx(t.x);
    const y = this.sy(t.y);
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(47, 158, 68, 0.8)';
    if ('move' in g) {
      const rad = (t.heading * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + g.move * this.scale * Math.sin(rad), y - g.move * this.scale * Math.cos(rad));
      ctx.stroke();
    } else if ('turn' in g) {
      const r = 46;
      for (const turn of g.mirror ? [g.turn, -g.turn] : [g.turn]) {
        const a0 = ((t.heading - 90) * Math.PI) / 180;
        const a1 = ((t.heading + turn - 90) * Math.PI) / 180;
        const color = turn < 0 ? '28, 126, 214' : '47, 158, 68';
        ctx.strokeStyle = `rgba(${color}, 0.8)`;
        ctx.fillStyle = `rgba(${color}, 0.12)`;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r, a0, a1, turn < 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 70 * Math.cos(a1), y + 70 * Math.sin(a1));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Which way LEFT and RIGHT would turn the turtle from where it is now:
  // a see-through curved arrow for each, blue for LEFT and green for RIGHT.
  // { amount, pressed: -1 | 0 | 1 }, or null. While a button is held down
  // its own arrow stands out.
  setTurnPreview(preview) {
    this.turnPreview = preview;
    this.drawTurtle();
  }

  drawTurnPreview(ctx) {
    const t = this.turtle;
    const p = this.turnPreview;
    if (!t || !p || !t.visible || !(p.amount > 0)) return;
    const x = this.sx(t.x);
    const y = this.sy(t.y);
    for (const sign of [-1, 1]) {
      const strong = p.pressed === sign;
      const alpha = strong ? 0.95 : p.pressed ? 0.12 : 0.5;
      const color = sign < 0 ? '28, 126, 214' : '47, 158, 68';
      const by = sign * Math.min(p.amount, 359);
      const a0 = ((t.heading - 90) * Math.PI) / 180;
      const a1 = ((t.heading + by - 90) * Math.PI) / 180;
      const r = 48;
      // stop the arc short of the end, so the arrowhead finishes it
      const tip = a1;
      const stop = a1 - (sign * 14) / r;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = `rgb(${color})`;
      ctx.fillStyle = `rgb(${color})`;
      ctx.lineWidth = strong ? 7 : 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y, r, a0, stop, sign < 0);
      ctx.stroke();
      const ex = x + r * Math.cos(tip);
      const ey = y + r * Math.sin(tip);
      const back = tip - (sign * 18) / r; // a point back along the arc
      const bx = x + r * Math.cos(back);
      const by2 = y + r * Math.sin(back);
      const nx = Math.cos(back), ny = Math.sin(back); // outward from the middle
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(bx + 10 * nx, by2 + 10 * ny);
      ctx.lineTo(bx - 10 * nx, by2 - 10 * ny);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Show what one instruction did, everywhere it ran:
  //   steps: Set of step numbers whose lines light up
  //   turns: [{ x, y, from, by }] arcs at the corners where it turned
  //   moves: [{ x1, y1, x2, y2 }] dashed paths for moves with the pen up
  //   ghost: { x, y, heading } a see-through turtle where it began
  setFocus(focus) {
    this.focus = focus;
    this.redraw();
  }

  drawFocusMarks(ctx) {
    const f = this.focus;
    if (!f) return;
    ctx.save();
    ctx.lineWidth = 2;
    for (const m of f.moves) {
      ctx.setLineDash([5, 6]);
      ctx.strokeStyle = 'rgba(120, 90, 0, 0.8)';
      ctx.beginPath();
      ctx.moveTo(this.sx(m.x1), this.sy(m.y1));
      ctx.lineTo(this.sx(m.x2), this.sy(m.y2));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const t of f.turns) {
      const x = this.sx(t.x);
      const y = this.sy(t.y);
      const r = 26;
      const a0 = ((t.from - 90) * Math.PI) / 180;
      const by = Math.max(-359.9, Math.min(359.9, t.by));
      const a1 = ((t.from + by - 90) * Math.PI) / 180;
      ctx.fillStyle = t.by < 0 ? 'rgba(28, 126, 214, 0.18)' : 'rgba(47, 158, 68, 0.18)';
      ctx.strokeStyle = t.by < 0 ? '#1c7ed6' : '#2f9e44';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, r, a0, a1, t.by < 0);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, a0, a1, t.by < 0);
      ctx.stroke();
      // the way it was facing (dashed) and the way it ends up facing
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (r + 12) * Math.cos(a0), y + (r + 12) * Math.sin(a0));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (r + 12) * Math.cos(a1), y + (r + 12) * Math.sin(a1));
      ctx.stroke();
    }
    ctx.restore();
    if (f.ghost) this.drawTurtleShape(ctx, f.ghost, 0.35);
  }

  drawTurtle() {
    const ctx = this.top;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const t = this.turtle;
    this.drawFocusMarks(ctx);
    this.drawGhost(ctx);
    this.drawTurnPreview(ctx);
    if (!t || !t.visible) return;
    this.drawTurtleShape(ctx, t, 1);

    // The pen, right where the line comes out: filled in the pen colour when
    // down, an empty ring when up.
    ctx.beginPath();
    ctx.arc(this.sx(t.x), this.sy(t.y), 5, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    if (t.penDown) {
      ctx.fillStyle = t.color;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
      ctx.strokeStyle = '#555';
      ctx.stroke();
    }
  }

  // The turtle, pointing along `heading`, about 50px long whatever the zoom.
  // tint: 'left' (blue) or 'right' (green) for the turn previews.
  drawTurtleShape(ctx, { x, y, heading }, alpha, tint) {
    const c = TINTS[tint] || TINTS.turtle;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.sx(x), this.sy(y));
    if (alpha === 1) { // a soft shadow on the paper
      ctx.fillStyle = 'rgba(20, 60, 50, 0.13)';
      ctx.beginPath();
      ctx.ellipse(2, 5, 22, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.rotate((heading * Math.PI) / 180);
    ctx.scale(1.25, 1.25);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = c.edge;

    // legs
    ctx.fillStyle = c.legs;
    for (const [lx, ly] of [[-13, -8], [13, -8], [-12, 10], [12, 10]]) {
      ctx.beginPath();
      ctx.ellipse(lx, ly, 5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // tail
    ctx.beginPath();
    ctx.moveTo(-3, 15);
    ctx.lineTo(0, 22);
    ctx.lineTo(3, 15);
    ctx.fill();
    ctx.stroke();
    // head, in front
    ctx.beginPath();
    ctx.ellipse(0, -19, 6, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = c.edge;
    ctx.beginPath();
    ctx.arc(-2.5, -21, 1.3, 0, Math.PI * 2);
    ctx.arc(2.5, -21, 1.3, 0, Math.PI * 2);
    ctx.fill();
    // shell
    ctx.fillStyle = c.shell;
    ctx.beginPath();
    ctx.ellipse(0, 1, 12, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = c.lines;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -14); ctx.lineTo(0, 16);
    ctx.moveTo(-11, 1); ctx.lineTo(11, 1);
    ctx.stroke();
    ctx.restore();
  }

  // Which line is under this point on the screen? (the newest one wins)
  hitTest(px, py, tolerance = 12) {
    const segs = this.turtle ? this.turtle.segments : [];
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      const ax = this.sx(s.x1), ay = this.sy(s.y1), bx = this.sx(s.x2), by = this.sy(s.y2);
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d <= tolerance + (s.size * this.scale) / 2) return i;
    }
    return -1;
  }

  // ---- zoom and pan ----

  zoomBy(factor, cx = this.w / 2, cy = this.h / 2) {
    const next = Math.min(20, Math.max(0.05, this.scale * factor));
    const f = next / this.scale;
    // keep the point under (cx, cy) in place
    this.panX = (this.panX + this.w / 2 - cx) * f + cx - this.w / 2;
    this.panY = (this.panY + this.h / 2 - cy) * f + cy - this.h / 2;
    this.scale = next;
    this.redraw();
  }

  resetView() {
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.redraw();
  }

  setupGestures() {
    const el = this.turtleCanvas;
    const pointers = new Map();
    let lastPinch = null;
    let tap = null; // a touch that hasn't moved (yet) might be a tap

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      tap = pointers.size === 1 ? { x: e.offsetX, y: e.offsetY, t: performance.now() } : null;
    });
    el.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId);
      const cur = { x: e.offsetX, y: e.offsetY };
      pointers.set(e.pointerId, cur);
      if (tap && Math.hypot(cur.x - tap.x, cur.y - tap.y) > 6) tap = null;
      if (pointers.size === 1 && !tap) {
        this.panX += cur.x - prev.x;
        this.panY += cur.y - prev.y;
        this.redraw();
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (lastPinch) {
          this.panX += mid.x - lastPinch.mid.x;
          this.panY += mid.y - lastPinch.mid.y;
          this.zoomBy(dist / lastPinch.dist, mid.x, mid.y);
        }
        lastPinch = { dist, mid };
      }
    });
    const end = (e) => {
      pointers.delete(e.pointerId);
      lastPinch = null;
      if (e.type === 'pointerup' && tap && performance.now() - tap.t < 500 && this.onTap) {
        this.onTap(tap.x, tap.y);
      }
      tap = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.002), e.offsetX, e.offsetY);
    }, { passive: false });
  }

  // A small picture of the drawing for the project gallery.
  thumbnail(width = 240, height = 180) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    const segs = this.turtle ? this.turtle.segments : [];
    if (segs.length) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const s of segs) {
        minX = Math.min(minX, s.x1, s.x2); maxX = Math.max(maxX, s.x1, s.x2);
        minY = Math.min(minY, s.y1, s.y2); maxY = Math.max(maxY, s.y1, s.y2);
      }
      const pad = 14;
      const k = Math.min((width - pad * 2) / Math.max(1, maxX - minX), (height - pad * 2) / Math.max(1, maxY - minY), 2);
      const ox = width / 2 - ((minX + maxX) / 2) * k;
      const oy = height / 2 + ((minY + maxY) / 2) * k;
      ctx.lineCap = 'round';
      for (const s of segs) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = Math.max(1, s.size * k * 0.8);
        ctx.beginPath();
        ctx.moveTo(ox + s.x1 * k, oy - s.y1 * k);
        ctx.lineTo(ox + s.x2 * k, oy - s.y2 * k);
        ctx.stroke();
      }
    }
    return c.toDataURL('image/jpeg', 0.8);
  }
}
