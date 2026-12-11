# Routing through ground-plane areas

Give selected open stretches of board to connections a viewer can follow from one component to another. Start by choosing pins the router can actually escape. Then choose which connections would use the open ground, and let the pour finish the remaining tone. The existing octilinear search, topology, bus routing and layer hops can do most of this work. [Routing implementation and earlier experiments](routing-plan.md)

## What the drawings show

The ordinary app starts with Routing at 1,200% and Ground pour off. A pour **zone** still influences component placement, routing cost and stitching when the hatch is hidden. To examine visible pour, the review used the classic generator at revision `e0c2b56`, seed 1, current app defaults, the draw lab’s per-image presets and Ground pour explicitly enabled. Each pour-hidden view uses the exact same board. [Settings](../src/settings.ts) · [Lab presets and paired renders](../lab/draw.mjs)

| Drawing | Plane ink, hatch + outlines | Visible trace ink | Hatch-bearing tiles with no trace | Likeness / 100, pour visible → hidden |
| --- | ---: | ---: | ---: | ---: |
| Astronaut, the app’s sample | 19.25 m | 12.27 m | 32% | 43.9 → 29.0 |
| Transparent logo | 7.00 m | 1.16 m | 56% | 37.8 → 17.4 |
| Typographic Art | 30.88 m | 1.95 m | 84% | 55.9 → 9.9 |
| Lines Wallpaper | 23.24 m | 6.73 m | 31% | 68.9 → 38.7 |

Ink is visible stroke length on the sheet. Wide traces can draw two edges. The tile measure samples the `pour` and `traces` strokes at intervals of at most 0.25 mm on a 5 × 5 mm grid aligned to the drawing area. It excludes plane outlines, pads and vias. A hatch-bearing tile with no trace identifies a place to inspect. Some such tiles make good continuous ground planes. On the astronaut the share was 31–34% across seeds 1–3. [Feature tally](../lab/lab.ts) · [Copper rendering](../src/render.ts)

The lettering is the clearest failure. The hatch defines both legs of the A. Hiding it leaves rows of via rings and a few short connections, and much of the letter disappears. The renderer draws 24 parts, and the entire board has only 62 pads. On the logo, two parallel tracks reach a chip along a diagonal. The stretch beyond the chip is mostly hatch around vias. The astronaut also has areas of tightly connected components. Increasing routing everywhere would spend effort in areas that already read well.

## Why the baseline favoured pour

- **Zone selection favours pour for dark strokes.** At 1:1 the darkest calibrated routing zone is 0.788 on a scale where 0 is darkest and 1 is paper. A full pour zone reaches 0.085. Even an oriented dark stroke can therefore be a much closer tonal match for pour. Once the board is routed, up to three likeness passes adjust only the pour field in any weighted cell. [Zone selection](../src/zones.ts) · [Calibration](../src/materials.ts) · [Layout](../src/scene.ts) · [Tuning](../src/tune.ts)
- **Routing has little reason to enter those patches.** A grid step costs 1.30 in a pour zone and 0.75 in a routing zone before bundling and turn costs. The long image-directed buses need at least four contiguous routing cells and run between via banks late in the pass order. Ordinary pad connections can cross pour, but their endpoints are chosen without considering whether an open patch needs a connection. [Route selection and block buses](../src/route.ts)
- **High Routing already reaches a bottleneck at the pins.** Several local passes cap the amount at 400%. The long topology pass had at most 48 attempts at 1,200%. It picked the nearest spare facing pin and abandoned the link if that pair failed. Facing-side buses already checked for a usable exit and temporarily opened the pad’s own courtyard margin. [Long links, `free()`, `unwall()` and `rowFacing()`](../src/route.ts)

## What changed in controlled trials

Two temporary classic-router experiments used the same seed and placements. In the first, the long-link pass kept its budget of 48 attempted pad pairs. Counts are successful long connections, each between two component pads. A connection can contain several drawn trace segments.

| Endpoint choice | Astronaut | Lines Wallpaper |
| --- | ---: | ---: |
| Original nearest spare facing pin | 24 / 48 | 22 / 48 |
| Nearest eligible pin that reaches ten open grid cells | 39 / 48 | 34 / 48 |
| Same check, also opening both pads’ own margins during the search | 43 / 48 | 37 / 48 |

Other passes compete for those pins. The last variant finished with 400 traced nets touching multiple parts on the astronaut, up from 399, and 206 on the wallpaper in both runs. The gain is in the long connections that get through. Their position, displaced local links and print readability still need review.

The second trial changed only the pour-zone step cost, from 1.30 to 0.75. Total top-side trace centreline inside nominal pour zones rose from 3,660 to 3,669 board mm on the astronaut and from 782 to 793 mm on the logo. The lettering responded more, from 175 to 244 mm, yet still needed 29.57 m of plane ink. Changing the price alone gives little control over where a useful connection starts and ends.

The existing `/?circuits=1` preview demonstrates another part of the solution. It can place connected assemblies and limit finishing pour. With the same settings on the wallpaper, it raised visible trace ink from 6.73 to 10.63 m and reduced plane ink from 23.24 to 1.24 m. Full likeness fell from 68.9 to 28.3. Borrow its ability to reserve a connected group where endpoints are scarce, and keep the classic photo and broad tonal fields as controls. [Assembly placement](../src/circuits.ts) · [Preview finishing pass](../src/scene.ts) · [Previous preview review](circuit-art-review.md)

## First round

