## Placement review

I read the placement, zoning, part rules, circuit art and the scene's caching. Then I drew the four lab pictures in two setups and measured what the placer does:
- **App defaults:** edge to edge at 1:1.
- **Reference settings:** the whole board at 2:1.

I didn't change anything in the repo. The measuring scripts are /private/tmp/claude-501/s/422972491276/scratchpad/probe.mjs and /private/tmp/claude-501/s/422972491276/scratchpad/stability.mjs.

**What works well:** keeping every random choice on its own stream pays off. A density mask on one area, or switching off a part type, leaves 84–100% of the parts elsewhere exactly where they were. Rules, masks and pins give fine local control, and the occupancy grid keeps every layout legal.

### What I found

1. **Three of the seven blocks almost never come from the picture.** Across all 8 runs, Passives covered 0% of the board and Power 0%. Processor blocks only appeared on the wallpaper picture, so 6 of the 8 boards have no processor.
   - **Passives can't win at scales up to 3:1.** Logic's tone range covers the whole of Passives' range, and Logic always costs less ([zones.ts:33](src/zones.ts#L33), [zones.ts:40-51](src/zones.ts#L40-L51)).
   - **Processor and Power lose the black areas.** A tone darker than every block can reach counts as a miss for all of them, so whichever block reaches darkest (pour or logic) wins, whatever the texture. The broad, even, dark areas that board-rules.md gives to processors and power go to pour or logic instead.
   - **The result has no hierarchy:** an even spread of SOICs and passives, with no main chip and no power section.
