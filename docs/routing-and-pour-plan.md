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

## Implementation order

1. **Pin selection and trial vias — implemented.** Long connections use reachable facing pins and can cross their own courtyard margins. Failed trial vias release both layers. The draw lab’s `--routing-report` records long attempts, completed links, rejected exit checks and the pad pairs later passes joined. [Router](../src/route.ts) · [Blocked-pin regression](../test/unit/route-long-links.test.ts) · [Via regression](../test/unit/route-vias.test.ts) · [Lab report](testing.md#labs)
2. **Route through underused strips with existing endpoints — implemented for signal pins.** After required motifs, rank nearby pairs of facing pin banks by image direction, tone and open width in nominal pour. Try up to 12 strips and up to three ordered signal lanes per strip. Each successful lane must stay on top, connect real pads and follow dark source tone for at least 70% of its length. The discount applies only to this strip during its search. Local Routing and Contours, reserved paper, artwork and explicit ground blocks all participate. Longer capacitor-to-capacitor trials on the logo exceeded the ordinary 14 mm rail reach and had no established common supply, so those strips still need different endpoints. [Router](../src/route.ts) · [Corridor regressions](../test/unit/route-corridors.test.ts)
3. **Supply endpoints only where they are missing — implemented for resistor–capacitor channels.** After ordinary placement, look for a dark stroke through pour with lighter ground on both sides and too few signal terminals. Try the preview’s resistor–capacitor recipes there, reserving the pads and the top-side runs together before routing. Check the projected height of each package, the width of the copper, the pen spacing and local settings. Waiting until ordinary parts have sites lets the placer judge the shortage against real components. The corridor report distinguishes missing facing pins from an unsuccessful search between two usable pins. [Connected assemblies](../src/circuits.ts) · [Placement](../src/place.ts) · [Regression tests](../test/unit/place-strips.test.ts)
4. **Finish the plane around successful routes — wider clearance implemented.** The pour keeps one and a half times the ordinary trace clearance around each completed corridor lane, including during tuning. If hatch still overwhelms a successful bundle, test a local finishing-density limit in the strip it actually uses. Keep genuine plane areas available for tone and omit optional stitching from the reserved signal corridor. Derive the corridor from the layout so showing the pour or recolouring pens never moves a part or a track. Check emitted hatch and outline lengths separately because image-detail modulation happens after cell-level budgeting. [Pour finishing](../src/scene.ts) · [Plane weights](../src/pour.ts) · [Clearance geometry](../src/render.ts)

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

## How to decide whether to ship

- **Real connections in the intended place.** At print scale, follow at least one new route between identifiable components through the logo diagonal and one through a lettering stroke with pour hidden. For the first prototype, aim to bring connected tracks into at least 25% of the previously trace-free hatch tiles in the selected strips. Freeze those tiles on the baseline drawing. Count the visible portion of completed top-side connections, excluding via-only runs and hidden hops. Record pad pairs and multi-part nets alongside ink length.
- **Picture and plot cost.** Compare the four fixtures at seeds 1–3, in the classic app and reference profiles. Initial acceptance targets are a median reduction of at least 25% in plane ink in the selected strips and full-sheet likeness within five points of each baseline. Track pour-hidden likeness, lifts, estimated plotting time and worker layout time. Investigate increases above 10% on the dense wallpaper before widening the search. Check an A3 print or plot with the 0.35 mm pen for lane separation, via rings and uninterrupted letter openings. The evidence above is from screen renders.
- **Board rules.** Check zero Routing and local masks, preserved space, artwork, pad exits, power and signal roles, foreign-net crossings, bottom-layer occupancy, and identical geometry for identical settings and seed. Recalibrate affected zone output with `npm run calibrate -- --write`, review matching close-ups, plans and squints, then inspect changed goldens before accepting them. Run `npm run build` and `npm test`. [Testing and draw lab](testing.md)

Reproduce the baseline sheets, fixed close-ups, squints and feature totals at revision `9134748` with the following commands. Each command also renders the same board with Ground pour hidden.

```sh
npm run draw -- --name routing-pour-review --set pour=true --images astronaut,logo,typographic-art,lines-wallpaper
npm run draw -- --circuits --name routing-pour-preview-review --set pour=true --images astronaut,logo,typographic-art,lines-wallpaper
```
