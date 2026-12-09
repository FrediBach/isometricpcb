# Routing realism plan

The router's search is sound: an octilinear A* on a fine grid with turn costs, zone costs and a pull towards laid copper. What makes a board read as made up is mostly *what* is wired and *how* traces leave and reach pads, not the search itself. This plan lists the changes, cheapest and most visible first. Each changes the drawing, so each needs its goldens read and accepted, `test/unit/layout.test.ts` kept passing, `npm run calibrate -- --write` (traces change each zone's tone), salts of its own and [board-rules.md](board-rules.md) brought up to date.

Status: ✅ done, ⏳ in progress, ☐ not started.

## 1. Pad exits and entries ✅

Two-ended pads (chip passives, crystals, discs, radials) had no way out (`out`), so a fan-out picked one of eight directions at random and its stub often looped back round the part's body. The search also took a trace onto its goal from any neighbouring cell, so traces met pads on their long side or corner, and could turn square right at a pin's toe.

- A two-ended part's pads lead out along its axis, away from its middle. This is worked out in the router (`ways` in `route()`), not given to the footprint: a footprint's `out` also draws gull-wing leads.
- A pin of a row is reached heading in within 45°, through its outer end. A two-ended part's square pad is left and reached within 90° of its way out, through its end or side: forcing it to its end alone lost too many connections where parts stand end to end, and real boards leave passives from the side too. Round pads are met from any side. Each pad cell carries its `entry` direction and `bend`.
- No square turn within about 0.6 mm of a square pad; 45° at the toe is allowed, as on real boards. Forcing a straight run first broke spreading buses, whose middle line then cut across its neighbours' exits.
- A trace leaves a pad from the cell on the pad's centre line (`outerCell`), where its way out through the courtyard is opened. It used to take the first of the tied cells and step sideways onto the opened lane.

## 2. Fan-outs that look designed ✅

Each pin's dog-bone had its own random side and length (0.9–2.1 mm, and up to 4 mm more at high Routing). On real boards one side of a chip fans out the same way throughout.

- Per side of a part (salts 6131, 6133, 6137): one stub length (0.3–0.9 mm, longer on some sides at high Routing) and one jog (left, right or none).
- Where pins are closer than a via needs, vias stand in two or three staggered rows and the stubs run straight. At the finest pitches some pins still find no room and stay unwired.

## 3. Routing-block buses that connect nothing ✅

`buses()` skipped lines whose ends fell outside the block, so a run could come out as one or two lines between vias in empty board. A run now needs at least three lines with both ends in the block, and is taken back whole (`hold()`, through `Grid.log`) if fewer than three get through.

### Measured, steps 1–3

