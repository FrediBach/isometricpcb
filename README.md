# Floating Input

[Floating Input](https://floatinginput.com/) turns any picture into an isometric circuit board drawing for pen plotters.

Choose an image, and the app lays out a board after it: zoned into functional blocks, populated with real packages, routed, poured and lettered, so that from a step away the board looks like the picture. Download an SVG with one Inkscape layer per pen, ready for an AxiDraw, Inkscape or vpype, or plot it directly on a GRBL pen plotter over Web Serial.

The board doesn't work, but it is laid out by the rules real boards follow (see [docs/board-rules.md](docs/board-rules.md)): parts on the 1.27 mm grid turned by quarter turns, courtyards that never overlap, decoupling capacitors beside their chips, a crystal by its processor, connectors on the edges facing out, mounting holes and fiducials in the corners, traces at 45° keeping clear of each other and of every other net, vias where they change layer, hatched ground pour round it all, and a silkscreen that names every part.

It is a static Vite + React 19 + TypeScript app with no backend. All drawing happens in a Web Worker, and nothing is fetched: the picture stays in the browser.

The connected-circuit preview is available at `/?circuits=1`. Its Plan view shows the pad-to-pad routes. Switch off Ground pour to see which parts and tracks carry the picture. [Review fixtures and measurements](docs/circuit-art-review.md)

## What it draws

**The board.** FR-4, 1.6 mm thick, with round corners, its edge shaded, mounting holes you can see through and fiducials beside them. It takes the picture's proportions (within 1:2 and 2.2:1). Turn off Whole board and it runs past the drawing on every side.

**Parts**, from real package drawings:

| Kind | Packages |
| --- | --- |
| Passives | Chip resistors, capacitors, ferrite beads and LEDs in 0402, 0603, 0805 and 1206, with their metal ends; dark resistor bodies hatched |
| Chips | SOIC-8/14/16, TSSOP-14/20, SSOP-28, LQFP-32 to LQFP-144 with single gull-wing leads, QFN, BGA (moulded, under a heat sink, or a bare flip-chip die ringed by its substrate capacitors), SOT-23 (3, 5 and 6 leads), SOT-223, DPAK; moulded bodies with a parting line, a pin-one dimple and a made-up part number and date code on the larger ones. Shielded radio modules carry a printed meander antenna |
| Power | Shielded inductors and drum inductors with exposed windings, moulded tantalum capacitors with an anode stripe, aluminium cans on their bases with scored vents and the minus side marked, SMA diodes with their cathode band, TO-220 regulators standing up with a finned heat sink or laid flat with their tab screwed down, finned heat sinks on hot processors |
| Circuit-art preview | Slotted trimmers and multi-turn box trimmers, with its resistor pair and test point, SIP resistor networks, DIP switch banks, open-centre toroidal filters and coin-cell backup supplies |
| Timing, control and sensing | HC-49 and 3225 crystals, tall HC-49/U cans and 32 kHz watch crystals lying on the board, tactile switches and big ones under a square keycap, slide switches with a raised actuator, top-port MEMS microphones, photoresistors with a serpentine track, single-digit seven-segment LED displays, forked optical interrupters, twin-window reflective sensors, rotary encoders with a D-shaped shaft or a knurled knob, piezo sounders, bare piezo discs on a foam ring with their wires to the board |
| Connectors | USB-C, USB-A, RJ45 with its latch and LED windows, barrel jacks, JST in top- and side-entry housings, screw terminals, SD card slots, eight-contact flat-flex cable connectors with locking latches, pin headers in one or two rows with their pins standing up, and female socket strips, right-angle push buttons with their plungers out over the edge; edge sockets face outwards. Miniature coaxial sockets face up from the ground plane |
| Through-hole (Component technology) | DIP chips with their notch and legs, in sockets or locked in a ZIF socket under its lever, 3 and 5 mm LEDs with domed, shallow or flat lenses and a cathode flat on the flange, flat-faced TO-92 transistors and TO-18 metal cans, axial resistors with colour bands, black moulded rectifiers and glass signal diodes with their cathode bands, radial electrolytics with their sleeve stripe, ceramic discs, boxed film capacitors, upright loop test points, panel potentiometers with a knurled shaft or a knob, miniature toggle switches with a leaning bat, coin cell holders on drilled pins, AA and 18650 battery holders with the cell and its spring |
| Exotic (opt-in) | Noval and seven-pin valves in their sockets, their dark anodes between clear micas and the far side of the bulb silvered by the getter; rows of Nixie tubes showing a time of day, read from the side or, in steep views, from the top, the lit digit glowing in the copper pen behind its mesh; flat vacuum fluorescent displays with their segments, grids and filaments under glass; air-variable tuning capacitors with interleaved plates in an open frame; core memory planes with a ferrite core at every crossing of the wires; air-core coils of bare wire; bare dies wire-bonded to a ring of fingers, or sealed under a black glob; dekatron counting tubes, their crown of thirty cathode wires round a disc anode with the count glowing on one; open relays under a clear cover, their coil wound in copper, armature and contact springs, in banks; cat's-whisker crystal detectors, a spring wire on a ball-jointed arm touching a lump of galena; ferrite rod aerials in their clips, a tuned coil close-wound in copper and a coupling loop |
| Exotic (opt-in) | Spiderweb tuning coils, windowed UV EPROMs, rotary wafer switches, glass reed switches, capacitive humidity sensors, subminiature incandescent lamps and ferrite pot-core inductors |
| Exotic displays | Moving-coil meters with a graduated scale, flip-dot displays with a seven by five matrix of vanes and magic eye tuning tubes with glowing sectors |
| Exotic sensors | Board cameras with a bladed iris, PIR motion sensors with a faceted Fresnel dome, ultrasonic rangefinders with twin grilles and optical encoders with a slotted wheel |
| Exotic machinery and audio | Axial fans with swept blades, vibration motors with an eccentric weight, cone loudspeakers, open-frame transformers with exposed windings and spring reverb tanks |

Every component has three seed-selected constructions on its footprint. A sounder can have a round port, twin ports or a slotted grille. LEDs come with domed, flat or shallow lenses, and spiderweb coils have seven, nine or eleven spokes. A Seed pin selects the construction of the part beneath it. Drawing scale, drawing detail and pen width determine which features fit on paper.

**Copper.** Traces routed octilinearly on a fine grid, drawn as one line or, where they are wide enough on paper, as two edges joined into one outline; pads and vias as rings with their drill; traces that bundle into channels, neck down at close pins and can turn on arcs instead of 45° corners; meanders that tune bus lines to equal length; optional teardrops; buses of parallel traces between staggered rows of vias; fan-outs with dog-bone vias; ground pour as outlined, hatched planes of three weights with clearance round every pad, trace and via, and stitched with vias, drawn from organic to strictly 45° and 90° shapes, with rounded corners and limits on how small or large a plane may be.

**Stacked boards.** Smaller boards stand on the main board or on each other, as shields, modules and front panels do. Each has a function: a processor module, a radio, a front panel, power, connectors, sensors, memory, or general. It is joined by pin or stacking headers, a mezzanine connector, castellated edges soldered flat, or an edge card, with standoffs and screws. Decks come rectangular, chamfered, round, as a keyed card, or notched round a part, and nothing stands under one that could not. Auto chooses and sites them from the picture; Custom lets you set each one.

**Board art.** Put a logo on the board or leave a note for whoever opens the case. The optional library has 48 illustrated designs with four variations each, including a weightlifting resistor, a data bus carrying bits, a USB plug that fits on the third try and an octopus asking for more pins. Each can carry your own message. You can also import an SVG, with dark shapes adding copper or ink and light shapes cutting it away. Parts and traces leave room for both.

**Silkscreen.** Outlines as fabs print them (two lines along a chip's long sides, a box with a pin-one dot round a package, a cut-corner box and a plus by a can's plus side, a hatched minus half for radial capacitors, a cathode band), reference designators set beside their parts where there's room, and the board's name and revision in its largest stretch of bare board.

**Light.** Cast shadows hatched on the board, sides that have their backs to the sun shaded, round sides shaded across their curve.

**Margin.** A double neat line, the board's name (unless the silkscreen already carries it), size and view, a scale bar in board millimetres and the imprint, in single-stroke capitals. Turning the notes off keeps their strip, so the drawing stays put.

## How a picture becomes a board

1. **Reading.** The picture is laid on the board in perspective and read into a target on a fine sheet grid: tone mapped into what pens on paper can reach, edges, orientation and thin lines.
2. **Zoning.** The board's cells (about 2.5 mm on paper, on the 1.27 mm grid) each get a block whose calibrated range of tone matches the picture there: bare board, ground pour, routing, passives, logic, processor or power. Clear oriented lines favour routing, busy texture favours small parts (fine texture the smallest), broad, even dark areas favour the big blocks, of which a board has only a few. Neighbours prefer the same block, and patches too small for what a block holds are merged away.
3. **Placement.** Holes and fiducials, connectors along busy edges, processors with their decoupling and crystal, power stages, chips in rows with their capacitors, arrays of passives. How full each block is, and how big its parts, follows the picture's tone. Then the parts are drawn and measured: fillers are taken away where the drawing came out too dark, and small parts added where it came out too light and has no pour.
4. **Routing.** Decoupling to supply pins and ground vias, buses leaving chips side by side and spreading to nearby parts and vias, buses between facing sides of chips, fan-outs, buses down the routing blocks along the picture's lines, length tuning, stitching vias; then each trace's corners are mitred or curved.
5. **Tuning.** The board is drawn, its tone measured over each cell as seen from across the room, and the ground pour closed up or opened out where it missed the picture. Three passes.

See [docs/likeness.md](docs/likeness.md).

## Using it

1. Drop a picture into **Source image**, choose a file or try the sample photograph. Under **Image adjustments**, tune the brightness, contrast and how closely the board follows the picture.
2. Set the scale, rotation and tilt in **Board view**. Use **Components** to start from a board type (Dev board, Audio, Power supply, Retro computer, Phone, Synth module, Module carrier, Nixie clock), set the density, try a placement seed, choose component types or set rules for their size, likelihood and orientation. **Stacked boards** stands smaller boards on it, by Auto or one by one. **Traces & copper** controls routing and the ground pour.
3. Use **Image masks** to change a particular area, or re-roll its parts with a seed of its own. **Placement pins** let you request a part, connector, mounting hole or block at a spot on the picture, or remove, turn or swap the part already there. You can pin an exotic part individually or switch on its type in **Components** for automatic placement.
4. In **Board artwork**, **Generative art** starts off. **Auto** chooses a design and a quiet spot from the board plan and seed. **Manual** lets you edit that choice or start with the library. Pick a variation, type up to 24 characters if you want your own caption, drag the design or move it with the arrow keys, and set its layer, size, rotation and stroke width. Drop an SVG into the same section to place it independently.
5. Use **Image**, **Squint** and **Plan** in the toolbar to compare the drawing with the picture, see its tone from a step away and inspect its blocks. Open **Snapshots** and **Keep** a drawing you like: later drawings can be compared with it by a wipe or by blinking, with what changed listed beside it, and **Restore** brings it back.
6. Finish the drawing in **Linework & light**, choose paper and margins in **Sheet layout**, then set the palette and nib width in **Pens**. Use **Rehearse** in the toolbar to play the plot on the sheet in plot order before you start it, and choose a pen in the stats to see it alone. Use **Download SVG** to save it or **Pen Plot** to draw it on a GRBL plotter; while a pen plots, Rehearse follows it on the sheet.

Links carry the settings, masks, pins and seed, including a manual design's message. The picture and any imported SVG stay in this browser. To move the whole design to another browser, **Export** a snapshot and open the saved file with **Import**.

## Developing

```bash
npm install
npm run dev        # dev server
npm run build      # tsc type check + vite build
npm test           # unit tests and golden drawings, offline, ~1 min
npm run draw       # draw lab: boards from lab/images to lab/out/ as SVG, PNG, plan and squint views
npm run calibrate  # measure each block's tone for src/materials.ts
```

Read [AGENTS.md](AGENTS.md) and [docs/](docs/README.md) before changing the drawing code.

| Module | Role |
| --- | --- |
| `src/worker.ts` | Worker entry: picture → `boardScene()` → `render()` → `planDrawing()` |
| `src/scene.ts` | The pipeline and its caches; laying the picture on the board |
| `src/zones.ts`, `src/materials.ts` | The board's plan; each block's calibrated tone |
| `src/place.ts`, `src/footprints.ts` | Placement; every kind of part's pads, courtyard and height |
| `src/route.ts` | Octilinear routing, vias, buses |
| `src/silk.ts` | Silkscreen outlines, designators, the board's name |
| `src/tune.ts` | Measuring the drawing and tuning the pour |
| `src/pour.ts` | The pour's planes, their outlines and hatch angles |
| `src/render.ts` | Pass order of one drawing |
| `src/models.ts`, `src/solid.ts` | The parts as solids; prisms, cylinders, shading, face hatching |
| `src/raster.ts`, `src/camera.ts` | Depth buffer and hidden-line tracing; the orthographic camera |
| `src/image-*.ts` | Reading the picture, its placement, image hatching, preserved space, likeness |
| `src/plot.ts`, `src/panels.ts`, `src/gcode.ts` | Stroke planning, SVG, sets of sheets, G-code |
| `src/app/`, `src/components/` | The interface |

## Credits

Built from the drawing engine of Isometric Town (the depth buffer, hidden-line removal, pen planning, plotter streaming and interface). © Fredi Bach. MIT licence.
