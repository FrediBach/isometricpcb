# Testing

`npm test` type-checks the tests and runs them all, in about a minute, offline (`test/setup.ts` makes any `fetch` fail). Run it after every change, next to `npm run build`.

```bash
npm test               # type check the tests, then everything
npm run test:unit      # only the unit tests
npm run test:watch     # unit tests, rerun on save
npm run test:update    # accept changed goldens, after looking at them
```

Tests and the calibration lab start from `REFERENCE_SETTINGS` (`src/settings.ts`), not the app's `DEFAULT_SETTINGS`, so changing what a new drawing starts from moves no golden and no calibrated tone. The layout also measures tone with the reference pens and sun. The draw lab uses the app's defaults.

## Unit tests (`test/unit/`)

| File | What it pins down |
| --- | --- |
| `board.test.ts` | The board fits the drawing area at many turns, tilts and proportions and is as large as it can be; without its edge it runs past the drawing; its outline. Every kind of part: its pads lie within its courtyard, and turned each way it draws as a finite solid within its courtyard |
| `layout.test.ts`, `layout-steered.test.ts` | The board rules (`test/support/board-rules.ts`), split over two files so their layouts run side by side. The first lays out plain pictures and the app's defaults: the astronaut, also with long routing, the astronaut and the landscape at the app's defaults, a gradient square on, a disc in through-hole, also with supply branches, stripes past the edge, and a dense close landscape. The second lays out what steers a layout: masks and pins of every kind on a board and past the edge, tuned buses with wide traces, curved corners, every exotic type, component rules with a masked rule, and exotic pins in through-hole. Each board has parts, traces and vias; quarter turns and no overlapping courtyards; parts on the board but connectors, which face out over the edge they stand on; unique designators with their kind's letter; traces at multiples of 45° but where they leave a pad or curve, on the board and never crossing another net; vias clear of each other; the same settings giving the same board and another seed another. And a darker picture lays down a busier board |
| `route-corridors.test.ts` | Signal lanes stay ordered and clear of obstacles. A rejected strip releases its pins. A pair without facing signal pins uses none of the pass's tries. A real pad-to-pad connection crosses the logo diagonal with the pour visible or hidden. |
| `place-strips.test.ts` | A lettering stroke carries a complete resistor–capacitor connection. The fixtures check its pad ownership, copper, placement, reserved ground, local settings and the pour switch. |
| `silk.test.ts` | The title and revision fit together inside rounded edges and on one printable panel. Both lines stay legible when copper and preserved space limit placement |
| `art.test.ts` | Reading SVGs: path data with compact arc flags, shapes, transforms, style sheets, `use`, knockouts, and refusing text-only and empty files. Board art lies where it is put at the size asked, turns anticlockwise, and a board laid out round it in copper and in silkscreen past the edge keeps every part, trace, via and hole off it |
| `art-library.test.ts`, `art-placement.test.ts`, `motif-settings.test.ts` | Every illustration and caption, custom lettering, repeatable automatic placement, switching to Manual, keeping clear of reserved paper and imported art, pens, shared links, snapshots and design files |
| `masks-pins.test.ts` | Masks and pins in links keep what is valid; a mask's value inside, outside, inverted, at half amount and across its feather; switches; tints colour only inside; pins on a board get outcomes, and part, edge and block pins land where asked |
| `direct-control.test.ts` | Pins that remove, turn or swap the part under them, masks that re-roll their area with a seed of their own, and board types: the board rules with each, a removed part gone and nothing else moved, a turned part's pads turned with it, a swapped part in its place, edge connectors keeping their turn, a re-rolled area changing inside and keeping its layout well outside, and every board type's settings in range and recognised again |
| `layout-style.test.ts` | The block mix and Layout style: the board rules at each control's ends, a block mixed up taking more of the plan and one mixed out none, also under a mask, tidy alignment turning passives one way, spacing leaving more room, connectors only on the edges allowed and inside a board past the edge, sub-circuits placed as wired units whose copper the router lays as reserved, a USB socket with its protection facing out, and placement care hiding less behind raised bodies |
| `stack.test.ts` | Stacked boards. The deck camera projects as the main camera does with the deck's point moved, and `ground()` goes back. Deck settings are clamped, and a deck that is off takes the decks on it with it. The cases are a shield, a tower, decks side by side, modules, every shape, and Auto towers and side by side. It checks the board rules on every deck. Every deck stands inside its parent and apart from its siblings, and nothing under it is too tall, hot or barred. Each post's holes and each link's halves meet on both boards, and every function places its anchors and takes what it carries from below. The stack stays in the drawing area, and the same settings give the same stack. Auto draws each function once but General and Sensors, and **Make editable** keeps Auto's decks where they stand. With stacking off, the goldens show nothing moved. A processor pin, an edge pin and a mask dropped over a shield act on the shield: the pin's part is on it, the edge pin's socket on its nearest edge, and the mask's setting changes over it |
| `plot.test.ts` | Joining and ordering strokes, SVG output and `recolor()`, reading pens back with `layersOf()`, machine coordinates and G-code |
| `panels.test.ts` | Sets of sheets: layout, clipping to each sheet, planning and each sheet's own SVG |
| `grbl.test.ts` | The GRBL streamer against a simulated controller |
| `package-style.test.ts` | All three constructions produce distinct plotted strokes for every catalogue size and placement variant when the footprint, part number and every other seed decision are held fixed. The fixtures cover the full component catalogue |
| `markings.test.ts` | Chip markings: every package's lines can be lettered, date codes never come after the board's year, the same part gets the same marking, like packages on a board share a part number, and a seed pin's part ignores the board's seed |
| `humanize.test.ts` | Hand-drawn wobble stays within its bounds and is repeatable |

