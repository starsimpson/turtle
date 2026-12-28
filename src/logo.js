// A small Logo: tokenizer, parser and interpreter.
//
// The interpreter is a generator. It never touches the screen or a robot.
// Instead it yields one instruction at a time, e.g.
//   { op: 'FORWARD', args: [50], loc: { start, end, line } }
// and whoever is running it (the engine) decides what to do with that:
// draw on the screen, drive a physical turtle, wait for the Step button...
// It also yields { op: 'TICK' } inside loops and procedure calls so that a
// loop that draws nothing can still be stopped.

export class LogoError extends Error {
  constructor(message, loc) {
    super(message);
    this.loc = loc; // { start, end, line } offsets into the source text
  }
}

// ---------------------------------------------------------------------------
// Vocabulary

// Commands do something. `args` is how many inputs they take.
// `kind` says what sort of input: 'number' or 'color'.
const COMMANDS = [
  { name: 'FORWARD', alias: ['FD'], args: 1 },
  { name: 'BACK', alias: ['BK'], args: 1 },
  { name: 'RIGHT', alias: ['RT'], args: 1 },
  { name: 'LEFT', alias: ['LT'], args: 1 },
  { name: 'PENUP', alias: ['PU'], args: 0 },
  { name: 'PENDOWN', alias: ['PD'], args: 0 },
  { name: 'CLEARSCREEN', alias: ['CS'], args: 0 },
  { name: 'HOME', alias: [], args: 0 },
  { name: 'HIDETURTLE', alias: ['HT'], args: 0 },
  { name: 'SHOWTURTLE', alias: ['ST'], args: 0 },
  { name: 'SETPENCOLOR', alias: ['SETPC'], args: 1, kind: 'color' },
  { name: 'SETPENSIZE', alias: ['SETPS'], args: 1 },
];

// Reporters give back a number.
const REPORTERS = [
  { name: 'RANDOM', alias: [], args: 1 },
  // HSL hue saturation lightness makes a colour: hue is an angle (0-360),
  // saturation and lightness go from 0 to 100.
  { name: 'HSL', alias: [], args: 3 },
];

const SPECIAL = new Set(['TO', 'END', 'REPEAT']);

function table(list) {
  const t = new Map();
  for (const p of list) {
    t.set(p.name, p);
    for (const a of p.alias) t.set(a, p);
  }
  return t;
}
const COMMAND_TABLE = table(COMMANDS);
const REPORTER_TABLE = table(REPORTERS);

export function isBuiltinWord(name) {
  name = name.toUpperCase();
  return COMMAND_TABLE.has(name) || REPORTER_TABLE.has(name) || SPECIAL.has(name);
}

// ---------------------------------------------------------------------------
// Tokenizer

const WORD_START = /[A-Za-z_]/;
const WORD_CHAR = /[A-Za-z0-9_.?]/;
const DIGIT = /[0-9]/;

export function tokenize(src) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const at = (k) => src[k] ?? '';

  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === ';') { // comment to end of line
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }

    const start = i;
    const tok = (type, extra = {}) => {
      tokens.push({ type, text: src.slice(start, i), start, end: i, line, ...extra });
    };

    if (DIGIT.test(c) || (c === '.' && DIGIT.test(at(i + 1)))) {
      while (DIGIT.test(at(i)) || at(i) === '.') i++;
      const text = src.slice(start, i);
      const value = Number(text);
      if (!Number.isFinite(value)) {
        throw new LogoError(`I can't read the number ${text}.`, { start, end: i, line });
      }
      tok('number', { value });
    } else if ('[]()+-*/'.includes(c)) {
      i++;
      tok(c);
    } else if (c === ':' || c === '"') {
      i++;
      while (WORD_CHAR.test(at(i))) i++;
      const name = src.slice(start + 1, i).toUpperCase();
      if (!name) {
        throw new LogoError(`${c} needs a name right after it, like ${c}SIZE.`, { start, end: i, line });
      }
      tok(c === ':' ? 'var' : 'quoted', { name });
    } else if (WORD_START.test(c)) {
      while (WORD_CHAR.test(at(i))) i++;
      tok('word', { name: src.slice(start, i).toUpperCase() });
    } else {
      i++;
      throw new LogoError(`I don't know what "${c}" means.`, { start, end: i, line });
    }
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Parser

const locOf = (tok) => ({ start: tok.start, end: tok.end, line: tok.line });
const span = (a, b) => ({ start: a.start, end: b.end, line: a.line });
const plural = (n, word) => (n === 1 ? `1 ${word}` : `${n} ${word}s`);

