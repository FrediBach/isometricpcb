I suggest three features: a plot rehearsal, a contact sheet of variations, and snapshots you can compare. I read "frontend only" as: runs in the browser, needs no backend or network, and leaves the drawing engine alone. All three build on what the worker already sends back.

The tools for making a drawing are already deep: masks, pins, board art, Randomize with locks, undo, three preview views and a likeness score. The gaps are around them:
- you can't see how a plot will run before you start it;
- you can look at only one drawing at a time;
- nothing keeps a drawing you liked.

### 1. Plot rehearsal: play the plot before it starts, then follow it live

On the test pictures a plot runs 10 to 145 minutes with up to about 21,000 pen lifts. The app shows only totals, and during a USB plot the dialog shows a percentage bar ([plot-dialog.tsx:418](src/components/plot-dialog.tsx#L418)).

- A **Rehearse** key in the toolbar draws the strokes over the sheet in plot order, pen by pen. A scrubber is marked in estimated minutes and pen changes, and pen-up travel shows as faint lines.
- Clicking a pen in the stats footer shows only that pen.
- During a USB plot, the same layer shows which strokes are done and where the pen is now. GRBL already reports the work position every 250 ms ([grbl.ts:29](src/app/grbl.ts#L29)), and inverting `machine()` puts it on the sheet.
- Optionally, save the rehearsal as a time-lapse video with `MediaRecorder`, with no new dependency.

It builds on `layersOf()` ([gcode.ts:32](src/gcode.ts#L32)), which reads each pen's strokes back from the SVG in plot order, and on `measure()` ([plot.ts:168](src/plot.ts#L168)), so the scrubber's times agree with the footer's. The progress card's icons are already "plotted the way the plotter would", so the idea fits the UI.

### 2. Contact sheet: variations side by side

Today you explore one drawing at a time: change the seed or a dial, wait, and compare from memory. Randomize gives you one roll at a time.

- The sheet draws 6 to 9 tiles from the current settings, varied by **seed**, by **Randomize** (keeping its locks), or by a **sweep** of one dial (for example Routing amount at 100, 200, 400 and 800%).
- Each tile shows its likeness and plot time, which `RenderResult` already carries.
- Clicking a tile adopts its settings as one undoable change. Because drawings are deterministic, the tile can stay on the stage while the main worker redraws the same board.

It needs a small pool of extra workers running the unchanged worker ([renderer.ts:63](src/app/renderer.ts#L63)). `drawingDials` ([randomize.ts:5](src/app/randomize.ts#L5)) already gives each dial's range and step.

Here is my estimate of the cost. Layout takes 1 to 4 s on the test pictures ([circuit-art-review.md](docs/circuit-art-review.md)), and the astronaut's render pass took 0.6 s when I ran the draw lab. So 8 tiles on 4 workers should take about 10 s. The main risk is that the pool competes with the main drawing for the CPU, so it should pause while the main drawing runs.

### 3. Snapshots and compare: keep drawings and see what changed

Nothing keeps a drawing you liked:
- Undo holds 100 settings in memory and is lost on reload.
- The picture store keeps only the last 8 pictures ([netcache.ts:80](src/netcache.ts#L80)).
- Links leave out the picture and the artwork ([model.ts:126](src/app/model.ts#L126)), so a design can't move to another browser whole.

You compare before and after with `npm run draw -- --name`, but users have no way to.

- A **Keep** key pins the drawing on show to a filmstrip, with its thumbnail, settings, SVG, likeness and plot time.
- Selecting a snapshot compares it with the current drawing, by a **wipe** divider across the sheet or by **blinking** between the two. The changed settings and the change in likeness, ink, lifts and time are listed beside it.
- **Restore** brings back its settings as one undoable change.
- **Export** packs settings, picture and artwork into one file with the existing `zip()` ([zip.ts:35](src/app/zip.ts#L35)). **Import** reads it back through `validate()`.

Snapshots should keep their SVG, so they still show what was drawn after the engine changes, and their own copy of the picture, since the picture store prunes. Gzipped, the astronaut's 2.7 MB SVG is 0.84 MB, so a dozen snapshots are cheap.

**Where I'd start:** plot rehearsal. It is the most self-contained: a canvas layer, a timeline and a toolbar key, with nothing needed from the worker. It also pays off on every plot. The contact sheet changes the core loop the most but brings the worker-pool questions. Snapshots touch the most code.

Should I write one of these up as a plan in the docs folder, like routing-plan.md, or start building plot rehearsal?