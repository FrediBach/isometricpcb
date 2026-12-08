# Making the picture out of circuits

The release test is a board that still reads as **ART** when Ground pour is switched off. At arm’s length, the viewer should see three letters and the openings in the A and R. Up close, they should be able to put a finger on a component pin, follow a trace along a letter stroke and arrive at another component. Both readings need to work on the same sheet of paper.

## What the two examples ask for

| Example | What the current drawing does | What to draw instead |
| --- | --- | --- |
| **Typographic Art**, 4.55:1, 45 parts | Slanted green hatching defines almost every letter edge. Several of the longest traces run across the space above and below the word. | Carry the legs of the A with stepped, parallel routes. Put a small resistor network at the crossbar. Fit an IC and its companions into the broad shoulder of the R, with routes leaving towards its leg. Let a pin bank and its fan-out make the cap and stem of the T. Leave paper inside the letters and between them. |
| **Lines Wallpaper**, 1:1, 1,852 parts | The dark half has many similarly sized rectangular packages. Short marks compete with the two long diagonal directions. The sheet already calls for 44,518 pen lifts and an estimated 4 h 59 min. | Give one diagonal a continuous ordered bus with two visible pin banks. Give the other a different rhythm, such as spaced driver-and-resistor groups feeding a narrower bundle. Let the white stripe stay quiet. At the crossing, carry one bundle through and take the other to paired banks of vias. The two directions should read even in one pen colour. |

These are examples of arrangements the generator should discover from widths, junctions and clear spaces. The letter names and diagonal orientations are for the review fixtures. The production algorithm should work on an unfamiliar picture or a rotated board.

## Why the current generator favours hatch

At the calibrated zoom nearest the lettering example, 4.5:1, the darkest measured routing zone reaches 0.733 on the normalised tone scale, passives reach 0.695 and ground pour reaches 0.120. Lower is darker. A dark letter stroke can fit the measured pour range even when its shape is ideal for routing. Placement and routing then run once. Up to three image-matching passes adjust only the pour, including in cells originally assigned to other zones. On paper that correction comes out as the same 33° hatch across the sheet. [Material measurements](../src/materials.ts) · [Zone selection](../src/zones.ts) · [Layout and tuning](../src/scene.ts) · [Ground rendering](../src/render.ts)

The existing library already contains processors, crystals, power stages and several connectors. Placement builds some of these as groups, then hands the router a flat list of parts and pads. Much of the remaining logic goes on a fixed 11.43 × 10.16 mm pitch. The router can join facing pins, but its long image-directed buses run between rows of vias generated for the bus. The placement stage never gets to choose the destination of that long line. [Placement](../src/place.ts) · [Routing](../src/route.ts)

### A comparison on the current generator

Both views below use the same finished 17-part logo board. Only the rendering of the ground pour changes. Hide it and most of the house outline, its windows and the short parallel lines below it disappear.

| Ground pour visible | Ground pour hidden |
| --- | --- |
| ![Logo board with its broad outline drawn in copper hatch](images/circuit-plan-logo-pour.png) | ![The same board with a small cluster of components and scattered vias visible](images/circuit-plan-logo-no-pour.png) |

| Existing fixture | Parts | Ground pour ink | Trace ink | Likeness with pour | Same board with pour hidden |
| --- | ---: | ---: | ---: | ---: | ---: |
| Transparent logo | 17 | 2.00 m | 0.03 m | 25 / 100 | 8 / 100 |
| Astronaut photograph | 156 | 10.93 m | 1.89 m | 52 / 100 | 32 / 100 |

The ink figures are feature lengths from the checked-in drawings. The likeness figures are from rendering each finished board twice with seed 1, the default Classic pens and the fixture’s settings. The Copper pen in the app also draws pads, vias and pour, so its total cannot tell us how much routing the viewer sees. [Logo golden](../test/golden/logo-preserve.json) · [Astronaut golden](../test/golden/astronaut.json) · [Fixture settings](../test/render/drawings.test.ts)

## Implementation order

### 1. Prove one connected drawing with existing parts

