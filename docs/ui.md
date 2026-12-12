# Interface and state

The visual rules are in [DESIGN.md](../DESIGN.md). This is how the interface is wired.

## State

`App.tsx` holds the settings (`Settings`, `src/settings.ts`) in React state and in a ref (`live`) the renderer reads without waiting for a render. The picture lives in `app/use-picture.ts`: it loads the stored picture when `set.image` changes (`app/image-store.ts`, normalised to at most 1024 px and kept in Cache Storage under a content id), reads a new file, and hands the renderer the one on hand.

An imported SVG lives in `app/use-artwork.ts` in the same way. `set.art` is its content id, and `app/art-store.ts` checks it with `readSvg()` and keeps its source in Cache Storage under a hash of it. A generated illustration and its caption need only `set.motif`. In Auto the worker returns the chosen design and placement in `RenderResult.motif` so switching to Manual can keep both in one undoable change.

## Changing a setting

Every control calls `useSettings().change(key, value, fromSlider)`. It commits the new settings, persists them, and schedules a drawing: at once for keys and selectors, 220 ms after the last move for sliders. Background colour only recolours the finished SVG. Pen colours go through `setPens()`/`recolorPens()`, which recolour the SVG and ask the worker to score it again, but never redraw.

## Renderer (`app/renderer.ts`)

One job at a time on the worker, always the latest settings next. It sends the picture only when the worker doesn't have it (the worker keeps the last two, and asks again if it lost it), and the board art's SVG source likewise (until it has loaded, the board is laid out without it), forwards progress to the status line and the progress card, and turns `done` into a `RenderResult`: the SVG, stats, counts, the board's size, its plan for the Plan view, its likeness through the pens it was drawn with, and the settings it was drawn with (`drawn`), so a drawing kept while the next one is being made keeps its own settings.

## Progress

The worker reports the steps in `app/stages.ts` (laying out, etching, placing parts, light and shade, inking, planning the pen path). `components/drawing-progress.tsx` shows a card with an isometric line icon for each, after 350 ms so quick redraws don't flash.

## Pen plot

The **Pen Plot** button in the stats footer opens `components/plot-dialog.tsx`. It is lazily loaded on first open and then stays mounted, so a plot carries on, and the connection is kept, while the dialog is closed. `app/plot-activity.ts` is a tiny store the dialog writes to from its handlers; the button reads it to light its lamp.