export function parse(src) {
  const tokens = tokenize(src);
  const procs = findProcedures(tokens);
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const last = () => tokens[pos - 1];

  function parseProgram() {
    const body = [];
    while (pos < tokens.length) {
      const t = peek();
      if (t.type === 'word' && t.name === 'TO') {
        parseDefinition();
      } else {
        body.push(parseStatement());
      }
    }
    return body;
  }

  function parseDefinition() {
    const toTok = next();
    const nameTok = next();
    const proc = procs.get(nameTok.name);
    while (peek().type === 'var') next(); // parameters, already recorded
    const body = [];
    while (!(peek().type === 'word' && peek().name === 'END')) {
      body.push(parseStatement());
    }
    const endTok = next(); // END
    proc.body = body;
    proc.loc = span(toTok, nameTok);
    proc.full = span(toTok, endTok); // the whole TO ... END
  }

  function parseStatement() {
    const t = peek();

    if (t.type === 'word') {
      if (t.name === 'REPEAT') return parseRepeat();
      if (t.name === 'END') {
        throw new LogoError('This END doesn\'t have a TO to go with it.', locOf(t));
      }
      if (t.name === 'TO') {
        // findProcedures already reports TO inside TO, so this is TO inside [ ]
        throw new LogoError('TO can\'t go inside [ ]. Teach new words on their own lines.', locOf(t));
      }
      const cmd = COMMAND_TABLE.get(t.name);
      if (cmd) {
        next();
        const args = [];
        for (let k = 0; k < cmd.args; k++) {
          args.push(cmd.kind === 'color' ? parseColor(t) : parseExpr(t, `${t.text.toUpperCase()} needs a number.`));
        }
        return { k: 'prim', op: cmd.name, args, loc: span(t, last()) };
      }
      const proc = procs.get(t.name);
      if (proc) {
        next();
        const args = [];
        const need = proc.params.length;
        for (let k = 0; k < need; k++) {
          args.push(parseExpr(t, `${t.name} needs ${plural(need, 'number')} after it.`));
        }
        return { k: 'call', name: t.name, args, loc: span(t, last()) };
      }
      if (REPORTER_TABLE.has(t.name)) {
        throw new LogoError(`${t.name} gives back a number, but you didn't say what to do with it.`, locOf(t));
      }
      throw new LogoError(`I don't know how to ${t.text} yet. You could teach me with TO ${t.text.toUpperCase()}.`, locOf(t));
    }

    if (t.type === ']') {
      throw new LogoError('This ] doesn\'t have a [ to go with it.', locOf(t));
    }
    if (t.type === '[') {
      throw new LogoError('[ ] goes after REPEAT and a number, like REPEAT 4 [ FORWARD 50 ].', locOf(t));
    }
    if (t.type === 'number') {
      throw new LogoError(`You gave me ${t.text} but didn't say what to do with it.`, locOf(t));
    }
    if (t.type === 'var') {
      throw new LogoError(`What should I do with :${t.name}? Try something like FORWARD :${t.name}.`, locOf(t));
    }
    if (t.type === 'quoted') {
      throw new LogoError(`What should I do with "${t.name}? Try something like SETPENCOLOR "${t.name.toLowerCase()}.`, locOf(t));
    }
    throw new LogoError(`I didn't expect "${t.text}" here.`, locOf(t));
  }

  function parseRepeat() {
    const rep = next();
    const count = parseExpr(rep, 'REPEAT needs a number: how many times?');
    const open = peek();
    if (!open || open.type !== '[') {
      throw new LogoError('REPEAT needs [ ] around the things to repeat, like REPEAT 4 [ FORWARD 50 ].', span(rep, last()));
    }
    next();
    const body = [];
    while (true) {
      const t = peek();
      if (!t) {
        throw new LogoError('This REPEAT is missing its closing ].', span(rep, open));
      }
      if (t.type === ']') { next(); break; }
      if (t.type === 'word' && t.name === 'END') {
        throw new LogoError('This REPEAT is missing its closing ].', span(rep, open));
      }
      body.push(parseStatement());
    }
    return { k: 'repeat', count, body, loc: span(rep, open), full: span(rep, last()) };
  }

  function parseColor(cmdTok) {
    const t = peek();
    const msg = `${cmdTok.text.toUpperCase()} needs a color, like ${cmdTok.text.toUpperCase()} red.`;
    if (!t) throw new LogoError(msg, locOf(cmdTok));
    if (t.type === 'quoted') { next(); return { k: 'word', v: t.name.toLowerCase(), loc: locOf(t) }; }
    if (t.type === 'word' && !isBuiltinWord(t.name) && !procs.has(t.name)) {
      next();
      return { k: 'word', v: t.name.toLowerCase(), loc: locOf(t) };
    }
    if (startsExpr(t)) return parseExpr(cmdTok, msg);
    throw new LogoError(msg, locOf(cmdTok));
  }

  function startsExpr(t) {
    if (!t) return false;
    return t.type === 'number' || t.type === 'var' || t.type === '(' || t.type === '-'
      || (t.type === 'word' && REPORTER_TABLE.has(t.name));
  }

  // expr := term (('+'|'-') term)*
  function parseExpr(ownerTok, missingMsg) {
    if (!startsExpr(peek())) {
      throw new LogoError(missingMsg, locOf(ownerTok));
    }
    let left = parseTerm(ownerTok, missingMsg);
    while (peek() && (peek().type === '+' || peek().type === '-')) {
      const op = next();
      const right = parseTerm(op, `${op.text} needs a number after it.`);
      left = { k: 'bin', op: op.type, a: left, b: right, loc: locOf(op) };
    }
    return left;
  }

  function parseTerm(ownerTok, missingMsg) {
    let left = parseUnary(ownerTok, missingMsg);
    while (peek() && (peek().type === '*' || peek().type === '/')) {
      const op = next();
      const right = parseUnary(op, `${op.text} needs a number after it.`);
      left = { k: 'bin', op: op.type, a: left, b: right, loc: locOf(op) };
    }
    return left;
  }

  function parseUnary(ownerTok, missingMsg) {
    const t = peek();
    if (t && t.type === '-') {
      next();
      return { k: 'neg', e: parseUnary(t, '- needs a number after it.') };
    }
    return parsePrimary(ownerTok, missingMsg);
  }

  function parsePrimary(ownerTok, missingMsg) {
    const t = peek();
    if (!t) throw new LogoError(missingMsg, locOf(ownerTok));
    if (t.type === 'number') { next(); return { k: 'num', v: t.value }; }
    if (t.type === 'var') { next(); return { k: 'var', name: t.name, loc: locOf(t) }; }
    if (t.type === '(') {
      next();
      const e = parseExpr(t, 'There should be a number inside ( ).');
      const close = peek();
      if (!close || close.type !== ')') {
        throw new LogoError('This ( is missing its closing ).', locOf(t));
      }
      next();
      return e;
    }
    if (t.type === 'word' && REPORTER_TABLE.has(t.name)) {
      next();
      const r = REPORTER_TABLE.get(t.name);
      const args = [];
      for (let k = 0; k < r.args; k++) args.push(parseExpr(t, `${t.name} needs a number.`));
      return { k: 'report', op: r.name, args, loc: span(t, last()) };
    }
    throw new LogoError(missingMsg, locOf(ownerTok));
  }

  const body = parseProgram();
  return { body, procs };
}

