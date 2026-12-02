// Turning a drawing into files to keep, print or give away:
// SVG (exact lines, for printing, plotters, embroidery, vector editors)
// and PNG (a picture), drawn from the same lines as the screen.

import { bounds } from './geometry.js';

export const PAPER = '#fffdf7';

// Join lines that carry straight on from each other in the same pen into one
// path, so a 120-sided circle is one shape rather than 120 little ones.
export function strokes(segments) {
  const out = [];
  let cur = null;
  for (const s of segments) {
    const joins = cur && cur.color === s.color && cur.size === s.size
      && Math.abs(cur.points[cur.points.length - 1][0] - s.x1) < 1e-6
      && Math.abs(cur.points[cur.points.length - 1][1] - s.y1) < 1e-6;
    if (joins) {
      cur.points.push([s.x2, s.y2]);
    } else {
      cur = { color: s.color, size: s.size, points: [[s.x1, s.y1], [s.x2, s.y2]] };
      out.push(cur);
    }
  }
  return out;
}

const num = (n) => String(Math.round(n * 100) / 100);
const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// The picture's frame, in turtle units, with a margin.
function frame(segments, margin) {
  const b = bounds(segments) ?? { minX: -50, minY: -50, maxX: 50, maxY: 50 };
  return {
    x: b.minX - margin,
    y: -b.maxY - margin, // SVG's y goes down, the turtle's goes up
    w: b.maxX - b.minX + margin * 2,
    h: b.maxY - b.minY + margin * 2,
  };
}

export function toSVG(segments, { background = PAPER, margin = 20, title = 'Turtle drawing' } = {}) {
  const f = frame(segments, margin);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${num(f.x)} ${num(f.y)} ${num(f.w)} ${num(f.h)}" width="${num(f.w)}" height="${num(f.h)}">`,
    `  <title>${escapeXml(title)}</title>`,
  ];
  if (background) {
    lines.push(`  <rect x="${num(f.x)}" y="${num(f.y)}" width="${num(f.w)}" height="${num(f.h)}" fill="${background}"/>`);
  }
  lines.push('  <g fill="none" stroke-linecap="round" stroke-linejoin="round">');
  for (const s of strokes(segments)) {
    const pts = s.points.map(([x, y]) => `${num(x)},${num(-y)}`).join(' ');
    lines.push(`    <polyline points="${pts}" stroke="${s.color}" stroke-width="${num(s.size)}"/>`);
  }
  lines.push('  </g>', '</svg>', '');
  return lines.join('\n');
}

// A canvas holding the picture, biggest side about `size` pixels.
export function toCanvas(segments, { background = PAPER, margin = 20, size = 2400 } = {}) {
  const f = frame(segments, margin);
  const k = Math.min(size / Math.max(f.w, f.h), 8);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(f.w * k));
  c.height = Math.max(1, Math.round(f.h * k));
  const ctx = c.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes(segments)) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size * k;
    ctx.beginPath();
    s.points.forEach(([x, y], i) => {
      const px = (x - f.x) * k;
      const py = (-y - f.y) * k;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  return c;
}

export function toPNG(segments, options) {
  const c = toCanvas(segments, options);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

export function fileName(name, ext) {
  return `${name.replace(/[^\w\- ]+/g, '').trim() || 'turtle'}.${ext}`;
}

// Hand files to the iPad's share sheet (Save Image, Messages, Mail, Print,
// AirDrop...). Where that's not possible, download them instead.
export async function shareFiles(files, title) {
  if (navigator.canShare && navigator.canShare({ files })) {
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
      // fall through to downloading
    }
  }
  for (const file of files) download(file);
  return 'downloaded';
}

export function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