- Add two offline fixtures in the style of the screenshots. Give one block letters with holes, different stroke widths and gaps. Give the other overlapping diagonals with a pale separating stripe. Match the shown scales, A3 sheet, 0° bearing and 70° tilt. The original input files and complete settings for the screenshots are unavailable in the repository.
- In the draw lab, lay out each picture once. Export the full drawing, the same board with pour hidden, and a view of bodies, pads and traces with surface shading suppressed. Keep the squint, plan and fixed close-ups. This catches a change that simply moves the hatching onto chip tops or shadows.
- For the first prototype, take one long, sufficiently wide image stroke. Place two existing headers with facing pins near its ends, reserve the strip between them, and route up to four distinct pin-to-pin lanes through a bend. Place a neighbouring logic package with its local capacitor. Build this in the worker behind a lab option while the rest of the board uses the current layout.
- Review at actual pen width. A viewer should be able to follow the four lanes from pin to pin in the wide test strip and identify the neighbouring package. On a narrower strip the prototype should choose fewer lanes and keep the letter opening clear.

### 2. Let the image decide where assemblies and wires fit

- Map connected areas large enough for parts, paths through narrow strokes with a measured width along each path, and openings to keep clear. Start with the existing tone, edge, signed ridge and direction fields. Join locally consistent samples, prune branches shorter than a printable feature, and keep broad junctions as candidate sites. Reuse the sheet-to-board direction conversion already in `flowOf()`. [Image features](../src/image-read.ts) · [Board-space directions](../src/scene.ts)
- In a wide area, try an anchor package with room for its support parts and pin exits. The wallpaper’s dark triangular fields can hold repeated channels fed from a common route, with enough separation to see each channel. Along a narrow stroke, spend the width on a bus or a short row of related parts. In a photographic gradient, gradually change the spacing and size of groups. Where the image gives little directional evidence, retain the existing broad zones. A photo should still have quiet areas and a few focal groups.
- Place the anchor and required companions as a unit. Try a small deterministic set of snapped positions, quarter turns and compact or elongated arrangements. Reject collisions, closed exits and intrusion into a protected opening. Among the legal choices, prefer coverage of an underdrawn image region, short local connections, alignment with the adjacent route, and a different silhouette from the last group nearby. Use seeded tie-breaks. On diagonals, step the **positions** and use 45° tracks between them.
- Check a tall part’s projected outline against narrow gaps as well as its courtyard on the board. Leave a contested gap open if a smaller assembly also fails. This keeps the shape of the letter and the body of the component whole before the final preserved-space clip.

### 3. Give each assembly its own connections

Introduce a small circuit description alongside placement. Each recipe names its anchor, required and optional companions, the pads that belong to each net, and the ports another group can connect to. A placed assembly binds those names to actual part and pad indices. Retain the current footprint geometry and legal pad exits. Assign electrical roles per instance so a capacitor can serve as a clock load, a coupling capacitor or a supply decoupler.

| First recipes | What makes the group recognisable on paper |
| --- | --- |
| Clock and controller | A many-sided IC with a metal crystal close to two clock pins, two load capacitors and short clock traces. Reserve another pin bank for an outgoing bus. |
| Power input and regulator | An edge terminal or jack, regulator, inductor and bulk capacitor. A round can beside a square body establishes the group at a glance. A wider supply route leaves from the output. |
| Repeated input or output channels | A header feeds a row of resistor or driver stages in pin order. Repetition has a visible reason and each channel has an endpoint. This fits a wide letter stroke or the flank of a diagonal. |

