# Turtle

A small Logo for a young child: a turtle on a big canvas, buttons that move
it, and the program it's following, written out in words a new reader can
read and change.

It's the first of a series of projects introducing a child to the computer as
a medium for making things, in the tradition of Seymour Papert's Logo and Alan
Kay's Dynabook.

## Running it

There is no build step. The files in this folder are the app.

```bash
npm run serve
```

Then open http://localhost:8000. Tests for the language:

```bash
npm test
```

### On an iPad (tested for iPad Pro 2017, Safari)

Projects are saved in the browser, **tied to the exact web address the app is
opened from**. Pick one address and keep using it:

- **Best: put it on GitHub Pages** (or any https host). With https, it works
  offline after the first visit. In Safari, use Share → *Add to Home Screen*.
  It then opens full screen like an app, and Safari won't clear its storage
  after a week of not being used, which it can do for ordinary websites.
- **Quick test from this Mac:** `npm run serve`, then on the iPad open
  `http://<this-mac's-name>.local:8000`. It works while the Mac is serving,
  but not offline, and projects saved there stay with that address.

Projects can also be saved out as plain `.logo` text files (*⤴ Share* → *The
program*) and opened again with Projects → *Open a file*. These files are the
backup.

A hardware keyboard helps a lot: the on-screen keyboard covers half the canvas.
⌘-Return runs the program and Esc stops it.

## How it works

- **The picture always matches the program.** Any change redraws it at once.
  **Run** replays it with the turtle walking, **Step** goes one instruction at
  a time (highlighting the next one), and **Stop** always works.
- **The pad adds instructions.** Its buttons sit where they point:
  FORWARD above, BACK below, LEFT and RIGHT either side of the turning
  dial, so a child doesn't need to read them. Drag the ruler to choose a
  distance and the dial to choose how much to turn (just how much; whole
  turns count). LEFT and RIGHT each show a picture of their own turn,
  drawn the way the turtle is facing now. On the drawing, a see-through blue
  curved arrow round the turtle shows which way LEFT would turn it, and a
  green one shows RIGHT.
  Press and hold a button to see just its turn; let go to do it, or slide
  off to change your mind. While the ruler is dragged, a dashed ghost on the drawing shows what
  will happen. Colour dots and *🎨 more* (any colour, and thickness) set the
  pen.
- **The program is cards.** Each step is a card with its button's picture, the
  word and its number: `↑ FORWARD 50`. When a pad button is pressed, its card
  flies to the program and lights up while the turtle does it. Quick taps
  wait their turn. The cards are drawn from the text, one line each.
  - *Tap a card* and its lines light up in the drawing (everywhere it ran)
    while the turtle acts out just that step. ✕ takes the card away. It works
    the other way too: tap a line in the drawing to find its card.
  - *Drag a card* to move it, in or out of a `REPEAT` too, or off the side to
    take it away. When there are more cards than fit, drag by the picture;
    anywhere else on the card scrolls.
  - *Tap a number* to change it: the ruler for `FORWARD 80`, the dial for
    `RIGHT 90` (drag past zero and it becomes `LEFT`), the colour wheel for
    a colour. The drawing follows as you drag. Tapping any number on an
    instrument opens a number pad.
- **The timeline** under the drawing goes back and forth through every step
  the turtle took (◀ ▶ for one at a time). The drawing, the turtle and the
  highlighted instruction all follow.
- **🔁 Repeat** puts a yellow bracket round the last card (or the one that's
  been tapped). Pull its top or bottom edge over more cards to take them in,
  or back to let them go; tapping an edge takes in one more. − / + is how many
  times. The drawing follows. ✕ takes the bracket away and keeps the cards.
- **📖 New word** opens a purple block, **TO ?**: the cards made next go in
  it. Press **Name it** and type its name (a grown-up can help), or tap the **?** to name it first. The cards move into
  `TO NAME ... END` at the top, and the new word gets its own button on the
  pad.
- In *⌨ Type*, both also work on selected text.
- **No typing needed** for drawing. *⌨ Type* switches to a plain text box for grown-ups
  or a hardware keyboard.
- **↶ / ↷** undo and redo. One drag is one undo step.
- Errors say what's wrong in plain words and mark the spot:
  *"I don't know how to RUNWAY yet. You could teach me with TO RUNWAY."*
- Every change saves itself. **Projects** shows a picture of each drawing.
  New projects get a two-word name like *Sleepy Walrus*, so nobody has to
  type one; 🎲 picks another. *Copy* makes a copy to experiment on.
