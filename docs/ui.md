# Interface and state

The visual rules are in [DESIGN.md](../DESIGN.md). This is how the interface is wired.

## State

`App.tsx` holds the settings (`Settings`, `src/settings.ts`) in React state and in a ref (`live`) the renderer reads without waiting for a render. The picture lives in `app/use-picture.ts`: it loads the stored picture when `set.image` changes (`app/image-store.ts`, normalised to at most 1024 px and kept in Cache Storage under a content id), reads a new file, and hands the renderer the one on hand.

The board art lives in `app/use-artwork.ts` in the same way: `set.art` is its content id, and `app/art-store.ts` checks a chosen SVG by reading it with `readSvg()` and keeps its source in Cache Storage under a hash of it.

## Changing a setting

Every control calls `useSettings().change(key, value, fromSlider)`. It commits the new settings, persists them, and schedules a drawing: at once for keys and selectors, 220 ms after the last move for sliders. Background colour only recolours the finished SVG. Pen colours go through `setPens()`/`recolorPens()`, which recolour the SVG and ask the worker to score it again, but never redraw.

## Renderer (`app/renderer.ts`)

One job at a time on the worker, always the latest settings next. It sends the picture only when the worker doesn't have it (the worker keeps the last two, and asks again if it lost it), and the board art's SVG source likewise (until it has loaded, the board is laid out without it), forwards progress to the status line and the progress card, and turns `done` into a `RenderResult`: the SVG, stats, counts, the board's size, its plan for the Plan view, and its likeness through the pens it was drawn with.

## Progress

The worker reports the steps in `app/stages.ts` (laying out, etching, placing parts, light and shade, inking, planning the pen path). `components/drawing-progress.tsx` shows a card with an isometric line icon for each, after 350 ms so quick redraws don't flash.

## Pen plot

The **Pen Plot** button in the stats footer opens `components/plot-dialog.tsx`. It is lazily loaded on first open and then stays mounted, so a plot carries on, and the connection is kept, while the dialog is closed. `app/plot-activity.ts` is a tiny store the dialog writes to from its handlers; the button reads it to light its lamp.

