# AGENTS.md

Floating Input turns any picture into a circuit board drawn as an isometric 3D scene of plotter-ready SVG linework. It is a static Vite + React 19 + TypeScript app with no backend and no network use. All drawing happens in a Web Worker.

Read [docs/](docs/README.md) before changing the drawing code. Start with [docs/architecture.md](docs/architecture.md), read [docs/coordinates.md](docs/coordinates.md) before touching geometry, and [docs/board-rules.md](docs/board-rules.md) before touching placement, routing or the silkscreen.

## Commands

```bash
npm install
npm run dev        # dev server
npm run build      # tsc type check + vite build: run this to verify every change
npm run doctor     # React Doctor; run after changing React code
npm test           # unit tests and golden drawings, offline, ~1 min (docs/testing.md)
npm run test:update   # accept changed goldens once you've checked the change is meant
npm run draw       # draw lab: lab/images → lab/out/<name>/ (SVG, PNG, close-ups, plan, squint)
npm run calibrate  # measure each zone's tone at each zoom; --write puts it in src/materials.ts
node lab/view.mjs test/out/<case>.svg   # paint a finished SVG to PNG
```

`npm run build` and `npm test` must both pass. A drawing change shows up as changed goldens in `test/golden/`: read the diff, look at `test/out/*.svg` (paint them with `lab/view.mjs`), and accept it with `npm run test:update` only if every change is meant. For drawing changes, also compare `npm run draw` before and after (`--name`), look at its close-ups (`--closeups x,y,width;…`), its plan and its squint view, and say what you could not check by eye. A change to what a zone lays down needs `npm run calibrate -- --write`.

## Map of the code

- `src/worker.ts`: picture → `boardScene()` → `render()` → `planDrawing()`; scores likeness.
- `src/scene.ts`: the pipeline and its caches (`LOOK` settings re-read the picture, `LAYOUT` settings lay the board out again, the rest only redraw it), and `onBoard()`, which lays the picture on the board in perspective.
- `src/board.ts`: the `Board`, `Plan`, `Part`, `Pad`, `Trace`, `Via` types; zones; the board's size and outline.
- `src/zones.ts`: the plan, matching each cell's zone and fill to the picture. `src/materials.ts`: each zone's calibrated tone, written by the calibration lab.
- `src/place.ts`: placement, and the pins that change the part under them. `src/board-types.ts`: board-type presets. `src/footprints.ts`: every kind of part's pads, courtyard, height and designator letter.
- `src/route.ts`: the octilinear router, vias, buses, stitching. `src/silk.ts`: silkscreen.
- `src/art.ts`: board art: an SVG read without a DOM, laid on the board, and the ground it keeps (`ArtKeep`) that placement, routing and lettering stay off. `src/app/art-store.ts`, `use-artwork.ts`, `components/art-well.tsx`: storing and placing it.
- `src/tune.ts`: drawing, measuring and tuning the pour. `src/pour.ts`: the pour's planes (weights, traced zones, clearances, outlines, hatch angles).
- `src/render.ts`: pass order for one drawing. `src/models.ts`: the parts as solids. `src/markings.ts`: what is printed on chips, made at drawing time from each part's kind, size and seed. `src/solid.ts`: prisms, cylinders, shading, face hatching.
- `src/raster.ts`: `Paper` holds the depth buffer, masks, hidden-line tracing and per-pen output. `src/camera.ts`: the camera.
- `src/image-read.ts`, `image-fit.ts`, `image-tone.ts`, `image-hatching.ts`, `image-space.ts`: reading the picture, placing it, OKLab and likeness, tone-driven hatch spacing, preserved blank space.
- `src/image-map.ts`: affine maps between picture pixels, sheet mm and board mm. `src/image-masks.ts`, `image-tint.ts`, `image-pins.ts`: masks and their field of local settings, tinting, pins. Read settings a mask can change through the field (`masks.board?.at(key, x, y)`), not straight from `set`.
- `src/lod.ts`: level-of-detail rules, one per kind of thing.
- `src/plot.ts`, `src/panels.ts`: stroke planning, SVG, sets of sheets. `src/gcode.ts`, `src/app/grbl.ts`, `src/components/plot-dialog.tsx`: pen plotting. `src/rehearsal.ts`, `src/components/rehearsal.tsx`: the plot played on the sheet, and a running plot followed (`src/app/plot-live.ts`).
- `src/app/use-snapshots.ts`, `snapshot-store.ts`, `design-file.ts`, `setting-changes.ts`, `src/components/snapshots.tsx`: snapshots, kept drawings to compare with and restore, and design files that carry a drawing to another browser. `SETTING_LABELS` names every setting.
- `test/`: Vitest. `unit/` for pure logic and the board rules, `render/` draws the cases against `golden/`. See [docs/testing.md](docs/testing.md).
- UI: `src/App.tsx`, `src/app/` (model, renderer, picture store), `src/components/`. Visual rules are in [DESIGN.md](DESIGN.md).