1. **Pin selection and trial vias — implemented.** Long connections use reachable facing pins and can cross their own courtyard margins. Failed trial vias release both layers. The draw lab’s `--routing-report` records long attempts, completed links, rejected exit checks and the pad pairs later passes joined. [Router](../src/route.ts) · [Blocked-pin regression](../test/unit/route-long-links.test.ts) · [Via regression](../test/unit/route-vias.test.ts) · [Lab report](testing.md#labs)
2. **Route through underused strips with existing endpoints — implemented for signal pins.** After required motifs, rank nearby pairs of facing pin banks by image direction, tone and open width in nominal pour. Try up to 12 strips and up to three ordered signal lanes per strip. Each successful lane must stay on top, connect real pads and follow dark source tone for at least 70% of its length. The discount applies only to this strip during its search. Local Routing and Contours, reserved paper, artwork and explicit ground blocks all participate. Longer capacitor-to-capacitor trials on the logo exceeded the ordinary 14 mm rail reach and had no established common supply, so those strips still need different endpoints (stage 7). [Router](../src/route.ts) · [Corridor regressions](../test/unit/route-corridors.test.ts)
3. **Supply endpoints only where they are missing — implemented for resistor–capacitor channels.** After ordinary placement, look for a dark stroke through pour with lighter ground on both sides and too few signal terminals. Try the preview’s resistor–capacitor recipes there, reserving the pads and the top-side runs together before routing. Check the projected height of each package, the width of the copper, the pen spacing and local settings. Waiting until ordinary parts have sites lets the placer judge the shortage against real components. The corridor report distinguishes missing facing pins from an unsuccessful search between two usable pins. [Connected assemblies](../src/circuits.ts) · [Placement](../src/place.ts) · [Regression tests](../test/unit/place-strips.test.ts)
4. **Finish the plane around successful routes — wider clearance implemented.** The pour keeps one and a half times the ordinary trace clearance around each completed corridor lane, including during tuning. If hatch still overwhelms a successful bundle, test a local finishing-density limit in the strip it actually uses. Keep genuine plane areas available for tone and omit optional stitching from the reserved signal corridor. Derive the corridor from the layout so showing the pour or recolouring pens never moves a part or a track. Check emitted hatch and outline lengths separately because image-detail modulation happens after cell-level budgeting. Stage 9 carries the rest of this stage. [Pour finishing](../src/scene.ts) · [Plane weights](../src/pour.ts) · [Clearance geometry](../src/render.ts)

### Results of the first step

At fixed seed-1 placement and calibration, the two routing changes together completed 43 of 48 long links on the astronaut and 37 of 48 on the wallpaper. Later passes joined fewer pad pairs, falling from 634 to 580 and from 344 to 283 respectively. Reducing the attempt budget from 48 to 36 recovered just eight later pairs on the astronaut and two on the wallpaper, while losing eleven and nine long links. The implementation retains the 48-attempt limit.

Recalibration changes which parts are placed. The following measurements use the final tables and the same seed-1 lab presets as the baseline above.

| Drawing | Completed long links, before → after | Visible trace ink | Plane ink | Hatch-bearing tiles with no trace |
| --- | ---: | ---: | ---: | ---: |
| Astronaut | 24 → 31 | 12.27 → 12.55 m | 19.25 → 20.44 m | 32% → 31% |
| Transparent logo | 7 → 9 | 1.16 → 1.18 m | 7.00 → 6.94 m | 56% → 54% |
| Typographic Art | 1 → 1 | 1.95 → 1.95 m | 30.88 → 30.89 m | 84% → 84% |
| Lines Wallpaper | 22 → 36 | 6.73 → 8.30 m | 23.24 → 21.88 m | 31% → 27% |

Across seeds 1–3 the wallpaper gained visible trace and used less plane ink every time. Its second pour-hidden close-up shows parallel diagonals reaching the IC where the old drawing had open board. The logo diagonal still reads mainly as hatch beyond the IC, and all three lettering boards produced the same trace ink as before. Those two fixtures remain the targets for corridor selection and placement. The visual review used matching screen close-ups, plans and squints. Ink spread at A3 still needs a physical plot.

On the four fixtures at three seeds in both app and reference settings, full-sheet likeness stayed within two points of baseline. The separate three-sheet disc golden shows a tradeoff. Recalibration shifted seven logic cells into pour and routing zones, changing the parts in the magnified view. Combined plane ink rose from 38.73 to 53.16 m across its sheets. With the original material table, the new router used 38.66 m on the same fixture. Keep this close-up in the corridor and finishing-pour review. [Multi-view fixture](../test/render/drawings.test.ts)

### Results with image-guided connections

On the seed-1 logo, U14 pin 3 now connects directly to U16 pin 5 across the diagonal. The track reaches four 5 × 5 mm tiles that contained only hatch before. Those tiles gained 16.7 mm of visible signal ink. Visible trace across the whole strip rose from 25.5 to 42.4 mm. Hatch alone fell from 131.8 to 94.8 mm. Its outline accounts for the smaller reduction in total plane ink.

| Logo seed | Previously hatch-only tiles reached by a new signal | Plane ink in the same strip, before → after |
| --- | ---: | ---: |
| 1 | 4 / 16 | 238.2 → 209.2 mm |
| 2 | 0 / 11 | 185.0 → 154.3 mm |
| 3 | 0 / 11 | 226.3 → 226.3 mm |

For this comparison the baseline is revision `6d4e41c`. The strip runs from (143.5, 147.5) to (181, 165.7) in sheet mm and extends 5 mm either side vertically. The same strip and baseline tiles were used for every comparison at a given seed. Only visible strokes belonging to the new pad-to-pad connections count towards tile coverage. Plane ink also responds to displaced routes and tuning, as seed 2 shows. The median plane reduction was 12.2%, below the 25% target.

On the lettering, the seed-1 R carries Q3.3–U1.2 where an older connection ran from Q3.3 to U1.1. Of its 157.1 mm of visible outline, 130.5 mm lies over the dark R. Seed 2 completes no lane in the lettering. Seed 3 has one connection with 87% of its visible outline on the R and T. The source-tone check rejected a second candidate which crossed nearly 11 board mm of white space. The A still needs endpoints in its legs.

| Seed-1 drawing | New corridor signals | Long links, before → after | Pad pairs joined by later passes | Traced nets joining multiple parts |
| --- | ---: | ---: | ---: | ---: |
| Astronaut | 3 | 31 → 31 | 611 → 609 | 380 → 381 |
| Transparent logo | 3 | 9 → 8 | 50 → 48 | 42 → 42 |
| Typographic Art | 1 | 1 → 0 | 11 → 11 | 8 → 8 |
| Lines Wallpaper | 6 | 36 → 37 | 286 → 271 | 210 → 203 |

Across all four pictures at seeds 1–3 in the app and reference profiles, full-sheet likeness moved by at most 0.75 points out of 100. Pour-hidden likeness moved by at most 0.17 points. Pen lifts changed by at most 1.5% and estimated plotting time by at most 0.6%. On the dense wallpaper, median layout time went from 2.62 to 2.21 s in the app profile and from 2.16 to 2.03 s in the reference profile across two alternating before-and-after runs at each seed. Matched close-ups, plans and squints were checked on screen. Pen spread and lane separation on a physical A3 plot remain to be checked.

To reproduce the close-ups, run these commands at the baseline and again with the changes. Each output directory contains the same crop with the pour visible and hidden.

```sh
npm run draw -- --images logo --set pour=true --routing-report --name diagonal --closeups '163,157,52'
npm run draw -- --images typographic-art --set pour=true --routing-report --name lettering --closeups '257,120,168'
```

### Results with resistor–capacitor channels

On the seed-1 A, three resistors at the foot of the left leg now have separate top-side tracks to three capacitors farther up the stroke. The tracks reach 52 of the leg’s 141 previously hatch-only tiles. Within that leg, visible trace rises from 11.6 to 474.6 mm and plane ink falls from 4,433 to 2,692 mm (39.3%). Seed 2 has two channels in the right leg. They reach 10 of its 92 previously hatch-only tiles and reduce its plane ink by 10.2%. Seed 3 fits banks in R and T. Its A still relies on hatch.

| Typographic Art seed | New tracks in A | Previously hatch-only tiles reached, whole A | Plane ink, whole A | Visible trace ink, whole A |
| --- | ---: | ---: | ---: | ---: |
| 1 | 3 | 52 / 327 | 11.01 → 9.28 m | 146 → 609 mm |
| 2 | 2 | 19 / 260 | 9.63 → 8.81 m | 519 → 737 mm |
| 3 | 0 | 0 / 234 | 8.62 → 8.62 m | 448 → 448 mm |

These comparisons use the same dark source pixels in the A and the same 5 mm baseline tiles at revision `cc99c10`. Only the visible copper of the newly reserved pad pairs counts towards tiles reached. Plane ink includes the outline and hatch. The median whole-letter reduction is 8.5%. No new package or required track enters the white openings of A or R in these three seeds. Keeping the new package centres two grid pitches clear of existing pads also gives nearby supply tracks space to keep their route.

Across the four fixtures at three seeds in the app and reference profiles, there were 29 new pad-to-pad connections. In the app profile the logo gained three single-channel stages per seed. The astronaut and wallpaper gained none. On the lettering, likeness with pour visible fell by 2.8–4.1 points out of 100, and likeness with pour hidden rose by 1.6–2.4 points. Estimated plotting time rose by at most 2.1% and pen lifts by at most 7.7%. The close-ups, plans and squints were checked on screen. Physical pen spread remains unmeasured.

Dense wallpaper layout took a median 2.24 s in the app profile against 2.49 s before, and 2.17 s in the reference profile against 2.18 s before. These are two alternating before-and-after runs at each seed after warm-up. The seed-1 lettering close-up already separates the three tracks at the current pour clearance, so this stage uses the existing finishing density.

To see the same seed-1 crop with and without pour, run this command at `cc99c10` and again with the changes, using a different run name. The current run’s connection list includes the three A pairs R4.2–C4.1, R5.2–C5.1 and R6.2–C6.1.

```sh
npm run draw -- --images typographic-art --set seed=1,pour=true --routing-report --name letter-channels --closeups '94,140,220;54,168,124'
```

## Second round

The first round has a working mechanism in each target place, but only at some seeds and short of the ship criteria. New runs at `c64ba8b` show where each mechanism stops. They cover the four fixtures at seeds 1–3, with the baseline’s lab presets and Ground pour enabled. The order of work below follows from those counts.

### Where the first round stands

| Ship criterion | At `c64ba8b` |
| --- | --- |
| A route to follow through the logo diagonal and a letter stroke, pour hidden | The logo at seed 1 only. The A at seeds 1–2; at seed 3 only R and T have new tracks |
| Connected tracks in at least 25% of previously hatch-only tiles in the selected strips | Logo 4/16, 0/11 and 0/11. Whole A 52/327, 19/260 and 0/234 |
| Median plane-ink reduction of at least 25% in the selected strips | Logo 12.2%, whole A 8.5% |
| Full-sheet likeness within five points of each baseline | Met. At seed 1 the lettering with pour visible is 3.0 points below its original baseline |
| Pen lifts, plotting time and layout time | Stages 2 and 3 added at most 7.7% to pen lifts and 2.1% to plotting time. Dense wallpaper layout was no slower |
| A3 plot with the 0.35 mm pen | Not done |

At seed 1, from `e0c2b56` to `c64ba8b`, measured as in the baseline table:

| Drawing | Plane ink | Visible trace ink | Likeness, pour visible | Likeness, pour hidden |
| --- | ---: | ---: | ---: | ---: |
| Astronaut | 19.25 → 20.40 m | 12.27 → 12.49 m | 43.9 → 45.6 | 29.0 → 30.3 |
| Transparent logo | 7.00 → 6.80 m | 1.16 → 1.25 m | 37.8 → 37.5 | 17.4 → 17.8 |
| Typographic Art | 30.88 → 27.88 m | 1.95 → 2.71 m | 55.9 → 52.9 | 9.9 → 11.5 |
| Lines Wallpaper | 23.24 → 21.77 m | 6.73 → 8.44 m | 68.9 → 66.7 | 38.7 → 38.6 |

### What the current boards show

**The corridor pass is short of usable ends, not of searches.** Across the four fixtures at three seeds it ranked 329 strips, trying at most 12 per board. In 90 tries one of the two parts had no reachable facing signal pins. Only 11 of 39 lane searches failed between usable pins.

| Seeds 1–3 | Strips ranked | Tries without facing pins | No row faces the other part | Facing row has no signal pin | Pins taken or walled in | Lanes completed / searched |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Astronaut | 131 | 30 | 22 | 8 | 0 | 9 / 11 |
| Transparent logo | 52 | 27 | 21 | 6 | 0 | 6 / 8 |
| Typographic Art | 9 | 7 | 7 | 0 | 0 | 2 / 3 |
| Lines Wallpaper | 137 | 26 | 14 | 10 | 2 | 11 / 17 |

Of the 64 parts with no facing row, 22 are dual-row gull-wing ICs lying along the strip. The other 42 have pins on one to three sides: SOT and TO-92 packages, coaxial sockets, reflective sensors, drum inductors and microphones, which rarely end a bus. Only two strips had their facing pins taken or walled in, so pin exits are no longer the limit. On the astronaut, logo and wallpaper, strips without facing pins used 6–11 of the 12 tries at every seed.

**The bank pass sees neither target.** It placed three single stages on the logo at every seed, none on the diagonal, and two or three banks on the lettering, none in the seed-3 A. A replay of its checks against each board’s ordinary parts finds the first check that stops each pour cell. The A is the box from (25, 55) to (152, 207) in sheet mm. Where seeds differ, the figures are for seeds 1 / 2 / 3.

| First check that fails | Logo diagonal, 11 cells | A, 102 cells |
| --- | ---: | ---: |
| Image direction strength below 0.2 | 8 | 10 |
| Source tone 0.68 or lighter at the cell | 0 | 32 |
| Dark ground 5 mm along, lighter ground on both flanks | 1 | 30 |
| A part within two pitches | 1 / 2 / 1 | 16 / 25 / 25 |
| Signal parts already before and after | 0 | 5 / 0 / 2 |
| Candidate left | 1 / 0 / 1 | 9 / 5 / 3 |

The picture reader treats transparency like the margins of a fitted picture and gives no direction within 1.5 mm of it. The logo is transparent around its strokes, so all eight weak cells on the diagonal have zero coherence. Four of those cell centres also fall on the background beside the stroke. In the A, 17 flank failures lose a sample 5 mm along the stroke on the board, and 13 find no light ground on one side within 3.8–7.6 mm. The few candidates left can still fail the fit, lie within 12 pitches of an earlier bank or miss one of the three places per board. The pass does not record which.

**Strip copper runs through the heaviest plane.** The tuned pour reaches the crosshatched weight of 1.5 or more in 93 of the 102 pour cells that strip copper crosses on the lettering, and in 24 of 37 on the logo. Bank tracks keep the ordinary pour clearance because only corridor lanes carry the `corridor` mark. On screen, the seed-3 bank in the R still reads as a three-lane ribbon through the crosshatch, though its own tracks cut the designators C10 and C11. No stitching via stands within 1.27 mm of strip copper. Within 2.54 mm there are 13–14 on the lettering at each seed and none elsewhere. With the pour hidden, the stitching lattice is what still outlines the letters: at every seed, three quarters or more of the lettering’s vias join nothing else.

### Order of work

5. **Measure strips in the lab — implemented.** The first round’s strip figures came from one-off scripts, and so did most of the counts above. Build them into the draw lab before tuning against them.
   - Name each target region once, in a file beside the lab images. Give it as a box in sheet millimetres, with an optional tone limit that selects a letter’s dark pixels. Start with the logo diagonal, from (143.5, 142.5) to (181, 170.7), and the A’s box above.
   - For each region, record hatch and outline ink separately, strip and other trace ink, and the 5 mm tiles that bear hatch but no trace. Given a baseline run, also count its hatch-only tiles that strip copper now reaches.
   - Mark the banks’ tracks as strip copper, like corridor lanes, and draw both under a `traces/strip` facet. The tally then separates them without moving a stroke. Until stage 9 decides otherwise, the mark must not change the pour clearance.
   - Report the bank pass the way the corridor pass is reported. For each cell, record the first check that stopped it. For each candidate, record whether the fit, the spacing between banks or the limit per board ended it. Record why each corridor strip had no facing pins, by the three causes in the table above.
   - Done when the strip figures in the next results section come straight from `npm run draw` output, with the command that made them. [Draw lab](../lab/draw.mjs) · [Feature tally](../lab/lab.ts) · [Lab report](testing.md#labs)
6. **Spend corridor tries on strips with usable ends — implemented.** Count a strip against its 12 tries only when each part has a pin row with a signal pin facing the other, by the existing 0.6 test. Move that geometric half of `rowFacing()` into a helper, and keep the spare-pin and exit checks where they are. Expect more lanes on the astronaut, logo and wallpaper. The lettering runs out of ranked strips before it runs out of tries. Lanes take pins that later passes would join, so compare later pad pairs and multi-part nets by designator, and the dense wallpaper’s layout time. Done when lanes rise on those three fixtures, and later pad pairs and multi-part nets each fall by at most 5%. A regression test must show that a pair without facing pins no longer uses a try. [Router](../src/route.ts) · [Corridor regressions](../test/unit/route-corridors.test.ts)
7. **Let both targets take banks — partly implemented; see its results.** The bank pass reads one point per plan cell and probes fixed distances around it.
   - Thin strokes on transparent pictures: sample sites along the stroke’s dark centre line, and take the direction from its run between the two edges. The alternative is to let transparency inside the picture count as paper when reading directions. That also changes zoning on transparent pictures, so measure it separately, against the `logo-preserve` golden.
   - Short, bent and wide strokes: measure each stroke’s run and width around the site instead of probing 5 mm along and 3.8–7.6 mm across. Size the bank’s length and number of channels to them. Before packing channels closer, plot the seed-1 lettering at A3 with the 0.35 mm pen. Confirm that the current spacing of 1.6 pen widths keeps three lanes apart on paper.
   - Strokes whose ends cannot carry lanes: at seeds 2–3 the logo diagonal ends at a TO-92 transistor, a coaxial socket, a reflective sensor or a drum inductor. Try the preview’s low-profile `drivers()` pair or a short `bus()` there before resistor–capacitor banks. Use the same `fit()`, which checks projected bodies, copper width, local settings and two pitches from existing pads.
   - Order and limit: rank strokes by how much dark length they leave unserved, so each target competes with the rest of the picture. Let the limit of three banks per board grow with the dark stroke area. Two or three banks cost the lettering 2.8–4.1 points of likeness with the pour visible and gained 1.6–2.4 with it hidden, so check each step against the five-point limit.
   - Designators: keep each bank’s designators clear of its own tracks.
   - Done when both targets carry strip copper at each of seeds 1–3, with no new package or track in the openings of A or R. [Connected assemblies](../src/circuits.ts) · [Recipes](../src/recipes.ts) · [Picture reading](../src/image-read.ts) · [Strip regressions](../test/unit/place-strips.test.ts)
8. **Turn dual-row chips to face along their strip — implemented; see its results.** Where a dual-row chip stands at the end of a clear dark stroke through nominal pour, above 400% local Routing, try the quarter turn that faces a signal row along the stroke before the reading turn. A part rule’s turn, a pinned part and the edge connectors keep their own turns. The marking then reads along the stroke rather than across the sheet, so check legibility in the close-ups. At seeds 2–3 the logo diagonal has no chip at its far end, so this stage serves other strips. Done when fewer gull-wing ICs appear among the parts without a facing row, lanes rise where chips turned and `layout.test.ts` still passes. [Placement](../src/place.ts) · [Board rules](board-rules.md)
9. **Finish the plane around strip copper — implemented; see its results.** This completes stage 4. Do it after stages 6–8, and only where close-ups show hatch swamping a bundle. In the strip each bundle uses, test one change at a time: a lighter weight than crosshatch within a lane pitch of strip copper, the corridor clearance for bank tracks, or stitching held a lane pitch off strip copper. Each change lightens the stroke. At seed 1 the lettering has two points of pour-visible likeness left, and with the pour hidden the stitching outlines the letters. Apply any limit in every tuning pass, so tuning cannot move the lost tone elsewhere in the cell. Derive it from the layout so that showing the pour or recolouring pens never moves a part or a track. Measure hatch and outline separately. Done when each bundle can be followed in the close-ups with the pour visible and every fixture stays within the five-point limit. [Pour finishing](../src/scene.ts) · [Plane weights](../src/pour.ts) · [Clearance geometry](../src/render.ts)

### Results of stages 5 and 6

The lab now reproduces the first round's one-off counts. Run at `91eb8e9` with stage 5's instrumentation, it gives the corridor table above row for row, and the bank-pass table cell for cell. Bank tracks and corridor lanes are filed as `traces/strip`, which moved no stroke: every golden stayed the same. The regions are named in [`lab/images/regions.json`](../lab/images/regions.json); the A keeps ink over source tone of 0.68 or darker. Each figure below is from the frozen baseline at `e0c2b56` (drawn with the new lab files copied in) and the current run.

| Region, seed | Baseline hatch-only tiles reached | Plane ink, hatch + outline | Strip trace ink | Other trace ink |
| --- | ---: | ---: | ---: | ---: |
| Logo diagonal, 1 | 4 / 30 | 424 → 391 mm (7.8%) | 25.0 mm | 35.0 → 32.7 mm |
| Logo diagonal, 2 | 0 / 24 | 412 → 367 mm (10.8%) | 12.8 mm | 44.5 → 49.9 mm |
| Logo diagonal, 3 | 3 / 20 | 426 → 411 mm (3.5%) | 15.1 mm | 35.9 → 28.3 mm |
| A, 1 | 52 / 333 | 10.97 → 9.23 m (15.8%) | 411.6 mm | 146 → 198 mm |
| A, 2 | 19 / 260 | 9.57 → 8.75 m (8.5%) | 200.4 mm | 520 → 536 mm |
| A, 3 | 0 / 236 | 8.55 → 8.55 m (0.0%) | 0 | 450 → 450 mm |

The logo's tiles are counted against `e0c2b56`, not `6d4e41c` as in the first round, so they differ from the 4/16, 0/11, 0/11 there. At seed 3 the bank pass placed a single stage inside the diagonal's box; its copper, now strip copper, reaches three of the baseline's tiles. The medians are 7.8% on the logo and 8.5% on the A, short of the 25% target. Stage 6 changes neither region, because neither board had a usable strip waiting behind the try limit.

Stage 6 spends a try only on a strip whose two parts each have a facing row with a signal pin in it. Totals over seeds 1–3, before → after:

| Drawing | Corridor lanes completed / searched | Pad pairs joined by later passes | Traced nets joining multiple parts |
| --- | ---: | ---: | ---: |
| Astronaut | 9 / 11 → 17 / 26 | 1,903 → 1,885 | 1,188 → 1,182 |
| Transparent logo | 6 / 8 → 6 / 8 | 167 → 167 | 135 → 135 |
| Typographic Art | 2 / 3 → 2 / 3 | 29 → 29 | 44 → 44 |
| Lines Wallpaper | 11 / 17 → 26 / 40 | 855 → 857 | 661 → 656 |

At no seed did later pad pairs or multi-part nets fall by more than 1.8%. Full-sheet likeness moved by at most 0.6 points out of 100, and pour-hidden likeness by at most 0.5. Wallpaper layout took 7.8 s summed over the three seeds both before and after, in one run each. Lanes rose on the astronaut and the wallpaper. On the logo they did not, which misses stage 6's done test there. Its 12 tries were never the limit: with every strip now tried, 38 of its 52 ranked strips across the seeds have no usable ends, 21 of 22 at seed 3. Like the lettering, the logo runs out of strips before it runs out of tries, so its lanes depend on stages 7 and 8. On screen, the wallpaper's new Q10–U37 and U24–U25 pairs read as parallel chip-to-chip tracks with the pour shown and hidden. The astronaut's new lanes are hard to pick out among its dense local routing.

```sh
# Baseline: a worktree at e0c2b56 with lab/lab.ts, lab/draw.mjs and lab/images/regions.json copied in; its runs copied into lab/out
for seed in 1 2 3; do
  npm run draw -- --images astronaut,logo,typographic-art,lines-wallpaper --set seed=$seed,pour=true --name stage5-base-s$seed
done
# Current
for seed in 1 2 3; do
  npm run draw -- --images astronaut,logo,typographic-art,lines-wallpaper --set seed=$seed,pour=true --routing-report --baseline stage5-base-s$seed --name stage6-s$seed
done
```

Each `<picture>.json` holds the `regions` figures and each `-routing.json` the corridor causes (`withoutPinsByCause`, `partsWithoutPins`), `tries`, the bank pass's `banks` and `multiPartNets`.

### Results of stage 7

The bank pass now measures the stroke instead of reading one point per cell and probing fixed distances. In each dark pour cell it takes the darkest point on dark ground, so a thin stroke that misses the cell's centre still counts. It finds the stroke's direction from its longest dark run of 16 tried, and its width from the run across. A stroke less than 1.6 times as long as it is wide has no direction. The site moves onto the centre line, then to the middle of the span left free between the parts already on the stroke. Candidates rank by that free span times the lightness of the flanks, and each bank is only as long and as wide as its stroke allows. A four-pitch single stage now fits gaps of 7.6 mm. Designators no longer stand where strip copper crosses them; one with no clear side is left out, as C15 is at seed 3. [Bank pass](../src/circuits.ts) · [Designators](../src/silk.ts)

| A, seed | Baseline hatch-only tiles reached, stage 6 → 7 | Plane ink, `e0c2b56` → stage 7 | Strip trace ink | Likeness with pour visible, `e0c2b56` → stage 7 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 52 → 54 / 333 | 10.97 → 9.32 m (15.0%) | 382 mm | 55.9 → 52.7 |
| 2 | 19 → 23 / 260 | 9.57 → 8.47 m (11.5%) | 187 mm | 59.8 → 55.0 |
| 3 | 0 → 15 / 236 | 8.55 → 7.73 m (9.6%) | 125 mm | 56.3 → 53.2 |

The A now carries strip copper at every seed, and the median plane-ink cut is 11.5%, up from 8.5%. At seed 3, three tracks run from R6, R5 and R9 to C16, C15 and a third capacitor, all in the crossbar's hatch. Measured against the plan view and the close-ups at each seed, no new package or track stands in the openings of A or R. Every check stays on dark ground (source tone below 0.68), which the openings are not. At seed 1 the lettering loses its one corridor lane to the banks.

Two parts of the stage were tried and rejected against the five-point limit. A limit that grew to five banks with the dark stroke area on the sheet, and banks 16 pitches long, took the lettering at seed 2 to 54.0 and 54.4 against its baseline of 59.8. Three banks of at most 12 pitches give 55.0, 4.8 points down, so the limit stays at three per board. Before allowing more banks or longer ones, decide how the lettering is judged (the decision below).

The logo diagonal is not solved. Its strip copper and reached tiles are 36.7 mm and 6 / 30 at seed 1, 12.8 mm and 0 / 24 at seed 2, and none at seed 3. At seed 3 the single stage that the old pass placed in the diagonal's box now goes elsewhere. At seeds 2 and 3 ordinary placement fills the diagonal along its whole length: a reflective sensor, a TO-92, two tantalums, two coaxial sockets and chips at seed 2, and drum inductors, chips and a disc at seed 3. No span is left for any bank, and a `drivers()` pair or a short `bus()` at the stroke's ends would not help. The diagonal needs its strip reserved before ordinary placement, as the `/?circuits=1` preview reserves assemblies, or a pass that joins the parts already standing on it. Neither is tried yet.

The astronaut gains three single stages at each seed, in the flag's stripes and on the helmet, and the wallpaper one or two. Across the four fixtures at seeds 1–3, full-sheet likeness is within 0.7 points of stage 6 and within five points of `e0c2b56` everywhere. Pour-hidden likeness rises on the lettering by 0.1–0.6 points over stage 6. Later pad pairs and multi-part nets did not fall. Lettering pen lifts are 0.1–2.2% above stage 6 (8.2–9.1% above `e0c2b56`). Wallpaper layout took 8.3 s over the three seeds against 7.8 s at stage 6, in one run each. Lane spacing is unchanged at 1.6 pen widths, and no A3 plot has been made.

```sh
for seed in 1 2 3; do
  npm run draw -- --images astronaut,logo,typographic-art,lines-wallpaper --set seed=$seed,pour=true --routing-report --baseline stage5-base-s$seed --closeups '88,131,127;163,157,52' --name stage7-s$seed
done
```

### Results of stage 8

Above 400% local Routing, a dual-row chip now takes the quarter turn that faces a signal row along a dark strip beginning within 3 mm of its body and running at least 10 mm, if it fits there. That covers two-sided gull-wing ICs, DIPs and ZIF sockets. The strip qualifies the way the corridor pass would rank it: dark pour that runs with the picture's direction. On transparent pictures, which give no direction, a stroke longer than it is wide qualifies instead. A narrower first version took strokes only, and turned almost nothing on the astronaut and the wallpaper, whose strips are broad dark ground. Diagonal strips ask for no turn, because either row faces them. A rule's turn, a pinned part and edge connectors keep their own turns. A turned chip's decoupling capacitor stays at its ends. [Placement](../src/place.ts) · [Regression](../test/unit/place-strips.test.ts)

Totals over seeds 1–3, stage 7 → stage 8:

| Drawing | Chips turned | Of them ending a lane | Corridor lanes completed | Gull-wing ICs with no facing row | Later pad pairs | Multi-part nets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Astronaut | 20 | 10 | 17 → 31 | 34 → 9 | 1,885 → 1,910 | 1,194 → 1,212 |
| Transparent logo | 12 | 3 | 6 → 7 | 11 → 4 | 167 → 158 | 137 → 139 |
| Typographic Art | 3 | 0 | 1 → 1 | 1 → 1 | 31 → 27 | 52 → 48 |
| Lines Wallpaper | 39 | 15 | 26 → 32 | 21 → 23 | 857 → 888 | 661 → 677 |

Across the four fixtures, gull-wing ICs with no facing row fell from 67 to 37, and lanes rose on the astronaut, logo and wallpaper. The wallpaper's count did not fall. Turning one chip moves its capacitor and everything placed after it, and at seed 1 most of its ten such gulls were not turned. Its lanes still rose at seeds 2 and 3 and fell at seed 1 (13 → 10). The logo's later pad pairs fell 5.4%, all of it at seed 2 (59 → 50). The lettering's later pairs are too few to judge (12, 9 and 10 at stage 7).

On the targets, the A at seed 2 now reaches 38 of the baseline's 260 hatch-only tiles (23 at stage 7), with 315 mm of strip copper (187). Seeds 1 and 3 keep their stage 7 figures. Against `e0c2b56`, its plane ink is down 15.5%, 10.0% and 9.6%, a median of 10.0%. The logo diagonal is no better. At seed 1 it has 45 mm of strip copper and reaches 7 of 30 tiles, but holds 464 mm of plane ink, against 424 mm at baseline. At seed 2 the rearrangement moved its stage 7 single stage away, and it has no strip copper. Seed 3 is unchanged, with none.

Full-sheet likeness moved by at most 0.9 points from stage 7: the logo at seed 2 (38.0 → 37.1), and the lettering at seed 1 (52.7 → 51.8, 4.1 below its baseline of 55.9). Every fixture stays within the five-point limit. Pen lifts are within 2.4% of stage 7. Wallpaper layout took 8.1 s over the three seeds (8.3 s at stage 7), in one run each. Close-ups of two turned chips, the astronaut's U74 at seed 1 and the wallpaper's U7 at seed 3, each show two lanes leaving the facing row along the strip. At the lab's zoom, chip tops show as top hatch, not markings, so marking legibility on turned chips is unchecked. The layout's block turn already lays about half of all chips each way.

```sh
for seed in 1 2 3; do
  npm run draw -- --images astronaut,logo,typographic-art,lines-wallpaper --set seed=$seed,pour=true --routing-report --baseline stage5-base-s$seed --closeups '88,131,127;163,157,52' --name stage8-s$seed
done
```

Each `-routing.json` names the turned chips under `stripTurns`.

### A decision before stage 9 — decided

**Decision:** keep the pour-visible five-point limit for the lettering, and give the letters a smaller plane-ink target than the 25% the logo diagonal keeps. After stage 9 the A's median cut is 11.6% with the lettering 4.95 points below its baseline, so the letters' target is a median cut of 10%. That is what the five-point limit leaves room for, not a figure set beforehand.

On the lettering, the picture targets pull against each other. A 25% cut in the A’s plane ink would lighten a letter that has two of its five points of pour-visible likeness left at seed 1. Where tracks replaced plane on the seed-1 left leg, they added 463 mm of ink while the plane gave up 1,741 mm. Denser banks from stage 7 may close that gap. If they do not, decide which target gives way. Either judge the lettering with the pour hidden, as the app shows it by default, or keep the pour-visible limit and give the letters a smaller plane-ink target.

### Results of stage 9

Close-ups at stage 8 found no bundle swamped by hatch. In the A, at every seed, the ordinary clearance already leaves a white channel round each track. On the logo diagonal, the astronaut and the wallpaper, the lanes pass single hatch or little pour. The one flaw was at seed 1 in the A: thin slivers of crosshatch caught between the lanes of the left leg's bank. Of the three changes, the first tried was the corridor clearance for bank tracks. The pour now keeps one and a half times the ordinary clearance round all strip copper, bank tracks as well as corridor lanes. The keep-out is drawn in every tuning pass and comes from the layout alone, so tuning cannot put the lost tone back in the same cell, and showing the pour moves nothing. The slivers are gone, and each bank reads as a clean bundle. [Clearance geometry](../src/render.ts)

| A, seed | Plane ink, stage 8 → 9 (`e0c2b56`) | Hatch | Outline | Cut against `e0c2b56` | Likeness with pour visible, stage 8 → 9 (`e0c2b56`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 9.27 → 8.87 m (10.97) | 7.86 → 7.60 m | 1.41 → 1.27 m | 19.1% | 51.8 → 51.0 (55.9) |
| 2 | 8.62 → 8.46 m (9.57) | 7.34 → 7.23 m | 1.27 → 1.23 m | 11.6% | 56.1 → 54.8 (59.8) |
| 3 | 7.73 → 7.67 m (8.55) | 6.55 → 6.49 m | 1.18 → 1.18 m | 10.3% | 53.2 → 52.8 (56.3) |

The lettering now stands 4.95, 4.96 and 3.50 points below its baselines, inside the limit with almost nothing left at seeds 1 and 2. Its pour-hidden likeness and the other three fixtures moved by at most 0.2 points; the logo diagonal changed by at most 9 mm of ink. Lettering pen lifts fell by up to 3%. The other two changes, a lighter weight beside strip copper and stitching held a lane pitch off it, would lighten the letters further. No close-up showed hatch swamping a bundle, so neither was made. With the pour hidden, the stitching lattice still outlines the letters; under the decision above, that view is not what the lettering is judged by. No golden carries a bank, so none changed.

```sh
for seed in 1 2 3; do
  npm run draw -- --images astronaut,logo,typographic-art,lines-wallpaper --set seed=$seed,pour=true --routing-report --baseline stage5-base-s$seed --closeups '88,131,127;163,157,52' --name stage9-s$seed
done
```

To reproduce the counts in “What the current boards show”, run these commands at `c64ba8b` and read each `-routing.json` and drawing JSON. There, the causes of strips without facing pins, the bank-pass replay and the plane and stitching counts came from one-off probes of the same boards. Since stage 5 the lab reports all but the stitching counts; see the results of stages 5 and 6.

```sh
for seed in 1 2 3; do
  npm run draw -- --images astronaut,logo,typographic-art,lines-wallpaper --set seed=$seed,pour=true --routing-report --name second-round-s$seed
done
```

## How to decide whether to ship

- **Real connections in the intended place.** At print scale, follow at least one new route between identifiable components through the logo diagonal and one through a lettering stroke with pour hidden. For the first prototype, aim to bring connected tracks into at least 25% of the previously trace-free hatch tiles in the selected strips. Freeze those tiles on the baseline drawing. Count the visible portion of completed top-side connections, excluding via-only runs and hidden hops. Record pad pairs and multi-part nets alongside ink length. From the second round, require such a route on both targets at each of seeds 1–3.
- **Picture and plot cost.** Compare the four fixtures at seeds 1–3, in the classic app and reference profiles. Initial acceptance targets are a median reduction of at least 25% in plane ink in the selected strips and full-sheet likeness within five points of each baseline. Since the decision before stage 9, the letters' target is a median reduction of 10%; the logo diagonal keeps 25%. Track pour-hidden likeness, lifts, estimated plotting time and worker layout time. Investigate increases above 10% on the dense wallpaper before widening the search. Check an A3 print or plot with the 0.35 mm pen for lane separation, via rings and uninterrupted letter openings. The evidence above is from screen renders.
- **Board rules.** Check zero Routing and local masks, preserved space, artwork, pad exits, power and signal roles, foreign-net crossings, bottom-layer occupancy, and identical geometry for identical settings and seed. Recalibrate affected zone output with `npm run calibrate -- --write`, review matching close-ups, plans and squints, then inspect changed goldens before accepting them. Run `npm run build` and `npm test`. [Testing and draw lab](testing.md)

Reproduce the baseline sheets, fixed close-ups, squints and feature totals at revision `9134748` with the following commands. Each command also renders the same board with Ground pour hidden.

```sh
npm run draw -- --name routing-pour-review --set pour=true --images astronaut,logo,typographic-art,lines-wallpaper
npm run draw -- --circuits --name routing-pour-preview-review --set pour=true --images astronaut,logo,typographic-art,lines-wallpaper
```