2. **At the default density, darker areas get no more parts.** A site is kept when its hash falls below 0.12 + fill + 0.35 × density ([place.ts:1010](src/place.ts#L1010)). At density 1, the app default, every site with fill above about 0.53 is kept. On the astronaut, the share of board covered by parts, from lightest to darkest fifth of the picture, is 7, 18, 32, 30 and 34%.
3. **Nothing matches tone while the pour is off, and off is the default.** Tuning only adjusts the pour, and it is skipped entirely without one ([scene.ts:241](src/scene.ts#L241)). Turning the pour on, with its tuning, raises likeness from 30.5 to 45.4 on the astronaut and from 38.0 to 66.7 on the wallpaper. Circuit-art mode already has a pass that measures the drawing and adds parts where it is too light ([circuits.ts:356-408](src/circuits.ts#L356-L408)); the classic layout doesn't.
4. **Global sliders re-roll the board instead of adjusting it.** Moving Part density from 1 to 0.95 left only 7% of the parts in the middle of the board where they were (16% for the whole-board setup). Which sites are kept is decided per site, but what goes on each site comes from one shared random stream ([place.ts:201](src/place.ts#L201)). So one extra site shifts every choice after it.
5. **Special parts grow with board area, so big boards look like a catalogue.** The astronaut at defaults has 15 slide switches, 14 coaxial sockets and 14 reflective sensors; the wallpaper has 21 reflective sensors. Only buzzers, encoders and radio modules are limited to one per board ([place.ts:150](src/place.ts#L150)).
6. **Smaller issues:**
   - Each 6 × 6-cell tile flips a coin for whether its rows run along x or y ([place.ts:1012-1016](src/place.ts#L1012-L1016)). So part orientation ignores the picture, and one block can run both ways.
   - Each logic site picks its chip independently ([place.ts:1044-1050](src/place.ts#L1044-L1050)), so you never get repeated arrays like memory banks.
   - Component technology decides through-hole one part at a time, so 0.34 gives a scatter of through-hole parts rather than through-hole sections.
   - Connectors only go on a visible edge, so the default edge-to-edge drawing has none. None of them gets companion parts (ESD diodes, resistors).
   - Placement takes the first spot that fits: `near()` spirals outwards and accepts the first legal position, with no scoring ([place.ts:431](src/place.ts#L431)).

### Suggestions

**A. Algorithm fixes with no new controls** (these change every drawing, so each needs recalibration and accepted goldens):
1. Before choosing blocks, treat any tone darker than the darkest block can reach as that darkest tone, so texture decides in black areas. Make fine, busy texture favour Passives over Logic. This fixes finding 1.
2. Let density stretch the fill-to-parts curve rather than shift it, so dark areas keep gaining parts. Past the last free site, let extra darkness choose bigger packages with hatched tops. This fixes finding 2.
3. Add a tuning pass that uses parts: draw once with the reference pens, add small parts where the drawing is too light, and remove fillers where it is too dark. One or two passes, each costing about half a second on these pictures. Port it from circuit-art mode. This fixes finding 3.
4. Give each site its own random stream, so sliders gradually change the board instead of re-rolling it. This fixes finding 4, and it is needed for C2 below.
5. Limit special parts per board, growing with the square root of the area, by generalising the existing one-per-board list. This fixes finding 5.

**B. New controls, in priority order:**
1. **Block mix:** one dial per block that biases zoning (the `PRIOR` costs), also settable in masks. "More processors, no routing" for the whole board. It goes well with A1.
2. **Alignment:** from *Tidy* (one turn per block, or per board), through today's mix, to *Follow the picture*, where rows and parts turn along the picture's lines. The line direction (`flow`) is already computed for every layout.
3. **Repetition:** the share of blocks that repeat one part or small circuit in a regular array.
4. **Spacing:** row pitch and clearance from 0.7× to 1.5×, from phone-tight to hobby-board airy. Density only chooses how many sites to fill; the grid of sites itself is fixed.
5. **Technology grouping:** from scattered (today) to whole sections through-hole.
6. **Connectors:** how many and on which edges. When the edge is hidden, use connectors that sit inside a board: flat-flex sockets, board-to-board connectors, headers.
7. **Size follows tone:** large, dark-topped packages where the picture is darkest and small ones where it is pale, so size shades the picture as well as count.

To keep the panel manageable, B2–B5 could sit together in one folded "Layout style" group.

*Status, December 2026:* B1–B7 are in as settings (`mixBare` … `mixPower`, `alignment`, `repetition`, `spacing`, `techGroups`, `connectors` with `connectorEdges`, `sizeTone`), in the Components section; only the block mix can be set by masks. Each control's middle draws the board as before. Connectors inside a board with a hidden edge are new at 1×, so those boards changed. B6 uses existing parts for board-to-board connectors (two-row headers) rather than a new kind. See [board-rules.md](board-rules.md#placement).

**C. Direct control:**
1. **Part pins:** remove, turn or swap the part under a pin, as the seed pin already does for a part's looks.
2. **Re-roll an area:** a mask value with its own seed. This only stays local once A4 is done.
3. **Board types:** presets such as Dev board, Audio, Power supply, Retro computer, Phone and Synth module, each setting the block mix, rules, technology, connectors and repetition. These can start as plain settings presets with no engine change.

*Status, December 2026:* C1–C3 are in. **Remove part**, **Turn part** (90°, 180° or 270°) and **Swap part** (for any part pin's part) are pins under *The part under the pin*, beside the seed pin; they act on the board as placed and tuned, removes first, then swaps, then turns, and leave every other part where it was. A mask can **Re-roll parts here** with a seed of its own (`ImageMask.seed`), which the fillers, processor and power patches, inner connectors and tuning read through `MaskField.seedAt()`; edge connectors, exotic parts, pins and routing keep the drawing's seed. **Board type** at the top of Components applies one of seven presets (`src/board-types.ts`) in one undoable change, and shows *Custom* once a setting is moved. With none of them used, every board is as it was. See [board-rules.md](board-rules.md#placement).

**D. Larger changes for later:**
- Score a few legal spots per part instead of taking the first. Score on the tone it adds, alignment with its neighbours, distance to the parts it is wired to, and how much of other parts its raised body hides from the camera.
- Place common sub-circuits as one unit, reusing `recipes.ts`: an op-amp channel, an LED-and-resistor row, a USB input with its protection parts.

*Status, December 2026:* both are in, as **Placement care** (`care`) and **Sub-circuits** (`subCircuits`) in Layout style, each 0 by default, which lays out every board as before. Care scores up to 16 legal spots in `near()` and every spot `beside()` tries, on the four measures above; pins and row fillers are unchanged. At the app defaults it cuts the area of lower parts hidden behind taller ones by 8% on the astronaut and 43% on the wallpaper, moves likeness by 0.3 at most on the four lab pictures, and costs no measurable time. Sub-circuits adds op-amp channels (one side or both) in logic, rows of indicators in passives, a USB input on edge USB-C sockets and a socket input on wire-to-board sockets, each fitted whole and wired at placement as an assembly. Board types set Sub-circuits; Placement care is left to the drawing. See [board-rules.md](board-rules.md#placement).

**Where I'd start:** A1 and B1 together, since they change the same code in `zones.ts` and bring back the blocks the docs describe. Then A2 and A5, which are small, then A3.

A4 is the biggest improvement to how the sliders feel. But it changes the board for every existing seed, shared link and restored snapshot, so it should probably come with a layout version setting that keeps old links drawing their old boards.

**What I couldn't check:** I didn't use the app UI. The numbers come from the four lab pictures with seed 1, and only the lettering was drawn above 3:1 (at 4.55:1).

Should I write this up as a plan in docs/ (like `routing-plan.md`), or start on A1 and B1?