- `gcode.ts` reads the pen layers back out of the finished SVG (`layersOf()`), so plotting needs nothing from the worker and always matches what is on show, colours included. `layerCode()` maps sheet mm to machine mm (`machine()`: optional quarter turn, origin top left or bottom left), simplifies each stroke to 0.02 mm and writes `G0` travel, `G1 Z` pen moves at 2500 mm/min and `G1` drawing at the plot speed (`speed` × 60 mm/min). `gcodeFile()` writes one file for all pens with `G92 X0 Y0` at the start and `M0` before each new pen.
- `app/grbl.ts` drives GRBL 1.1 over Web Serial at 115200 baud. Lines stream with character counting (at most 127 bytes in GRBL's receive buffer), and real-time bytes skip the queue: `?` every 250 ms for status, `!` hold, `~` resume. `stream()` ends with `G4 P0`, which GRBL answers only once the moves are done. `stop()` holds, waits for the carriage to stop, soft-resets to drop the rest of the job, unlocks, lifts the pen and goes back to the origin using the last `WCO` it saw.
- `app/use-plotter.ts` is the session: connection phase, whether the origin is set, and the job. The job is a snapshot of the drawing taken when its first pen starts, so a redraw midway can't mix two drawings; the dialog offers Start over when the drawing has changed. The origin corner and the turn are locked once a pen has plotted, so the layers line up.
- While a pen plots, `use-plotter.ts` publishes it to `app/plot-live.ts`, a tiny store like `plot-activity.ts`: the job, the running pen, the pens done, each stroke's first line in the stream (`layerCode()` records them), how many lines GRBL has taken and the work position from its status reports. The rehearsal layer follows it (see [Rehearsal](#rehearsal)).
- The plotter set-up (pen-down Z, origin corner, turn) belongs to the machine, not the drawing. It is kept in `localStorage` under `isometricpcb:plotter`, not in `Settings`, so it never reaches the URL.

The UUNA TEK 3.0 runs GRBL 1.1 on a DrawCore board. The pen hangs on a Z axis with Z0 up and about Z10 at full press. X grows to the right and Y towards you, so the origin is the top-left corner of the paper. These defaults follow the community UUNA TEK controller and the maker's G-code guide.

## Persistence

`app/model.ts`:

- `persist()` writes the settings to `localStorage` (`isometricpcb:settings`) and the URL hash (`#seed/key=value&…`) carries settings that differ from `DEFAULT_SETTINGS`. Masks, pins and generative art go in as JSON, with numbers to four places. `validate()` checks them through `validMasks()`, `validPins()` and `validMotif()`. Only Manual includes the custom message in the link. The picture and imported SVG, their ids and names, and the plot speed stay in the browser.
- `loadSettings()` merges defaults ← saved ← hash, then `validate()` keeps known values only and numbers in range. A hash resets every shared setting to its default first, so the receiver's own saved settings don't leak into a shared drawing; it keeps the receiver's picture.
- Pasting a link into an open tab fires `hashchange`, and `App` reloads to read it.
- Undo holds the session's last 100 settings; drawings worth keeping across sessions are snapshots (below).

## Sets of sheets

In **Sheet layout**, **Sheet arrangement** offers **Tile one drawing** or **Separate views**.

- **Tile one drawing** splits the drawing across a grid. **Sheets across** and **Sheets down** each range from 1 to 4. **Gap between sheets** measures the distance between paper edges as hung, including any frames. [Panel coordinates](coordinates.md#panels)
- **Separate views** draws the same board on each of 1–4 sheets. Each view has its own **Zoom** (½× to 8× the board scale on a log dial), **Centre from left** and **Centre from top** relative to the original drawing area. The image overlay, plan and preview editors use the first sheet’s view. [View coordinates](coordinates.md#views)

`RenderResult.layout` describes the set, and `sheet` gives the size of the whole wall. The preview (`Sheets` in `components/stage.tsx`) puts paper beneath each drawing with the stage visible in the gaps. **Download** gives one SVG for a single sheet. For a set it gives a ZIP (`app/zip.ts`, deflated with `CompressionStream` where available) of SVGs named by row and column or by view. In the plot dialog, the plan lets you choose a sheet and the pen table measures that sheet’s strokes. Its selection stays fixed while it plots. G-code files also carry the tile or view in their names and titles.

## Panel sections

The numbered sections in `components/sections.tsx` and `components/board-sections.tsx` use the fields in `components/fields.tsx`. A folded section shows its current settings or the action available there.

| Group | Section | Controls |
| --- | --- | --- |
| Source | 01 **Source image** | Choose or drop an image, try the sample photograph, and fit or crop the image. With **Fill area**, dragging or the arrow keys move the crop when the proportions differ. The image well has a help button explaining how a picture becomes a board. |
| Source | 02 **Image adjustments** | Adjust brightness, contrast, colour matching and likeness. Control how hatch spacing follows the image and which light or transparent areas stay blank. |
| Board layout | 03 **Board view** | Set the drawing scale from 1:1 to 8:1, rotation and view angle. **Board outline** holds Whole board, Mounting holes and Corner radius. |
| Board layout | 04 **Components** | **Board type** applies a preset (`src/board-types.ts`) of the block mix, technology, layout style, sub-circuits, connectors, component rules, exotic types and stacking in one change that Undo steps back: General purpose, Dev board (with a shield), Audio, Power supply, Retro computer (with a memory card), Phone (with processor and radio modules), Synth module (with a front panel), Module carrier or Nixie clock. The menu shows the type whose settings the drawing has, or *Custom* once one is moved. Set component technology, part density and block size. **Layout variation** holds the seed and Shuffle. Adjust footprint mix, size following tone and part height. **Block mix** gives each block more or less of the board. **Layout style** holds alignment, repetition, spacing, technology grouping, sub-circuits and placement care. **Connectors** sets how many there are and which edges of the drawing carry them. Choose standard or exotic types, and add component rules. |
| Board layout | 05 **Stacked boards** | Stacking is Off, Auto or Custom (`components/stack-panel.tsx`). **Auto** sets Most decks, Arrangement (Tower, Side by side, Either), Deck size, which Functions may be used, Link and Gap, reports which decks stood, and **Make editable** turns them into Custom decks in one step that Undo steps back. **Custom** lists deck cards: Function, Stands on, Shape and Size, Place, Link, Gap, Posts and Thickness, Components on this deck, Settings on this deck (the mask fields) and Seed, with an Off switch and Delete. A card reports a deck that found no room, a size that was clamped and parts refused under it. |
| Board layout | 06 **Traces & copper** | Control the amount and direction of routing, bus fan-out, trace corners, width, bundling, length tuning and teardrops. Enable the ground pour to set its shape, rounding and area limits. |
| Local edits | 07 **Image masks** | Draw ellipses, rectangles or polygons to request a block, override settings, tint the picture or re-roll the parts within an area. |
| Local edits | 08 **Placement pins** | Pin a block, part, edge connector or mounting hole to the picture, or remove, turn, swap or reseed the part under a pin. A pin is marked *no room* if the layout cannot honour it. |
| Local edits | 09 **Board artwork** | **Generative art** starts off. Auto looks for space for an illustrated note. Manual lets you choose a design and variation and replace its caption. You can also import an SVG. Place each by dragging or with the arrow keys, and set its copper or silkscreen layer, size, rotation and stroke width. SVGs also have a fill switch. |
| Drawing & output | 10 **Linework & light** | Adjust drawing detail, hand-drawn lines and lighting. **Package details** holds leads and pins, package-top hatching and heat sinks. **Board markings** holds silkscreen, component labels and title placement. |
| Drawing & output | 11 **Sheet layout** | Choose paper size, orientation, margin, frame line, margin notes and credit. Optionally give the SVG a background colour. Use a single sheet, a tiled grid or separate views. |
| Drawing & output | 12 **Pens** | Choose one black pen or use the palette presets. Set nib width and plot speed, edit and lock individual colours, harmonise, undo or copy a palette, and assign pens to drawing features. |

The component types come from `src/part-types.ts`. Other parts take the room freed by a disabled type. Exotic types start off and can be pinned individually. **Component rules** (`components/rule-panel.tsx`) set likelihood from 0 to 400%, size limits and a preferred orientation for a type. The size dials include open-ended limits and orientation can be restored to the layout’s choice. A rule for a disabled type says so. Masks can override these settings locally. [Board rules](board-rules.md)

The title block (`components/title-block.tsx`) records the editable board name, paper size, scale and pens with a palette menu. In **Linework & light → Title and revision**, automatic title placement finds space for the name and revision. Manual placement lets you drag the title or click a clear spot on the preview. Dropping the title finishes placement. **Move on preview** adjusts it again. The position dials measure from the board’s left and far edges, and the letter height is in board millimetres. Hidden omits the board name from the board and margin. These settings travel with shared links.

On narrow screens, **Preview** jumps to the drawing and **Settings** returns to the last visible setting used. **Reset to defaults** at the foot of the panel keeps the source image and any imported SVG and turns generative art off.

## Masks and pins

Both live in the settings (`imageMasks`, `imagePins`), in fractions of the picture's width and height, so they stay put on the picture whatever the view. `placement()` in `App.tsx` builds the same `PictureMap` (`image-map.ts`) the worker lays the board out with: affine maps between picture pixels, sheet mm and board mm, the board's edge, and the part of the picture that shows. `app/use-editing.ts` keeps which mask or pin is being edited, never both at once.

- **A mask's component rules** use the same panel at the foot of its settings; a new one starts from the drawing's rule for that type, so it changes nothing until moved.
- **Re-roll parts here** gives a mask a seed of its own (`ImageMask.seed`), typed in or shuffled with the same field as a seed pin's (`components/seed-field.tsx`); **Use the drawing’s seed** takes it away again.
- **A pin that changes the part under it** shows its own setting: a turn pin a 90°, 180° or 270° choice, a swap pin the part pin whose part takes the old one's place.
- **A mask being edited** (`components/mask-editor.tsx`) is drawn over the preview with handles: drag the body to move it, its handles to size it, the stem's knob to turn it (in 15° steps with Shift); a polygon's corners move one by one, the dot in a side pulls out a new corner, and a double-click on a corner removes it. Its tint shows on the image well and the Image view once the drawing is done, from the tinted picture the worker sends back (`RenderResult.tinted`).
- **The pins** (`components/pin-layer.tsx`) show as markers while one is selected: blocks as their circle, edge connectors on the board's edge pointing in. Dragging a marker moves it; a click on the drawing moves the selected pin there (edge pins snap to the nearest edge). A lens in the corner (`components/pin-lens.tsx`) shows the drawing round the selected pin, enlarged.
- After each drawing the worker returns `pins`: for each pin that is on, whether the layout honoured it. The panel and the markers mark the rest *no room*.

Masks and pins never reach the camera or the sheet: changing one lays the board out again, or only redraws it when it changes drawing settings alone.

## Preview views

The toolbar's lamp keys lay views over the preview (`components/stage.tsx`); `app/use-views.ts` holds which are on:

- **Image**: the picture at half strength where it lies: on the board in perspective (an affine map of its corners onto the board's, in sheet mm), or flat on the sheet without the board's edge.
- **Squint**: the drawing blurred by 1.5 mm, to show its tone from a step away.
- **Plan**: the board's blocks multiplied into the paper (`components/plan-layer.tsx`), from the plan the worker sends with each drawing (`PlanView`: the zone grid and where its corners land on the sheet, and each deck's at its height, clipped to its outline), with a legend card listing each block, what it holds and its share of the board.

- **Rehearse**: the plot played on the sheet, or a running one followed (`components/rehearsal.tsx`, below).
- **Snapshots**: the filmstrip of kept drawings, and the one chosen laid over the sheet to compare (`components/snapshots.tsx`, below).

The stats footer shows each pen's ink, lifts and time, what planning saved, the board (size, parts, pads, traces, vias), the likeness out of 100 and how long the drawing took. Choosing a pen's name there shows that pen alone (`solo`): the preview hides the other pens' layers, and a rehearsal plays only that pen.

## Rehearsal

`src/rehearsal.ts` lays a plot out in time, with no DOM. `timeline()` takes each sheet's pen layers, read back from the finished SVG with `layersOf(panelSvg(…))` as the plot dialog reads them, and times every stroke with the estimate `measure()` uses: travel from the last stroke's end (or the sheet's origin) at twice the plot speed, `LIFT_SECONDS` for the lift, the stroke at the plot speed, and the way home at the end. So the rehearsal's clock and the footer's times agree. Sheets of a set run one after another, each from its own corner, offset to where it hangs on the wall. `moment()` turns a time into a `Cursor` (which run, which stroke, how much of it is drawn, where the pen is and where it set off from), and `timeAt()` turns a cursor back into a time.

`components/rehearsal.tsx` draws it on three canvases over the paper, in the wall's sheet mm: travel, then ink, then the stroke in progress and the pen. The two lower canvases grow stroke by stroke as time moves forward; going back draws them again from the start. The canvases follow the paper's size at the device's pixel ratio, up to 8,192 px a side and 16 million pixels. The transport bar is portalled into a dock under the stage, so the frame loop re-renders the rehearsal alone, not the preview.

To follow a running plot, `follow()` finds the stroke the pen is on. GRBL answers a line as soon as it is planned, so the pen runs some way behind the lines it has taken; among the strokes of the last 64 lines, the reported position (turned back into sheet mm by `fromMachine()`, the inverse of `machine()`) picks the stroke the pen is drawing, or, with the pen up, the stroke it is travelling to. Pens already plotted in the job are drawn whole.

## Snapshots

Floating Input keeps the original storage keys so the browser can still find saved work on the same origin. To move a drawing to floatinginput.com from another domain, export a design ZIP on the original domain and import it on floatinginput.com. New files use the `floating-input-design` format identifier. Import also accepts the previous identifier.

A snapshot keeps a drawing whole: the settings it was drawn with (from `RenderResult.drawn`, with the pens and paper it shows in), its SVG, a thumbnail, what it measured (likeness, ink, lifts, time) and its own copy of the picture and board art, since the picture store keeps only the last eight pictures. Keeping the SVG means a snapshot still shows what was drawn after the drawing code changes.

- `app/snapshot-store.ts` keeps them in Cache Storage (`isometricpcb-snapshots-v1`, never pruned by count): an index with each snapshot's settings, stats and thumbnail (a 240 px WebP data URL), each SVG gzipped (`CompressionStream`), and pictures (`encodePicture()`, gzipped) and artworks by content id, shared by snapshots of the same picture and dropped with the last snapshot that needs them. Writes run one after another. The filmstrip holds 24. Without Cache Storage they last as long as the tab.
- `app/use-snapshots.ts` holds the list, the one selected and how it is compared, and keeps, removes, exports and imports them. A snapshot's drawing is shown as an image of its SVG (an object URL in an `<img>`, as the thumbnails are drawn), never parsed into the page, so nothing in an imported file can run.
- `components/snapshots.tsx` draws the filmstrip, docked under the stage below the rehearsal's transport bar, and `CompareLayer`, the kept drawing over the paper at the paper's scale (`--mm`), so sheet millimetres line up even when the paper size has changed: clipped left of the wipe's divider, or shown every other 0.8 s.
- `app/setting-changes.ts` lists the settings that differ, in the panel's words (`SETTING_LABELS`, one per key of `Settings`, so a new setting needs a label) and its formats (`FORMAT`); lists of masks, pins and rules that read the same but differ say *Edited*.
- **Restore** puts the snapshot's picture and artwork back in their stores, then commits its settings as one change, so Undo steps back to the drawing before.
- **Export** writes a design file (`app/design-file.ts`), a ZIP from `app/zip.ts`: `design.json` (format, version, when it was kept, the settings and stats), `picture.bin` (the picture as stored, so its pixels and id come back exactly), `artwork.svg` and `drawing.svg`. **Import** reads it with `unzip()` (stored and deflated entries, 64 MB at most unpacked), checks every part as choosing it would: the settings through `validate()`, the picture's size and its id from its pixels, the artwork with `readSvg()`; then keeps it in the filmstrip, when there is room, and restores it.

## Optional drawing colours

`customLayerPens` enables `layerPens`, a partial feature-to-pen mapping keyed by `LAYERS` in `settings.ts`. Missing entries keep their usual pen. Assignments redraw so pen groups and statistics stay accurate.

`customBackground` and `background` use `recolor()` without scheduling the worker. The SVG root gets a CSS background colour; no filled geometry is added.

The component mix uses the longer courtyard dimension, including pads. Small footprints are under 4 mm, medium are 4 to under 9 mm, and large are 9 mm or more. Equal positive weights give the usual mix. Raising one weight favours that class where it fits. Zero excludes it, including assemblies that require it. Plan reports the actual counts across the board and the metres of visible trace ink on the sheet. **Part density** controls overall packing.

**Routing amount** runs from 0 to 1,200%. Above 200%, fan-outs extend farther. In the circuit-art preview, longer image strokes can reserve copper before parts fill the surrounding area, and pin banks can carry up to eight lanes. Above 400%, long lines run first along the board's tree of who talks to whom: from chips to their processor, between parts that talk, and from connectors to the main processor ([board-rules.md](board-rules.md)). Circuit-art also reserves board-spanning pin banks and fits parallel rails into open strips of the picture. Plan shows the longest continuous top-side trace in board millimetres alongside the visible trace ink on paper. At the highest settings, routing corridors take space that could otherwise hold parts.

Above 400% local Routing, the ordinary generator can also place small resistor–capacitor banks in dark strokes where the surrounding parts leave too few terminals. Their pad-to-pad tracks stay visible when Ground pour is switched off. [Lettering examples](routing-and-pour-plan.md#results-with-resistorcapacitor-channels)
