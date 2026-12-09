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

## 6. Who talks to whom ✅

Above 400% Routing, distant pin pairs were chosen at random to match a target length, so long traces ran between unrelated chips; at any Routing, spreading buses ended on whatever free pads lay ahead, often on chips with nothing to say to theirs. The board now has a topology (salts 6179, 6181): a tree with processors as hubs, connectors to the interface chip beside them or the processor, logic in chains.

- Hubs are chips of 40 pins and more. The lab boards have few: the wallpaper one BGA, the astronaut none, its 28-pin gulls being logic. So where no hub stands within 35 mm the largest chip there stands in as its region's controller; hubs join the nearest larger one.
- Every other part talks to the nearest chip a step nearer its hub and not far off the way there. Only chips (gulls, QFNs, BGAs, DIPs, ZIFs) are links of a chain: switches, displays and connectors are leaves.
- The long-line pass runs along the tree: each part to the one it talks to and to its hub, connectors and hubs to the main processor. Each link is one to three lines from the pins of either part facing the other; a search budget that grows with the link's length (as spreading buses have) got twice as many through as the old fixed one, and they may run at most twice the straight way.
- Spreading buses leave first by the side facing the parts their chip talks to and end on another chip only if the two talk (passives are always fair game); otherwise the line goes down a via, as before.
- Facing-side buses take parts that talk first, then pairs with a hub; pairs that don't talk are joined only within 25 mm.

### Measured, step 6

Against the router before this step, both on the recalibrated tones: long (15 mm and more) traces between chips and connectors, and how many of them join parts that talk in the tree, went on the wallpaper at 100% Routing from 45 (11 talking) to 30 (17), at 800% from 49 (14) to 40 (27); on the astronaut at 100% from 25 (7) to 8 (4), at 800% from 13 (0) to 18 (11). Spreading buses fell a little (wallpaper 30 → 27 at 100% and 27 → 20 at 800%, astronaut 12 → 13 and 9 → 7): fewer pads ahead are fair game, and a line with none goes down a via. Letting a bus end on any chip of the same hub won back 3 of the 7 and brought half the unrelated lines back, so it was left out. At 1,200% on the astronaut traces still reach well past 400%'s (the unit test asks for 1.2 times the longest). The classic through-hole lettering test board wires more drilled parts (203 → 222) but lays about 5% less trace ink, the random 170 mm lines gone, so its floor went from 5,000 to 4,800 mm. Likeness held before recalibrating (astronaut 51.9 → 52.0, wallpaper 64.8 → 65.0, typographic art 65.6 → 65.9, logo 25.7); calibration then moved zone tones by at most 0.012, which moved a few parts on some boards (the astronaut gained seven, and its likeness settled at 51.0).

## 7. Buses that stay together ✅

Buses between facing sides routed line by line with ordinary Bundling and drifted apart after a few millimetres. Measuring them showed a bigger problem first: on the wallpaper they wanted 1,651 lines and laid 58. Pins share cells on a coarse grid, so most lines started from a pin whose way out a neighbour's exit lane had taken, and found no way at all, even with no clearance and no rule on how to leave.

- Each part gives the free pins of the one side facing the other best, a cell apart (`rowFacing`, as motifs and spreading buses pair pins); a side taken round a corner made buses wrap it. A pin is free only if it gets out to ten cells of open board (`free`, hoisted from spreading buses); forty, as spreading buses ask, left out pairs of chips facing each other across a pocket smaller than that.
- Each pin's margin is opened for its line, and a line may run at most twice the straight way.
- Lines are laid as spreading buses' are: the middle one first, then outwards on either side in turn, on a pull field of the bus's own lines at 80%. The searches stay unbudgeted: a budgeted search weights its heuristic by 1.4 and runs straight past the pull field (with a budget, the field made no difference at all).
- A ribbon searched once and offset into lines was not needed: the buses between facing chips are short (5–25 mm), and the pull field keeps them a cell or two apart.

Since crystals and differential pairs also pick their pins with `rowFacing`, they gain the free check too.

### Measured, step 7

Before recalibrating: on the wallpaper, buses between facing sides now want 287 lines and lay 164 (58 before); on the astronaut they lay 26 (9). Neighbouring lines of a bus run within 2.2 mm of each other over 95% of their length, the median gap 1.3 mm (87% without the pull field, measured before the free check). Differential pairs: 5 laid of 11 tried on the wallpaper (4 of 14 before), astronaut 2 of 2. Layout time held (about 2.2 s for the wallpaper). Likeness held against step 6 on the same tones (astronaut 51.0 → 50.9, wallpaper 64.9, typographic art 65.9, logo 25.7); calibration moved zone tones by at most 0.007.