## Rules that are easy to break

1. **Pick the right coordinate space.** The board and drawing code use board millimetres (x along the board, y across it and up, z up from the top face, origin at the board's centre). `Paper` and pens use sheet millimetres with y pointing **down**. Use `cam.sx/sy/depth` to project and `paper.on()` for masks in sheet mm.
2. **Keep it deterministic.** Never use `Math.random()` in drawing code. Placement uses `sequence(set.seed …)` streams and `hash(…, set.seed, SALT)`; each decision gets its own salt, so grep for a salt before you use it. The same picture and settings must give the same board.
3. **Keep boards plausible.** Parts on the 1.27 mm grid, turned only by quarter turns, courtyards never overlapping, on the board (connectors may stand out over the edge by up to 3 mm, facing out). Traces octilinear, never crossing another net. `test/unit/layout.test.ts` and `layout-steered.test.ts` check these on every test picture (the rules are in `test/support/board-rules.ts`); keep them passing.
4. **Respect the pass order in `render()`.** Fill masks before anything reads them. Call every `fillFace` before `finishDepth()`, and every `line3`/`sheet` after it. The board's edge and holes are drawn after preserved space is trimmed, so the board always stands whole.
5. **Emit linework only.** A part's model returns a `Solid`: `faces` go to the depth buffer, `lines` (3D) and `flats` (sheet x, y, depth) to pens, `casts` to shadows. Use the pen constants (`SHADOWS`, `COPPER`, `SILK`, `TOPS`, `LINEWORK`), never raw numbers.
6. **Gate features.** Check the relevant setting (`set.leads`, `.pour`, `.topHatch`, …) and a level-of-detail rule from `src/lod.ts`: `shows(cam, LOD.thing, size)`. Never compare `cam.lod` with a bare number, and keep `cam.s` for unit conversion. Space hatching with `cam.gap(mm)` and tone hatching with `cam.tone(mm)`.
7. **Pen colours never trigger a redraw.** They go through `recolor()` on the finished SVG. The layout reads the picture with the reference pens (`REFERENCE_PENS`) on white paper, so pens never move a part.
8. **Fetch nothing** but the app's own files (the sample photograph is `public/sample.png`). The picture stays in the browser (`src/app/image-store.ts`); links carry settings and the seed only.

## Code style

- Geometry is flat number arrays: `[x0, y0, x1, y1, …]` for 2D and triples for 3D. Rings run counter-clockwise. Don't call `.reverse()` on a flat array: it swaps x and y.
- Use the existing short names in hot code: `B` (Build), `M` (Masks), `paper`, `cam`, `set`. Avoid allocations in per-pixel loops.
- Comments are plain British English and say *what* and *why* in a sentence. Exported types and functions get a `/** … */` line. Match the tone of the code around you.
- TypeScript is strict with `noUnusedLocals`/`noUnusedParameters`. Prefix intentionally unused params with `_`. The `@/` alias maps to `src/`.
- UI: shadcn/ui parts live in `src/components/ui` and belong to this repo. Use tokens from `src/index.css` and stay inside the five-colour palette (see DESIGN.md). Settings controls use `useSettings().change`.

## Common tasks

Recipes are in [docs/extending.md](docs/extending.md): a new kind of part, a new setting, a new zone. When a change makes the docs wrong, update `docs/`, `README.md` or `DESIGN.md` in the same change.
