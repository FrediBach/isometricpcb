# Board rules

The board doesn't work, but it should look as if it could be made. The picture decides where blocks go and how full they are; these rules decide everything else. Most are checked on every test picture by `test/unit/layout.test.ts` and `test/unit/board.test.ts`.

## The board

- FR-4, 1.6 mm thick, with round corners (`cornerRadius`).
- With its edge in view, it takes the picture's proportions within 1:2 to 2.2:1, and is as large as the drawing area allows with room above for tall parts (`boardSize()`).
- Mounting holes (3.2 mm, a 6 mm ring) 4 mm in from each corner, with a keep-out; fiducials (a 1 mm copper dot in a 3 mm clearance) beside three of them. Boards smaller than 36 mm across get neither.
- Nothing but connectors comes within 0.8 mm of the edge; traces keep 0.6 mm clear.

## Zones

The board is planned in functional blocks on a grid of cells, each a multiple of 1.27 mm and about 2.5 mm on paper (`cellSize()`):

| Zone | Holds | Least area |
| --- | --- | --- |
| Bare board | Solder mask, the odd trace passing, lettering, fiducials | 6 mm² |
| Ground pour | Hatched copper stitched with vias, with small chips, microphones, photoresistors and other passives. These areas can carry a top-entry coaxial socket, a tantalum capacitor or a twin-window reflective sensor, and fuller patches can carry a drum inductor with a filter capacitor | 30 mm² |
| Routing | Buses of parallel traces between rows of vias, a few test points | 16 mm² |
| Passives | Rows of chip resistors and capacitors, LEDs, beads, test points | 14 mm² |
| Logic | Small chips in rows with their capacitors, headers | 40 mm² |
| Processor | A large QFP or BGA ringed by decoupling, with its crystal | 220 mm² |
| Power | Regulators, inductors, electrolytics, heat sinks | 100 mm² |

Patches smaller than their zone's least area are merged into the zone they border most (Likeness lets the picture keep smaller ones). Neighbouring cells prefer the same zone, more so at low Likeness and with a larger Block size, so the board comes out in blocks as real boards are, not as a halftone. The processor and power blocks need broad, even, dark areas of the picture, so a board has only a few.

## Placement

- Parts sit on the 1.27 mm grid and turn only by quarter turns. Their courtyards (body and pads plus clearance) never overlap.
- Order: holes and fiducials, connectors, processors, power stages, logic, passives, small parts in the gaps of the darker blocks, small chips and passives scattered through the pour (ground-plane areas still carry parts), lone test points on routing and pour.
- **Connectors** go on edges where the block behind is busy but not darkest (their shells are light), opening outwards: USB-C, USB-A, RJ45, SD slots by processor blocks; barrel jacks and screw terminals by power; USB-C, JST, pin headers and right-angle push buttons, their plungers out over the edge, elsewhere. Surface-mount boards can also have a flat-flex socket on a logic, processor or passive edge. Connectors stand out over the edge by up to 1 mm, as real ones do; pin headers run along the edge a little in from it.
- **Processors**: the biggest package the patch has room for, centred on its darkest part: BGA-27, LQFP-144, BGA-17, LQFP-100, LQFP-64, BGA-10, LQFP-48, QFN-7; on older boards a DIP-28 or DIP-40, often in a socket and now and then locked in a ZIF socket. Large ones in dark blocks carry a finned heat sink. Each gets a 0402 capacitor by each side (more round a bigger chip), a crystal with two load capacitors, and often a reset button.
- **Power stages** start at the darkest free spot: a switching regulator (inductor, SOIC-8 or SOT-223, Schottky diode), a linear regulator (DPAK, or a TO-220 standing on a heat sink on older or hotter boards), or a bank of electrolytics; each with bulk and 1206 capacitors beside it. Older boards sometimes hold a battery holder with an AA cell, or an 18650 cell in darker blocks, with its capacitors. Compact surface-mount power stages can use moulded tantalum capacitors for bulk storage. A surface-mount switching stage can use an exposed-winding drum inductor.
- **Logic** in rows on an 11.43 × 10.16 mm pitch: SOICs, TSSOPs, SSOPs, QFNs and SOT-23s, each with a decoupling capacitor at its end. Some sites hold a two-row header or slide switch. Logic sites can carry one shielded radio module per board towards the surface-mount end of Technology, or one rotary encoder towards the through-hole end. Through-hole logic blocks can also carry a seven-segment display, forked optical interrupters, panel potentiometers, miniature toggle switches, or a single buzzer per board: a piezo sounder or a bare piezo disc on a foam ring. Some of their DIPs sit in sockets. A block turns as a whole.
- **Passives** in arrays of the size a board of that scale would use (0402 from 5:1, 0603 from 2.2:1, else 0805), resistors and capacitors in rows, with the odd LED, ferrite bead, transistor and test point. Through-hole sites can also carry a photoresistor with its sensing face up. Some test points on routing and pour blocks stand on an insulated base with a metal loop for a probe clip.
- How full each block is follows its cell's fill (the picture's tone within the zone's range) and the Density setting.
- **Technology** favours top-port MEMS microphones and slide switches towards the surface-mount end. Through-hole boards use DIP chips, 3 and 5 mm LEDs, TO-92 transistors, axial resistors, ceramic discs, boxed film capacitors, radial electrolytics and TO-220s.
- **Pins** are placed after the holes and fiducials, before anything the picture asks for. A part pin takes the free spot nearest its pin within 6 mm, in any quarter turn; an edge pin puts its connector on the nearest edge, facing out, and slides along it a grid step at a time to find room; a mounting-hole pin needs the board's edge and stays 4 mm in from it. A pin that finds no room is left out and reported. Each pin draws from its own stream (salt `PIN_SALT`), and the courtyard rules hold for pinned parts as for any other.
- **Seed pins** give the part under the pin, or the nearest within 1.5 mm, a seed of its own: its heat sink's fins and its markings change, letters for letters and digits for digits.
- **Masks** change settings locally: Technology, Density, part weights, Routing and the layers at each site; Likeness in each cell. Blocks a mask or block pin asks for pull their cells towards that zone (pins twice as hard), and a patch mostly asked for is never merged away as too small.
- **Designators** are numbered per prefix in reading order: R, C, FB, D, U, Q, L, Y, J, SW, MK, BT, TP, RV, RN, DS, BZ, XU (an empty ZIF socket).