Start with the header and clock recipes, then add power and repeated channels. Store the critical connections explicitly. If a required part or route cannot fit, try the compact variant or a smaller recipe before committing the group. Keep the number of local trials bounded and fill the remaining gaps after reserving the major connections. For a drawing reference, Raspberry Pi publishes the schematic and board layout for its minimal RP2040 design. Use the clock and decoupling neighbourhoods as references for relative placement. [Raspberry Pi hardware design guide](https://datasheets.raspberrypi.org/rp2040/hardware-design-with-rp2040.pdf)

### 4. Make long routes legible as circuits

- Extend the existing octilinear router to accept the intended net, source and destination pads, and an optional corridor. Route critical local connections first, then inter-group buses and supply branches. Spend the remaining space on optional fan-outs and ground stitching. Keep the current board-edge, hole, body and foreign-net clearances. [Router](../src/route.ts) · [Board rules](board-rules.md)
- Pick a shared path for a bus, preserve pin order through bends, and test lane spacing in projection. In tight passages, narrow the optional bundle or use a different port. Reserve short straight sections at each end so the viewer can see traces meet the pins. Give a shared supply rail explicit branch points on the same net.
- At a crossing, keep the continuing bundle visible. Where the other bundle must change layer, give each incoming and outgoing pair of vias the same net identity and record the implied connection on the hidden layer. Keep visible top-side tracks clear of each other. Record completed pad connections, implied layer changes and unresolved routes separately.
- If routing fails, retry a nearby port or the next legal assembly arrangement within a fixed work budget. Release any trial copper and reservations on failure. Drop optional details first. A small connected circuit is a better use of this space than a dense group of unrelated stubs.

### 5. Add components that change the drawing at print size

Prioritise packages by recognisable outline and the connections they introduce. Draw a sample of each at 1:1 and 4.55:1 with a 0.35 mm pen. Only then add finer marks at higher levels of detail.

| Order | Part | Mark the pen must resolve | Where it belongs |
| --- | --- | --- | --- |
| 1 | Existing coin-cell holder | Broad disc and retaining clip | Backup supply beside a controller or clock, where the broad outline fits |
| 1 | Slotted trimmer potentiometer | Round adjuster and one clear slot on a three-pin base | Adjustment stage with a resistor pair and test point |
| 1 | SIP resistor network | Upright narrow body and a comb of through pins | Repeated channels beside a header or switch bank |
| 2 | Toroidal inductor | Open centre and a few separated winding marks | Power filter with capacitors on either side |
| 2 | DIP switch bank | One row of individual paddles with room for the pen between them | Configuration inputs with a matching resistor network |

The coin holder already has a footprint and model but lacks a placement path. For each new family, deliver its courtyard, pads and exits, model, simple silkscreen mark, level-of-detail fallback and at least one recipe that actually places and routes it. Test all four rotations. Judge variety on a sheet by which silhouettes a viewer can distinguish. Different pin counts on the same moulded body rarely earn another focal point. [Existing models](../src/models.ts) · [Part extension recipe](extending.md) · [Level-of-detail rules](lod.md)

### 6. Let ground pour finish the tone

Calibrate what the assemblies and their routed lines contribute with the pour disabled. Add a 1:1 sample to the current calibration range, which begins at 1.5:1. Use the canonical pens for layout. In areas that still come out light, try one bounded structural correction, such as extending a connected channel bank or fitting a small secondary group, and reroute only the affected neighbourhood.

Then allow sparse ground hatching in selected contiguous plane or power areas with copper clearance. Give these areas a maximum hatch density and a budget for their total ink. Keep designated route corridors, letter openings and broad quiet areas clear of that correction. Accept some tonal error where further ink would obscure a circuit. Keep top and side shading for the height, material and identity of individual parts.

Use the existing controls first. **Likeness** can ask the planner to follow smaller image features, **Routing** can vary optional connections and bus width in lanes, and **Ground pour** can show or hide the finishing layer on the same board. Keep palette changes independent of the layout. Update the help text and Plan view when the new default is ready. [Calibration lab](../lab/calibrate.ts) · [Tuning](../src/tune.ts) · [Scene cache](../src/scene.ts)

## How to decide whether to ship it

| Check | Proposed acceptance test |
| --- | --- |
| Picture at a distance | Render the same board with pour hidden and crop the title from the review sheet. In the squint view, read all three letters and identify which wallpaper band continues through the crossing. Check the openings in A and R and the gaps between letters. Repeat with three fixed seeds. |
| Circuit up close | At 1:1 and 4.55:1 with the intended pen width, follow one bus from pin bank to pin bank and one local connection from an anchor to a companion. Recognise at least two different groups on the dense fixture. Inspect a printed or plotted A3 crop before choosing the final spacing. |
| Tone and ink | As initial targets, bring the logo’s pour-hidden likeness up to its previous full score of 25, and the astronaut’s from 32 to at least 40. On both, aim to halve ground-pour ink. Keep the full-drawing score at or above 20 on the logo and 47 on the astronaut, a five-point tolerance on each rounded baseline. Check the actual pictures at each review. |
| Connectivity and geometry | Verify every required connection on an accepted recipe reaches the intended terminal. Test a four-lane bend, a branching supply net and a protected letter opening. Check foreign-net crossings and overlaps, pin exits, non-overlapping courtyards, quarter turns, grid placement and deterministic SVGs. |
| Cost to generate and plot | Compare absolute pen lifts, metres of ink, estimated plot time and worker layout time on the same image, seed and settings. Aim to hold or reduce lifts and plotting time on the dense fixture. Record how many complete, connected groups those strokes bought. Benchmark the largest board before expanding the search. |

For each drawing change, keep named before-and-after draw-lab runs, inspect the full sheet, plan, squint and matching close-ups, and note anything still awaiting a physical plot. Recalibrate changed zone output with `npm run calibrate -- --write`. Run `npm run build` and `npm test`, inspect the changed golden drawings, then accept intentional differences. Run React Doctor when the controls or Plan view change. [Drawing and golden review](testing.md)
