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

Projects can also be saved out as plain `.logo` text files (Projects → *Save
as file*) and opened again with *Open a file*. These files are the backup.

A hardware keyboard helps a lot: the on-screen keyboard covers half the canvas.
⌘-Return runs the program and Esc stops it.

## How it works

- **Buttons write words.** Pressing *FORWARD* moves the turtle and adds
  `FORWARD 50` to the program. The numbers under the buttons can be changed.
  The colour dots add `SETPENCOLOR red` and so on.
- **Run** clears the picture and runs the whole program from the top, so the
  picture always matches the words. **Step** does one instruction at a time,
  highlighting the next one before it happens. **Stop** always works, even for
  a loop that never ends.
- **Clear picture** wipes the drawing but leaves the program alone.
- Errors say what's wrong in plain words and mark the spot:
  *"I don't know how to RUNWAY yet. You could teach me with TO RUNWAY."*
- Every change saves itself. **Projects** shows a picture of each drawing.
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
src/editor.js               the program text box, with highlighting
src/logo.js                 the language: words -> instructions (no screen here)
src/engine.js               Run / Step / Stop: feeds instructions to a device
src/turtle.js               the on-screen turtle (a "device") and its drawing
src/projects.js             saving, opening, files
test/logo.test.js           tests for the language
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
- The whole program is checked before it runs. A typo on the last line shows
  up before the turtle moves, rather than after it has drawn half the picture.
  Classic Logo does the opposite, so we may want to revisit this after watching
  a child use it.
- Pad buttons do one instruction right away. They don't re-run the whole
  program. *Run* is what makes the picture match the words again.
- No custom turtle shapes, sounds, or undo history yet. The textarea's own
  undo works.

## Ideas for next, once we've watched it in use

- Show the numbers being used while stepping (`FORWARD :SIZE` → `FORWARD 100`).
- Let the turtle become a plane, a dinosaur, or something they draw.
- `IF` and `STOP`, so recursive words can decide when to finish.
- A way to send a drawing to someone, or print it (real
  purpose matters).
- The robot: a device that speaks to an ESP32 or Pico W over Web Serial or
  Bluetooth. Note that iPad Safari supports neither, so the robot may want a
  small Wi-Fi bridge, or the Linux workstation.