## Routing

- An octilinear search on a grid of 0.5 mm at 3:1 (finer at higher zooms, never under 0.3 mm). Traces turn by 45° (cheap) or 90° (dear), never more; they never cross another net, never squeeze diagonally past another net's corner, and keep clear of part bodies, the board's edge and holes.
- Signal traces are 0.2 mm and supply traces 0.5 mm, both scaled by Trace width. Each keeps enough cells clear round it that its neighbours stand at least 0.05 mm off; a search may always come up beside the net it is heading for. A trace too wide to pass between close pins necks down to a thin trace for its first and last few cells, as real boards do.
- **Pad exits and entries**: a pin of a row leaves along its way out, straight or at 45°, with no square turn at its toe, and is reached heading in within 45°, through its outer end. A two-ended part's square pad (a chip passive, a crystal) leads out along the part's axis and is left and reached within 90° of that, through its end or its side, never from between its pads. Round pads may be met from any side. Where the pins of a row each have a column of grid cells to themselves, a square pad's way out through the rim of its own courtyard is kept for its own net, so a coarse grid never walls a pin in.
- **Detours**: a decoupling capacitor's or passive's link to a chip pin, a supply-rail link and a spreading bus's line may run at most twice to two and a half times the straight way (and 2 mm more); one that would wander round a chip to a pin on its far side is left out, and the pad goes down a via instead.
- **Supply rails** (salts 6141, 6143): chips' supply pins and their decoupling capacitors' supply ends, one for each net, are joined into trees: each tap's four nearest taps on other parts within 14 mm, shortest links first, a link laid only between taps not yet joined, with 0.35 mm traces scaled by Trace width. A rail feeds a capacitor by a chip sooner than the chip's own pin, as on real boards. A branch may end on the rail's copper anywhere, so it meets it in a T-junction. A share of resistors and other passives tie their second end into a rail within 6 mm, as pull-ups do, and become taps the next part of a row can join. Routing sets the share of links tried.
- **Fan-outs** (salts 6131, 6133, 6137): each side of a part fans out alike, as on real boards: one stub length, and one jog to the left, the right or none, so its dog-bones match. Where the side's pins are too close for vias side by side, the vias stand in two or three staggered rows and the stubs run straight. Higher Routing makes some sides' stubs longer.
- Routing blocks are cheap to cross and bare board dear, so traces gather where the picture is busy. Bundling makes cells beside copper already laid cheaper still (up to 40%), so traces run side by side in channels rather than each its own way.
- **Corners**: Angled keeps the router's 45° turns and mitres any square corner, as layout tools do; Curved turns every corner on an arc (two cells' radius at square corners, five at 45° ones, never more than half of either side). Reserved circuit-art copper keeps its planned corners unless they are to curve.
- **Length tuning** (salts 6421, 6427, 6429, 6431): a share of buses between chips meander their shorter lines to the longest; a share of routing blocks spread their buses to three cells apart and meander each run's shorter lines (the staggered vias make them unequal) to the longest; and a share of long pin-to-pin signal traces meander 15–50% longer, as clock and data lines are matched to a reference. A meander folds the trace's longest straight stretch into legs about 0.8 mm apart, swinging to both sides or one as far as the free cells allow (off the axes, only where no diagonal step would squeeze past another net), and is left out where there is no room.
- **Teardrops** (a drawing option): where a trace leaves a pad or via, copper narrows from the largest circle in the pad touching the exit to the trace's width; drawn only where the trace is drawn as two edges.
- What is wired, in order: spreading buses out of chip sides, first, while the chips' sides are open; each decoupling capacitor's supply end to the nearest supply pin of a chip (else a via) and its other end to a via; buses between facing sides of nearby chips and connectors, pins in order across so they never cross; supply rails; resistors and other passives to a nearby chip pin and a supply rail or a via; leftover pins fanned out to dog-bone vias (supply and ground pins nearly always); buses down the routing blocks; stitching vias through the pour. Routing scales how much.
- Above 100% routing with through-hole technology, drilled pins get outward exits. A bounded pass joins nearby pins by role before fan-outs, with 0.35 mm supply branches. Higher routing extends the search across more of each group. The classic layout uses preserved paper as a routing obstacle when enabled.
- **Spreading buses** (salts 6901, 6907, 6909, 6911, 6913): the share of chips and connectors Spreading buses asks for (masks can set it locally) send 4–10 free signal pins, more at higher Routing, of one side out as a bundle that then spreads, as data and address lines do. The middle pin's line is the spine, to a free pad 10–25 mm ahead or else down a via 12–25 mm out; the other lines follow outwards from it on either side, drawn hard to run beside the line inside it (Bundling's pull at 80%, from the bus's own lines only), and each leaves the bundle a little before that line: to a free pad beside the bundle there, else to a via set off from it. Their pins may cross the margin of their own courtyard beyond the pad. Only pads whose way out joins the board the side gets out to are aimed for. A line that would wander round its chip (over twice the straight way) is not laid; a bus whose spine wanders (over 1.6 times the straight way) or that gets fewer than three lines through is taken up again, and length tuning leaves bus lines be.
- **Buses** run along the image's lines where they are clear (Contours), else along the block's longer side, snapped to the grid's eight directions; they come in runs of 14–44 mm between staggered rows of vias, 3–14 lines each, closer in darker blocks. A run that would get fewer than three lines through is left out, or taken up again, so that no stray line stands alone in empty board.
- Vias are 0.6 mm with a 0.3 mm drill and keep clear of each other.

