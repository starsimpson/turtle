// A plain textarea with a "backdrop" layer behind it, so we can colour in the
// instruction that is running and the place where something went wrong.

export class Editor {
  constructor(textarea, backdrop) {
    this.ta = textarea;
    this.backdrop = backdrop;
    this.marks = { run: null, error: null };
    this.ta.addEventListener('input', () => {
      this.marks.error = null;
      this.render();
    });
    this.ta.addEventListener('scroll', () => this.syncScroll());
    this.render();
  }

  get value() { return this.ta.value; }
  set value(v) {
    this.ta.value = v;
    this.marks = { run: null, error: null };
    this.render();
    this.ta.scrollTop = 0;
  }

  set readOnly(b) { this.ta.readOnly = b; }

  // Add a line at the end. Returns where the new line starts.
  appendLine(line) {
    let v = this.ta.value;
    if (v.length && !v.endsWith('\n')) v += '\n';
    const start = v.length;
    this.ta.value = v + line + '\n';
    this.marks.error = null;
    this.render();
    this.ta.scrollTop = this.ta.scrollHeight;
    return start;
  }

  setRunMark(loc) {
    this.marks.run = loc;
    this.render();
    if (loc) this.reveal('mark.run');
  }

  setErrorMark(loc) {
    this.marks.error = loc;
    this.render();
    if (loc) this.reveal('mark.err');
  }

  render() {
    const text = this.ta.value;
    const ranges = [];
    if (this.marks.error) ranges.push({ ...this.marks.error, cls: 'err' });
    if (this.marks.run) ranges.push({ ...this.marks.run, cls: 'run' });
    ranges.sort((a, b) => a.start - b.start);

    let html = '';
    let at = 0;
    for (const r of ranges) {
      if (r.start < at || r.start > text.length) continue; // overlapping or stale
      html += escape(text.slice(at, r.start));
      html += `<mark class="${r.cls}">${escape(text.slice(r.start, r.end))}</mark>`;
      at = r.end;
    }
    html += escape(text.slice(at));
    // a trailing newline needs something after it to take up room
    this.backdrop.innerHTML = html + '\n ';
    this.syncScroll();
  }

  syncScroll() {
    this.backdrop.scrollTop = this.ta.scrollTop;
    this.backdrop.scrollLeft = this.ta.scrollLeft;
  }

  // Scroll so that a highlighted mark is visible.
  reveal(selector) {
    const m = this.backdrop.querySelector(selector);
    if (!m) return;
    const top = m.offsetTop;
    const h = this.ta.clientHeight;
    if (top < this.ta.scrollTop + 8 || top > this.ta.scrollTop + h - 40) {
      this.ta.scrollTop = Math.max(0, top - h / 3);
      this.syncScroll();
    }
  }
}

function escape(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