- **⤴ Share** sends the drawing on through the iPad's share sheet (Save
  Image, Messages, Mail, Print, AirDrop): a picture (PNG, optionally with a
  see-through background), the exact lines as SVG for printing, plotters,
  cutters or embroidery, or the program itself as a `.logo` file. Where
  sharing isn't available, these download instead.
- Drag to move around the picture, pinch or use + / − to zoom, # for a grid.

## The language

Upper or lower case both work. `;` starts a comment.

| Words | What they do |
|---|---|
| `FORWARD 50` / `FD 50` | move forward 50 steps |
| `BACK 50` / `BK 50` | move backward |
| `RIGHT 90` / `RT 90` | turn clockwise 90 degrees |
| `LEFT 90` / `LT 90` | turn anticlockwise |
| `PENUP` / `PU`, `PENDOWN` / `PD` | stop drawing / start drawing |
| `SETPENCOLOR red` / `SETPC red` | black, gray, white, red, orange, yellow, green, blue, purple, pink, brown |
| `SETPENCOLOR HSL 200 80 50` | any colour: hue (an angle, 0–360), how colourful (0–100), how light (0–100) |
| `SETPENCOLOR 200` | a plain number is a hue |
| `SETPENSIZE 5` | thicker or thinner line |
| `CLEARSCREEN` / `CS` | wipe the picture and go home |
| `HOME` | go back to the middle, facing up |
| `HIDETURTLE` / `HT`, `SHOWTURTLE` / `ST` | hide or show the turtle |
| `REPEAT 4 [ ... ]` | do the things in `[ ]` 4 times |
| `TO NAME ... END` | teach the computer a new word |
| `TO NAME :SIZE ... END` | a new word that takes a number |
| `RANDOM 10` | a number from 0 to 9 |
| `+ - * / ( )` | arithmetic, e.g. `FORWARD :SIZE * 2` |

```logo
TO SQUARE :SIZE
  REPEAT 4 [ FORWARD :SIZE RIGHT 90 ]
END

REPEAT 12 [ SQUARE 100 RIGHT 30 ]
```

New words can be used above where they're taught. A word that calls itself as
its very last step can go on forever, like a growing spiral, until Stop:

```logo
TO SPIRAL :SIDE
  FORWARD :SIDE
  RIGHT 91
  SPIRAL :SIDE + 2
END

SPIRAL 1
```

## How the code is arranged

```text
index.html, styles.css      the page
src/app.js                  wires buttons, editor, turtle and projects together
src/editor.js               the program: cards, or a text box
src/cards.js                drawing the cards, tapping and dragging them
src/blocks.js               move, repeat, teach a word: text in, text out
src/instruments.js          dial, ruler, stepper, colour wheel, number pad
src/geometry.js             works out the whole drawing from a program
src/logo.js                 the language: words -> instructions (no screen here)
src/engine.js               Run / Step / Stop: feeds instructions to a device
src/turtle.js               the on-screen turtle (a "device") and its drawing
src/export.js               the drawing as SVG and PNG, and sharing
src/projects.js             saving, opening, names, copies
test/                       tests (language, geometry, editor, export, blocks)
```

The interpreter in `logo.js` doesn't draw anything. It hands out one
instruction at a time (`FORWARD 50`, `RIGHT 90`, ...) and the engine passes
each one to a device. The device today is the on-screen turtle. A robot turtle
can be another device with the same few methods (`forward`, `turn`, `setPen`,
`stop`, ...), and programs won't need to change.

Everything is plain JavaScript with no libraries or build tools, so a child can
one day open these files and change how their turtle works.

## Design choices

- Procedures with inputs, arithmetic and `RANDOM` are already in: they were
  cheap to add, and "teach the computer a word" is the most important idea.
- The program text is the single source of truth. Instruments edit it by
  replacing a span of text, so saved projects and `.logo` files stay plain,
  readable Logo.
- While a program has a typo, the drawing keeps showing the last version that
  worked. A mistake part-way through a running program still draws everything
  before it.
- `RANDOM` uses a fixed seed so the picture doesn't jump while you drag
  things; *Run* picks a new one.
- Endless programs are drawn for a moment and then a note suggests *Run* to
  watch them.
- No custom turtle shapes or sounds yet.

## Ideas for next, once we've watched it in use

- Show the numbers being used while stepping (`FORWARD :SIZE` → `FORWARD 100`).
- Let the turtle become a plane, a dinosaur, or something they draw.
- `IF` and `STOP`, so recursive words can decide when to finish.
- The robot: a device that speaks to an ESP32 or Pico W over Web Serial or
  Bluetooth. Note that iPad Safari supports neither, so the robot may want a
  small Wi-Fi bridge, or the Linux workstation.