## Drawing tests (`test/render/`)

`drawings.test.ts` draws whole boards as the worker does from pictures: the astronaut (`lab/images`), a transparent logo with Preserve empty space, and pictures made in code (`test/support/pictures.ts`): a gradient on a board past the sheet, a disc in through-hole, a white cross over two sheets, humanized, with buses following lines, a landscape steered by masks (a tint, local settings, a block) and pins, a landscape laid out round an SVG logo in the copper (`test/support/art.ts`), a tower of two decks over the astronaut, and a processor module beside a castellated radio module on the landscape past the sheet. For each:

- its golden (below),
- every stroke is finite and on the sheet,
- it looks more like its picture than blank paper,
- every pen but the package pen draws something, and the margin carries its notes.

At the end it draws the first case again and requires the identical SVG, which catches state leaking between drawings. The imprint dates each sheet, so the clock is pinned to `DRAWN_ON` (`test/support/clock.ts`).

### Goldens

`test/golden/<id>.json` records each drawing's counts (parts, pads, traces, vias) and each pen's and feature's strokes and ink to the 10 mm. A changed golden says the drawing changed. Look at `test/out/<id>.svg` (`node lab/view.mjs test/out/<id>.svg` paints it to PNG), and the draw lab's views for the same picture, then accept with `npm run test:update` only if every change is meant.

## Labs

- `npm run draw`: boards from pictures, with PNGs, close-ups, plan and squint views and numbers ([likeness.md](likeness.md#the-draw-lab)). Use `--name` to keep a run and compare before and after a change, and `--art file.svg` to lay board art on each picture.
- `npm run draw -- --motifs --name illustrated-notes` draws every illustrated note at 32 mm with a 0.35 mm pen in `lab/out/illustrated-notes/motifs.png`. To see one on the board, use `npm run draw -- --images astronaut --json '{"motif":{"mode":"auto"}}'` or supply `'{"motif":{"mode":"manual","id":"led","variation":0}}'` for the first LED. The lab reports the centre in sheet mm for close-ups.
- `npm run draw -- --routing-report --images astronaut --name routes` also writes `astronaut-routing.json`. Its `corridors` entry counts component pairs on suitable strips and lists the completed connections, with `pairsAt` giving the sheet position of each one’s midpoint for close-ups. `withoutPins` names the pairs of components that lacked eligible facing pins, and `failedPairs` names the two actual pins for each unsuccessful search. The top-level counts cover long topology links and candidate pin checks that found too little space to escape. The same pin may be checked more than once. To see which later connections changed between runs with identical placements, compare the `laterPairs` lists by designator and pin number. They record pad pairs joined after the long links, including buses and supply branches. Fan-outs and stitching have no second pad. The accompanying `astronaut-connections.json` lists the placed assemblies and the pin pair on each required net.
  - `withoutPins` gives, for each part of such a pair, why it had no pins: `noFacingRow` (no pin row faces the other part by the bus test), `noSignalPin` (the facing row has no signal pin) or `pinsTaken` (its signal pins are taken or walled in). `withoutPinsByCause` counts the pairs by the first cause of the two in that order, and `partsWithoutPins` counts the kinds of part lacking pins under each cause. `tries` counts the strips that used one of the pass's 12 tries.
  - `banks` reports the pass that places resistor–capacitor banks on dark strokes. `cells` counts the pour cells by the first check that stopped each: `tone` (no point of the cell is dark ground open to routing), `direction` (the stroke through it is not clearly longer than wide), `along` (its centre line is too short for the smallest bank), `flank` (wider than 16 mm, or no lighter ground on both sides), `served` (signal parts already stand before and after), `part` (parts leave too short a free span, or stand within two pitches of the site) or `candidate`. Cells along one stroke can share a candidate. `candidates` counts what ended each candidate: `placed`, `fit` (no recipe fitted), `spacing` (an earlier bank stood within 12 pitches), `limit` (the board's three banks were placed first) or `shortlist` (outside the best 96).
  - `stripTurns` names the dual-row chips placement turned to face a signal row along their strip (`refs`), and those of them that end a corridor lane (`inLanes`).
  - `multiPartNets` counts the traced nets that join pads of more than one part.
- Target regions are named once in `lab/images/regions.json`, per picture: a box in sheet mm at that picture's lab preset, with an optional `tone` limit that keeps only ink over source tone at or below it. Each view's JSON then has a `regions` entry with the hatch (`pour`) and plane outline (`pour/edge`) ink, strip copper (`traces/strip`: corridor lanes and bank tracks) and other trace ink, and the 5 mm tiles, aligned to the drawing area, that bear hatch but no trace. With `--routing-report` it also counts the bank pass's cells and candidates in the box. `--baseline <run>` reads `lab/out/<run>/<picture>.json` and adds `reached`: how many of that run's hatch-only tiles strip copper now reaches. Draw the baseline with Ground pour on, or it has no hatch-only tiles.
- `npm run calibrate`: each zone's tone at each zoom; `--write` updates `src/materials.ts` ([likeness.md](likeness.md#calibration)).
- `node lab/view.mjs <file.svg> [px per mm]`: paint any finished SVG to PNG.


### Component contact sheets

`npm run draw -- --packages --name seeded-packages` writes an index and zoomable SVG sheets to `lab/out/seeded-packages/`. Each group shows three part seeds on the same footprint with the same camera angle. Each row follows one seed from a broad pen through half detail, seven drawing scales and a fine pen at full detail. A cell can show only pads or go blank when its body and strokes fall below the plotting thresholds. The lab uses the board renderer for the copper, depth buffer and final strokes.