## 8. A two-layer board ✅

A blocked connection is now dropped or detours far. On a two-layer board it would go under the trace in its way: via, gap, via. Where a search fails or runs over 1.6 times the straight way, allow a hop through a pair of vias (as circuit-art recipes already do with `bridge`). A weak preference for one axis on the top layer adds the look of a board routed in two directions.

- The grid has a bottom layer (`Grid.under`), never drawn. Drilled pads, holes and every via go through it; a hop's run marks it. Undo covers it: `grid.log` notes its cells as `-1 - c`, and `grid.undo` takes both layers back.
- `Grid.search` takes a hop cost. Where the cell one or two ahead is barred, it may go straight on under the board from a via on its cell to the first cell 3 or more on (at most 8 mm, diagonals too) where a via fits. Both vias stand on bare board (no net's cell, so never on another via) outside every courtyard, more than two cells from where the trace leaves its pin. The run keeps clear of the bottom's copper, and a diagonal run of both corners it cuts.
- `connect` searches again with hops where the plain search fails or runs over 1.6 times the straight way (and 2 mm more). It takes the hop path if it is shorter by more than `HOP_COST` (3 mm); the search charges the same. `layRoute` lays the pieces between hops as traces, necked at the pins as before, with the vias at both ends of each hop. Pin-to-pin traces with a hop are not length-tuned.
- `via()` also keeps off the bottom's copper, so fan-out and stitching vias never land on a run under the board.
- The axis preference was tried and dropped. Steps across the top's way cost 10% more (diagonals 5%), and the split of trace length between x and y hardly moved: on the wallpaper y went from 462 to 455 mm, and even at 25% only the wallpaper shifted (to 359 mm). Between fixed ends an octilinear path has little choice: its straight part lies along whichever axis the ends are further apart on. The look of a board routed in two directions would take traces that change layer by choice, for long runs, not only where something blocks them. That would put many more vias on the board.

### Measured, step 8

Before recalibrating, on the lab's default settings: hops laid on the wallpaper 7, astronaut 15, typographic art 5; at Routing 8, 15 and 32. Nearly every hop rescues a link that found no way at all; only 0–5 per board replace a long way round. Most links that fail still fail: one end or both are walled in (on the wallpaper 293 of 308 failures; on the astronaut at Routing 8, 283 of 399), and no hop helps a pin that can't get out. Of those with room at both ends, hops save 40–50%. Layout time is 4–14% longer, about 0.1 s a board. On the same tones likeness rose a little (astronaut 50.9 → 51.0, wallpaper 64.9 → 65.1). Recalibrating moved zone tones by up to 0.025: dense chip zones and dark pour came out lighter, as runs under the board keep fan-out and stitching vias off their cells. With the new tones the astronaut is at 50.4 (two more parts), the wallpaper 64.7, typographic art 65.9 and logo 25.7.

## Smaller

- ✅ A detour limit: decoupling and passive links to chip pins (2.5 times the straight way and 2 mm), rail links and spreading bus lines (twice) are dropped and the pad goes down a via instead. The loops round chips came mostly from spreading buses' lines.
- Most searches fail. Pins walled in by their own courtyard's blocked rim were one cause (fixed in step 4), pins whose neighbours took the cells before their toe another: buses between facing sides and motifs now check that a pin gets out to open board (`free`) before searching from it (step 7). Leftover pins still try about 1,400 vias for under 100 fan-outs; the same check there would save time and leave room for more effort where it counts.

- Budgeted searches weight the heuristic by 1.4, which gives paths that hug obstacles and correct late; nearer 1.0 gives cleaner shortest paths if the budget allows.
- Cell costs step at the plan's 2.5 mm cell edges; blurring them may stop traces stepping along zone boundaries (not yet seen by eye).
- More trace widths: 0.15 mm for fine-pitch escapes, 1 mm and more for power.
- Loose ends: a few traces per board end on nothing, no pad, via or other trace, mostly 2–4 points long (18 on the astronaut before step 8, 14 after). Not from hops; where they come from is not yet traced.
- Hops only in `connect`: spreading buses' lines to vias, differential pairs and leftover fan-outs search without them.
