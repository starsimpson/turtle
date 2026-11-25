// The engine runs a program on a device (the on-screen turtle now, maybe a
// robot later). It takes instructions from the interpreter one at a time,
// tells the editor which one is happening, and handles Run / Step / Stop.

import { parse, run, LogoError } from './logo.js';
import { COLORS } from './turtle.js';

export const SPEEDS = {
  slow: { move: 120, turn: 180, pause: 180 },
  quick: { move: 450, turn: 900, pause: 20 },
  instant: { move: Infinity, turn: Infinity, pause: 0 },
};

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Engine {
  constructor(device, { onState = () => {}, onHighlight = () => {}, onError = () => {} } = {}) {
    this.device = device;
    this.onState = onState;
    this.onHighlight = onHighlight;
    this.onError = onError;
    this.state = 'idle'; // 'idle' | 'running' | 'paused'
    this.speed = 'quick';
    this.stepWaiter = null;
    this.runId = 0;
  }

  setState(s) {
    this.state = s;
    this.onState(s);
  }

  setSpeed(name) {
    this.speed = name;
  }

  // Run a program. Returns true if it finished, false if stopped or broken.
  //   fresh:   clear the picture and put the turtle home first
  //   paused:  wait for step() before each instruction
  //   offset:  where this source starts in the editor (for highlighting)
  //   speed:   override the speed setting
  //   timeLimit: give up after this many ms (used when opening a project)
  async run(source, { fresh = true, paused = false, offset = 0, speed, timeLimit = Infinity } = {}) {
    if (this.state !== 'idle') return false;
    let program;
    try {
      program = parse(source);
    } catch (e) {
      this.report(e, offset);
      return false;
    }

    const id = ++this.runId;
    const sp = SPEEDS[speed ?? this.speed];
    const device = this.device;
    device.speed = { move: sp.move, turn: sp.turn };
    if (fresh) device.reset();
    this.setState(paused ? 'paused' : 'running');

    const gen = run(program);
    const started = performance.now();
    let frameStart = performance.now();
    let finished = false;

    try {
      while (true) {
        if (id !== this.runId) break; // stopped
        if (performance.now() - started > timeLimit) break;
        const { value: step, done } = gen.next();
        if (done) { finished = true; break; }

        if (step.op !== 'TICK') {
          this.onHighlight(shift(step.loc, offset));
          if (this.state === 'paused') {
            await new Promise((resolve) => { this.stepWaiter = resolve; });
            this.stepWaiter = null;
            if (id !== this.runId) break;
          }
          await this.perform(step, offset);
          if (id !== this.runId) break;
          if (sp.pause && this.state === 'running') await sleep(sp.pause);
        }

        // Let the screen update now and then, so endless loops never freeze it.
        if (performance.now() - frameStart > 30) {
          await nextFrame();
          frameStart = performance.now();
        }
      }
    } catch (e) {
      this.report(e, offset);
      finished = false;
    }

    if (id === this.runId) {
      this.onHighlight(null);
      this.setState('idle');
    }
    return finished;
  }

  async perform(step, offset) {
    const d = this.device;
    const [a] = step.args;
    const needNumber = (name) => {
      if (typeof a !== 'number') throw new LogoError(`${name} needs a number.`, step.loc);
    };
    switch (step.op) {
      case 'FORWARD': needNumber('FORWARD'); return d.forward(a);
      case 'BACK': needNumber('BACK'); return d.forward(-a);
      case 'RIGHT': needNumber('RIGHT'); return d.turn(a);
      case 'LEFT': needNumber('LEFT'); return d.turn(-a);
      case 'PENUP': return d.setPen(false);
      case 'PENDOWN': return d.setPen(true);
      case 'CLEARSCREEN': return d.clear();
      case 'HOME': return d.home();
      case 'HIDETURTLE': return d.setVisible(false);
      case 'SHOWTURTLE': return d.setVisible(true);
      case 'SETPENSIZE':
        needNumber('SETPENSIZE');
        if (a <= 0) throw new LogoError('SETPENSIZE needs a number bigger than 0.', step.loc);
        return d.setSize(a);
      case 'SETPENCOLOR': {
        const color = COLORS[String(a).toLowerCase()];
        if (!color) {
          const names = Object.keys(COLORS).filter((c) => c !== 'grey').join(', ');
          throw new LogoError(`I don't know the color ${a}. I know ${names}.`, step.loc);
        }
        return d.setColor(color);
      }
    }
    throw new Error(`no device action for ${step.op}`);
  }

  step() {
    if (this.stepWaiter) this.stepWaiter();
  }

  // Switch from stepping to running on its own.
  resume() {
    if (this.state !== 'paused') return;
    this.setState('running');
    this.step();
  }

  stop() {
    if (this.state === 'idle') return;
    this.runId++;
    this.device.stop();
    if (this.stepWaiter) this.stepWaiter();
    this.onHighlight(null);
    this.setState('idle');
  }

  report(e, offset) {
    if (e instanceof LogoError) {
      this.onError({ message: e.message, loc: shift(e.loc, offset) });
    } else {
      console.error(e);
      this.onError({ message: `Something went wrong inside me: ${e.message}`, loc: null });
    }
  }
}

function shift(loc, offset) {
  if (!loc) return loc;
  return { start: loc.start + offset, end: loc.end + offset, line: loc.line };
}