On the lines-wallpaper lab picture, before recalibrating, passive fan-outs laid went from 122 to 153 and decoupling fan-outs from 215 to 268; chip-pin fan-outs fell from 93 to 83 (staggered rows don't fit every fine pitch). Trace ink fell about 15% with the shorter stubs; calibration moved zone tones by at most 0.01. Likeness held (astronaut 51.2 → 51.2, wallpaper 62.8 → 63.0).

## 4. Supply rails as trees ✅

The copper most typical of a real board is a supply rail along a row of chips with short T-branches to each supply pin and its decoupling capacitor; rows of pull-ups share a rail the same way.

- Taps are chips' supply pins and their capacitors' supply ends, one for each net, the capacitor's first: on a coarse grid a chip's supply pin is often hemmed in by its neighbours and its own capacitor, and real rails feed the capacitor anyway.
- Rails grow shortest link first (each tap's four nearest taps on other parts within 14 mm), a link laid only between taps not yet joined, so they come out as trees. Growing one tree from a seed failed: a seed walled in stalled the whole cluster.
- Branches end on the rail's copper anywhere (T-junctions). A share of passives tie their second end into a rail within 6 mm and become taps for the next of a row.
- 0.35 mm traces: the 0.5 mm supply width keeps a cell clear each side and would crowd the logic blocks.

Getting rails to form showed why most searches from chip pins failed (see Smaller): on a coarse grid the blocked body reaches past a pin's toe. Each square pad now keeps its way out through its courtyard's rim for its own net, where the row's pins each have a column of cells; reserving a cell past the toe too stopped spreading buses' lines from turning at the toe and cost a third of the buses. Spreading buses now run first, before decoupling, while chips' sides are open.

Nets joined along the way are now always merged into one id at the end: a branch crossing its own rail kept two ids and broke the crossing check.

### Measured, step 4

Against the drawing before this step, on the lines-wallpaper lab picture: buses between facing chips lay 237 lines where they laid 46 at the start of the plan; spreading buses kept 40 against 22; rails join 245 of 598 taps. Likeness rose (astronaut 51.2 → 51.9, wallpaper 63.0 → 64.8, typographic art 66.3 → 65.6, logo 25.9 → 25.7). Trace ink rose by about a quarter on most test boards; calibration moved zone tones by at most 0.01.

## 5. Circuit motifs ✅

Wired first, before buses and decoupling claim their pins (salts 6163, 6167, 6173). Parts in a motif are left out of decoupling and the passives' links; a stage's input and switching node feed no supply rail.

- **Crystal**: the load capacitors are joined first. `beside()` stands them against the crystal's ends, where on a coarse grid they wall its pads in, so a straight stub joins pads facing each other across 1.5 mm or less when the search finds no way. Then two neighbouring pins of the chip beside the crystal run to its ends (or onto a capacitor's pad, the same node), ordered across so they never cross; the three nearest pairs of pins are tried, each way round. Each capacitor's other end goes down a via.
- **Power stage**: an inductor, the regulator chip, diode and bulk capacitors standing within 2 mm of each other, or a TO-220 or DPAK with its capacitors, joined at 0.8–1.5 mm, narrower where only that fits. `connect(…, full)` necks a wide trace down by a pad only as far as the pad is narrower. A DPAK's tab now has a way out, away from its legs.
- **Differential pairs**: a USB socket's middle pair, an Ethernet jack's three, to two neighbouring pins of the nearest chip ahead within 40 mm. The first line is searched keeping a cell clear either side for its partner (it falls back to an ordinary search), with the partner's pin and end kept free while it is found; the second is drawn to the cells `gap` off it on a pull field of its own, one more where it runs at 45°, since two diagonal lines a cell apart would cut each other's corners. The shorter meanders by what it lacks in swings of a cell or two. Laid whole or taken back.

Getting these through on 0.75–1 mm grids needed two fixes that help everything else too:

- The rim lanes of step 4 sampled every third of a cell up to half a cell past the courtyard; at 0.75 mm the only sample past the pad could land on the pad itself, so the lane was never made. Lanes now walk out cell by cell until open board.
- Pins are paired a cell apart at least (`rowFacing`), as spreading buses do: 0.5 mm pins share cells.

### Measured, step 5

On the default lab pictures there are few motifs to wire: the wallpaper lays 4 differential pairs (of 14 tried), the astronaut 1, and each has a crystal or a stage at most. On a test board with two processors, three switching and two linear regulators and five connectors pinned, 1 of 2 crystals, 2 of 3 switching nodes and 5 of 8 stage capacitors are wired. Most failures are geometric: a pair's partner cut off by copper laid just before it, a crystal's way to its chip blocked by the decoupling capacitors beside it. Likeness held on all four lab pictures (astronaut 51.9, wallpaper 64.8, typographic art 65.6, logo 25.7); calibration moved zone tones by at most 0.02.

## 6. Who talks to whom ☐

Above 100% Routing, distant pin pairs are chosen at random to match a target length, so long traces run between unrelated chips. Give the board a topology instead: the processor as hub, connectors to the processor or an interface chip beside them, logic in chains. Facing-side buses should prefer pairs that include a processor.

## 7. Buses that stay together ☐

Buses between facing sides route line by line with ordinary Bundling and drift apart after a few millimetres. Route them as spreading buses are (the bus's own pull field, middle line first), or search once for a ribbon as wide as the bus and offset the lines from it, falling back to line by line.

## 8. A two-layer board ☐

A blocked connection is now dropped or detours far. On a two-layer board it would go under the trace in its way: via, gap, via. Where a search fails or runs over 1.6 times the straight way, allow a hop through a pair of vias (as circuit-art recipes already do with `bridge`). A weak preference for one axis on the top layer adds the look of a board routed in two directions.

## Smaller

- ✅ A detour limit: decoupling and passive links to chip pins (2.5 times the straight way and 2 mm), rail links and spreading bus lines (twice) are dropped and the pad goes down a via instead. The loops round chips came mostly from spreading buses' lines.
- Most searches fail. Pins walled in by their own courtyard's blocked rim were one cause (fixed in step 4); on the wallpaper picture the buses between facing chips still try about 5,000 pad pairs for under 300 lines, and leftover pins try about 1,400 vias for under 100 fan-outs. Cheap checks before searching (is the pad's exit open, is the target's?) would save time and leave room for more effort where it counts.

- Budgeted searches weight the heuristic by 1.4, which gives paths that hug obstacles and correct late; nearer 1.0 gives cleaner shortest paths if the budget allows.
- Cell costs step at the plan's 2.5 mm cell edges; blurring them may stop traces stepping along zone boundaries (not yet seen by eye).
- More trace widths: 0.15 mm for fine-pitch escapes, 1 mm and more for power.