## Ground pour

- Hatched copper at 33° on the sheet, from every other line to twice the usual, with 0.35 mm clearance round every pad, trace, via, hole and fiducial, and none under shadows.
- Where it lies and how close comes from each cell's pour value: the pour blocks start with it, the darker blocks get it round their parts where they're dark, and tuning moves it towards the picture ([likeness.md](likeness.md)). Lines come and go one at a time, so the pour has no hard edge.

## Board art

- An SVG laid into the copper or the silkscreen as graphics, as designers add logos and easter eggs to real boards. Nothing is wired to it.
- Its place and size follow the picture (`artX`, `artY`, `artSize` of the shorter side of the picture that shows), turned by `artTurn`; strokes keep the SVG's widths times `artLine`, never thinner than 0.12 mm.
- Dark paint lays copper or ink; light paint painted over it cuts it away again, so knockouts read as they do in the SVG. Fills are hatched closely as solid copper or ink (Solid fills), or only outlined.
- Its dark shapes, grown by 0.5 mm, are ground no part, mounting hole, trace, via or lettering may use; the pour keeps its 0.35 mm clearance round it. A corner it claims gets no mounting hole. Parts may still stand inside its open shapes.

## Silkscreen

- Two lines along the long sides of chip passives, crystals and inductors; a box round packages and connectors with a pin-one dot outside the corner by the first pad; a box with its plus corners cut and a plus by a can; a circle with the minus half hatched for radial electrolytics; a box with a cathode band for diodes. A plus marks the anode of a tantalum capacitor. A circle with a flat on the cathode side for through-hole LEDs, a circle round a piezo disc, and a box with a plus at the plus end for a battery holder.
- Lines are cut back from copper (pads, vias, traces and their clearance) and kept 0.4 mm in from the board's edge.
- Designators beside their parts (below, above, right, left, whichever is clear of every part and other designator), at a cap height that stays legible on paper.
- The board's name, and a revision and year, in its largest stretch of bare board clear of parts.