// First pass: find every TO ... END so procedures can be used before
// (above) the place they are defined, and so we know how many inputs each takes.
function findProcedures(tokens) {
  const procs = new Map();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!(t.type === 'word' && t.name === 'TO')) continue;

    const nameTok = tokens[i + 1];
    if (!nameTok || nameTok.type !== 'word' || nameTok.name === 'END') {
      throw new LogoError('TO needs a name for the new word, like TO SQUARE.', locOf(t));
    }
    if (isBuiltinWord(nameTok.name)) {
      throw new LogoError(`I already know ${nameTok.name}. Pick a different name for your new word.`, locOf(nameTok));
    }
    if (procs.has(nameTok.name)) {
      throw new LogoError(`You already taught me ${nameTok.name}. Pick a different name, or remove one of them.`, locOf(nameTok));
    }
    const params = [];
    let j = i + 2;
    while (tokens[j] && tokens[j].type === 'var') {
      params.push(tokens[j].name);
      j++;
    }
    // find END
    let k = j;
    while (k < tokens.length && !(tokens[k].type === 'word' && tokens[k].name === 'END')) {
      if (tokens[k].type === 'word' && tokens[k].name === 'TO') {
        throw new LogoError(`TO ${nameTok.name} needs an END before the next TO.`, span(t, nameTok));
      }
      k++;
    }
    if (k >= tokens.length) {
      throw new LogoError(`TO ${nameTok.name} needs an END.`, span(t, nameTok));
    }
    procs.set(nameTok.name, { name: nameTok.name, params, body: null });
    i = k;
  }
  return procs;
}

// ---------------------------------------------------------------------------
// Interpreter

export const MAX_DEPTH = 1000;