- `gcode.ts` reads the pen layers back out of the finished SVG (`layersOf()`), so plotting needs nothing from the worker and always matches what is on show, colours included. `layerCode()` maps sheet mm to machine mm (`machine()`: optional quarter turn, origin top left or bottom left), simplifies each stroke to 0.02 mm and writes `G0` travel, `G1 Z` pen moves at 2500 mm/min and `G1` drawing at the plot speed (`speed` × 60 mm/min). `gcodeFile()` writes one file for all pens with `G92 X0 Y0` at the start and `M0` before each new pen.
- `app/grbl.ts` drives GRBL 1.1 over Web Serial at 115200 baud. Lines stream with character counting (at most 127 bytes in GRBL's receive buffer), and real-time bytes skip the queue: `?` every 250 ms for status, `!` hold, `~` resume. `stream()` ends with `G4 P0`, which GRBL answers only once the moves are done. `stop()` holds, waits for the carriage to stop, soft-resets to drop the rest of the job, unlocks, lifts the pen and goes back to the origin using the last `WCO` it saw.
- `app/use-plotter.ts` is the session: connection phase, whether the origin is set, and the job. The job is a snapshot of the drawing taken when its first pen starts, so a redraw midway can't mix two drawings; the dialog offers Start over when the drawing has changed. The origin corner and the turn are locked once a pen has plotted, so the layers line up.
- The plotter set-up (pen-down Z, origin corner, turn) belongs to the machine, not the drawing. It is kept in `localStorage` under `isometricpcb:plotter`, not in `Settings`, so it never reaches the URL.

The UUNA TEK 3.0 runs GRBL 1.1 on a DrawCore board. The pen hangs on a Z axis with Z0 up and about Z10 at full press. X grows to the right and Y towards you, so the origin is the top-left corner of the paper. These defaults follow the community UUNA TEK controller and the maker's G-code guide.

## Persistence

`app/model.ts`:

- `persist()` writes the settings to `localStorage` (`isometricpcb:settings`) and to the URL hash: `#seed/key=value&…`, every setting that differs from `DEFAULT_SETTINGS`. Masks and pins go in as JSON, numbers to four places; `validate()` reads them back through `validMasks()` and `validPins()`, which drop anything malformed. The picture's and board art's ids and names and the plot speed stay out: a link carries the drawing's settings, not the picture or the artwork, which stay in the browser they were chosen in.
- `loadSettings()` merges defaults ← saved ← hash, then `validate()` keeps known values only and numbers in range. A hash resets every shared setting to its default first, so the receiver's own saved settings don't leak into a shared drawing; it keeps the receiver's picture.
- Pasting a link into an open tab fires `hashchange`, and `App` reloads to read it.

## Sets of sheets

The Sheet section's **Several sheets** switch picks **Tiles** or **Views**. With **Views**, each of 1–4 sheets draws the same board at its own **Zoom** (½× to 8× the Zoom setting, on a log dial) round its own point (**Across**, **Down**) of the 1× drawing (see [coordinates.md](coordinates.md#views)); the image, plan, masks, pins and the title are shown and edited on the first sheet, through its view, and files are named by view. With **Tiles**, **Sheets across** and **Sheets down** (1–4 each) split the drawing over a set of sheets, and **Gap between sheets** sets the space between them as they hang, frames included (see [coordinates.md](coordinates.md#panels)). `RenderResult.layout` says how the drawing on show is split, and `sheet` is then the whole wall. The preview (`Sheets` in `components/stage.tsx`) lays a sheet of paper under each panel with the stage showing through the gaps; the paper colour moves from the SVG onto the sheets. **Download** gives one SVG for a single sheet, and for a set a ZIP (`app/zip.ts`, deflated with `CompressionStream` where there is one) of one SVG per sheet, named by row and column. The plot dialog shows a small plan of the set to pick the sheet to plot; it is fixed while that sheet's plot is under way, and the pen table measures that sheet's own strokes. G-code files carry the sheet's row and column in their name and title.

## Panel sections

`components/sections.tsx` holds the numbered sections, built from the field patterns in `components/fields.tsx`:

1. **Image**: the image well (`components/image-well.tsx`) in the board's proportions (or the drawing area's, without the board's edge), Fill or Fit. In Fill, when the board couldn't take the picture's proportions, dragging or the arrow keys move the crop. A help button explains how a picture becomes a board.
2. **Image tone**: Brightness, Contrast, Colour, Likeness, Hatching from image, Preserve empty space and its Highlight cutoff.
3. **Masks** (`components/mask-panel.tsx`): ellipses, rectangles and polygons over the picture, each asking for a block, changing settings inside it, or tinting the picture before it is read. See [Masks and pins](#masks-and-pins).
4. **Pins** (`components/pin-panel.tsx`): blocks, parts, edge connectors, mounting holes and part seeds pinned to the picture, each marked *no room* when the layout couldn't honour it. The Exotic group can pin any exotic component, including a row of Nixie tubes or dekatrons, even when automatic placement is off for its type.
5. **Board art** (`ArtworkSection`): an SVG dropped or chosen, shown in the art well (`components/art-well.tsx`) over the picture as it will lie, dark paint in ink and light paint cutting it away; drag it or use the arrow keys to move it. Copper | Silkscreen, Size, Turn, Line width and Solid fills, with Choose another and Remove.
6. **Board**: Scale (a log dial from 1:1 to 8:1), Rotation, Tilt, Whole board, Corner radius, Technology, Density, Block size, Routing, Buses follow image lines, Spreading buses; under Traces, Corners (Angled or Curved), Trace width, Bundling, Length tuning and Teardrops.
7. **Parts and copper**: relative weights for small, medium and large footprints, part height, the layers (Ground pour, Silkscreen, Designators, Heat sinks, Mounting holes, Leads and pins, Dark package tops), while the pour is on its shape (Organic to angular, Rounded corners, and Smallest and Largest pour on log dials; see [board-rules.md](board-rules.md#ground-pour)), and a key for each type of component (`PART_TYPES` in `src/part-types.ts`: resistors, capacitors, crystals, connectors and the rest). A type switched off is left out of placement and circuit art, and other parts take its room; pinned parts stay. Under it, **Exotic components** has a key for each opt-in type (`EXOTIC_TYPES`: valves, Nixie tubes, VFD tubes, tuning capacitors, core memory, air-core coils, bare dies, dekatrons, open relays, crystal detectors, ferrite aerials, spiderweb tuning coils, windowed UV EPROMs, rotary wafer switches, glass reed switches, capacitive humidity sensors, subminiature incandescent lamps and ferrite pot-core inductors), all off at first; the setting `exotics` lists those switched on. Under them, **Component rules** (`components/rule-panel.tsx`) add a rule for a type picked from a menu, as pins are added: Likelihood (0 to 400%), Smallest and Largest size, the dials' ends meaning no limit, and Orientation, from all vertical to all horizontal, greyed as *As laid out* until moved and with a key to go back (`partRules`, see [board-rules.md](board-rules.md)). A rule for a type switched off says so. The summary counts the types still on once any is off, the exotic types switched on and the rules.
8. **Drawing detail**: Detail, Humanize.
9. **Light**: Shadows, Shade sides, Sun direction, Sun height.
10. **Sheet**: size and orientation, sets of sheets, background, margin, frame and margin notes, creator credit.
11. **Pens**: palettes (`palettes.ts`), the five pens with locks, Harmonise (`harmony.ts`), Undo and Copy, pen width, one black pen, custom layer pens.
12. **Seed**: the number and Shuffle.

Below them, Reset to defaults keeps the picture and the board art.

The title block (`components/title-block.tsx`) records the board's name (editable in place), the sheet, the scale and the pens with a palette menu. Under **Board → Title and revision**, Auto finds room for the lettering, Manual lets you drag the block or click a spot on the preview, and Hidden omits it from the board and margin. Dropping the title finishes placement and removes the guide. Choose **Move on preview** to adjust it again, or **Done** to leave it in place. In Manual, **Title X** and **Title Y** position the centre as percentages from the board’s left and far edges. **Letter height** sets the title’s cap height in board millimetres. These settings travel with shared links.

## Masks and pins

Both live in the settings (`imageMasks`, `imagePins`), in fractions of the picture's width and height, so they stay put on the picture whatever the view. `placement()` in `App.tsx` builds the same `PictureMap` (`image-map.ts`) the worker lays the board out with: affine maps between picture pixels, sheet mm and board mm, the board's edge, and the part of the picture that shows. `app/use-editing.ts` keeps which mask or pin is being edited, never both at once.

- **A mask's component rules** use the same panel at the foot of its settings; a new one starts from the drawing's rule for that type, so it changes nothing until moved.
- **A mask being edited** (`components/mask-editor.tsx`) is drawn over the preview with handles: drag the body to move it, its handles to size it, the stem's knob to turn it (in 15° steps with Shift); a polygon's corners move one by one, the dot in a side pulls out a new corner, and a double-click on a corner removes it. Its tint shows on the image well and the Image view once the drawing is done, from the tinted picture the worker sends back (`RenderResult.tinted`).
- **The pins** (`components/pin-layer.tsx`) show as markers while one is selected: blocks as their circle, edge connectors on the board's edge pointing in. Dragging a marker moves it; a click on the drawing moves the selected pin there (edge pins snap to the nearest edge). A lens in the corner (`components/pin-lens.tsx`) shows the drawing round the selected pin, enlarged.
- After each drawing the worker returns `pins`: for each pin that is on, whether the layout honoured it. The panel and the markers mark the rest *no room*.

Masks and pins never reach the camera or the sheet: changing one lays the board out again, or only redraws it when it changes drawing settings alone.

## Preview views

The toolbar's three lamp keys lay views over the preview (`components/stage.tsx`):

- **Image**: the picture at half strength where it lies: on the board in perspective (an affine map of its corners onto the board's, in sheet mm), or flat on the sheet without the board's edge.
- **Squint**: the drawing blurred by 1.5 mm, to show its tone from a step away.
- **Plan**: the board's blocks multiplied into the paper (`components/plan-layer.tsx`), from the plan the worker sends with each drawing (`PlanView`: the zone grid and where its corners land on the sheet), with a legend card listing each block, what it holds and its share of the board.

The stats footer shows each pen's ink, lifts and time, what planning saved, the board (size, parts, pads, traces, vias), the likeness out of 100 and how long the drawing took.

## Optional drawing colours

`customLayerPens` enables `layerPens`, a partial feature-to-pen mapping keyed by `LAYERS` in `settings.ts`. Missing entries keep their usual pen. Assignments redraw so pen groups and statistics stay accurate.

`customBackground` and `background` use `recolor()` without scheduling the worker. The SVG root gets a CSS background colour; no filled geometry is added.

The component mix uses the longer courtyard dimension, including pads. Small footprints are under 4 mm, medium are 4 to under 9 mm, and large are 9 mm or more. Equal positive weights give the usual mix. Raising one weight favours that class where it fits. Zero excludes it, including assemblies that require it. Plan reports the actual counts across the board and the metres of visible trace ink on the sheet. Density controls overall packing.

Routing runs from 0 to 1,200%. Above 200%, fan-outs extend farther. In the circuit-art preview, longer image strokes can reserve copper before parts fill the surrounding area, and pin banks can carry up to eight lanes. Above 400%, long lines run first along the board's tree of who talks to whom: from chips to their processor, between parts that talk, and from connectors to the main processor ([board-rules.md](board-rules.md)). Circuit-art also reserves board-spanning pin banks and fits parallel rails into open strips of the picture. Plan shows the longest continuous top-side trace in board millimetres alongside the visible trace ink on paper. At the highest settings, routing corridors take space that could otherwise hold parts.