export function* run(program, { random = Math.random } = {}) {
  const { procs } = program;
  const global = { vars: new Map(), parent: null };

  function lookup(scope, name, loc) {
    for (let s = scope; s; s = s.parent) {
      if (s.vars.has(name)) return s.vars.get(name);
    }
    throw new LogoError(`:${name} doesn't have a value here.`, loc);
  }

  function num(v, loc) {
    if (typeof v !== 'number') {
      throw new LogoError('HSL makes a color, not a number, so I can\'t do sums with it.', loc);
    }
    return v;
  }

  function evaluate(e, scope) {
    switch (e.k) {
      case 'num': return e.v;
      case 'word': return e.v;
      case 'var': return lookup(scope, e.name, e.loc);
      case 'neg': return -num(evaluate(e.e, scope), e.loc);
      case 'bin': {
        const a = num(evaluate(e.a, scope), e.loc);
        const b = num(evaluate(e.b, scope), e.loc);
        if (e.op === '/' && b === 0) throw new LogoError('I can\'t divide by zero.', e.loc);
        const v = e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : a / b;
        if (!Number.isFinite(v)) throw new LogoError('That number is too big for me.', e.loc);
        return v;
      }
      case 'report': {
        if (e.op === 'HSL') {
          const [h, sat, l] = e.args.map((a) => num(evaluate(a, scope), e.loc));
          const clamp = (v) => Math.min(100, Math.max(0, v));
          return { hsl: [((h % 360) + 360) % 360, clamp(sat), clamp(l)] };
        }
        const n = num(evaluate(e.args[0], scope), e.loc);
        if (e.op === 'RANDOM') {
          if (!(n >= 1)) throw new LogoError('RANDOM needs a number bigger than 0.', e.loc);
          return Math.floor(random() * Math.floor(n));
        }
      }
    }
    throw new Error(`unknown expression ${e.k}`);
  }

  // The uses of new words we're inside, innermost first: { start, up }.
  // It lets a step inside a new word be traced back to where it was used.
  let via = null;

  function* runBlock(stmts, scope, depth) {
    for (const s of stmts) yield* runStatement(s, scope, depth);
  }

  function* runStatement(s, scope, depth) {
    if (s.k === 'prim') {
      const args = s.args.map((a) => evaluate(a, scope));
      yield { op: s.op, args, loc: s.loc, via };
    } else if (s.k === 'repeat') {
      const n = evaluate(s.count, scope);
      if (typeof n !== 'number' || n < 0) {
        throw new LogoError('REPEAT needs a number that isn\'t below zero.', s.loc);
      }
      const times = Math.floor(n);
      for (let i = 0; i < times; i++) {
        yield { op: 'TICK', loc: s.loc };
        yield* runBlock(s.body, scope, depth);
      }
    } else if (s.k === 'call') {
      yield* runCall(s, scope, depth);
    }
  }

  // Calls in the last position of a procedure reuse the current call
  // instead of nesting, so endless tail-recursive spirals don't run out of room.
  function* runCall(call, scope, depth) {
    if (depth >= MAX_DEPTH) {
      throw new LogoError(`Words inside words inside words... I stopped after ${MAX_DEPTH}.`, call.loc);
    }
    let proc = procs.get(call.name);
    let frame = bind(proc, call, scope, scope);
    const before = via;
    const first = { start: call.loc.start, up: before };
    via = first;
    while (true) {
      yield { op: 'TICK', loc: call.loc };
      const body = proc.body;
      const tail = body[body.length - 1];
      const n = tail && tail.k === 'call' ? body.length - 1 : body.length;
      for (let i = 0; i < n; i++) yield* runStatement(body[i], frame, depth + 1);
      if (n === body.length) { via = before; return; }
      // tail call: reuse this level
      call = tail;
      via = { start: call.loc.start, up: first };
      proc = procs.get(call.name);
      // The old frame goes away, so carry its inputs over (unless the new
      // call has inputs with the same names). Words called from here can
      // still see them, but the chain of frames doesn't keep growing.
      const old = frame;
      frame = bind(proc, call, old, old.parent);
      for (const [k, v] of old.vars) if (!frame.vars.has(k)) frame.vars.set(k, v);
    }
  }

  // Inputs are worked out in evalScope; the new frame hangs off parent.
  function bind(proc, call, evalScope, parent) {
    const frame = { vars: new Map(), parent };
    proc.params.forEach((p, i) => frame.vars.set(p, evaluate(call.args[i], evalScope)));
    return frame;
  }

  yield* runBlock(program.body, global, 0);
}

// Convenience for tests and tools: run everything and collect instructions.
export function collect(src, { limit = 100000, random } = {}) {
  const out = [];
  for (const step of run(parse(src), { random })) {
    if (step.op === 'TICK') continue;
    out.push([step.op, ...step.args]);
    if (out.length >= limit) break;
  }
  return out;
}
