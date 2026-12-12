# Render pipeline

`render()` (`src/render.ts`) draws one board, in this order. Fill masks before anything reads them; fill every face before `finishDepth()`; draw every line after it.

1. **Masks**, in sheet pixels: the board (less its holes) and a slightly smaller board for the silkscreen; copper (pads, vias, holes' rings and traces wide enough to draw as outlines); clearance (copper grown by 0.35 mm, and every trace at its width plus clearance, and fiducials); part footprints. Each piece of board art has its own mask, painted shape by shape so light paint clears what dark paint laid. The dark shapes of an imported SVG and the whole rectangle of an illustrated note add to the clearance. The note's rectangle also stays clear of shadows.
2. **Solids.** The board's slab (its sides only: the top face is the surface everything else is drawn on) and every part that can show in the drawing area and is big enough on paper (`LOD.part`), from `model()` (`src/models.ts`).
3. **Depth.** Every face goes into the depth buffer, numbered, so hatching drawn on a face shows only where that face is nearest. `finishDepth()` builds the 3×3 maximum used for line visibility.
4. **Shadows.** Each solid's `casts` (a footprint and the height it stands to) are swept along the sun into the shadow mask; faces that don't stand on the board (`shade`) are projected. They are hatched at 62° in the shadow pen on the board, leaving out scraps too small to read as shade.
5. **The board's surface**, at z = 0, so parts in front hide it: the ground pour (`src/pour.ts`: planes of three weights traced from the plan's pour and the picture, cut back from clearances, hatched off shadows and outlined), traces (one line, or the outline of their union where they are wide enough), pads and vias (outlines of the copper union, drills), fiducials, board art (the outline of its mask, hatched closely at 33° in copper or 147° in silkscreen, and strokes too thin for two edges as single lines), the silkscreen (cut back from clearances) and lettering (cut back from copper and board art).
6. **Parts**: every solid's `lines` (3D) and `flats` (already on the sheet, as x, y, depth), each tested against the depth buffer, or against its own face for top hatching.
7. **Preserved space** clips strokes out of transparent and highlight areas of the picture.
8. **The board's edge and holes**, after the clipping, so the board stands whole; through each hole, the far side of its wall down to the underside.
9. **Humanize**, keyed on board positions so a wobble stays with its stroke.
10. **Margin**: the frame and margin notes, or over a set of sheets, trimming to each sheet and a frame and notes for each.

## Stacks

With decks (`Board.decks`), `render()` keeps this order over every board of the stack (`levels()`), each drawn with its own camera through `paper.use()`:

- The solids of every board go into one list, each remembering its board: the main board's slab (sides only), each deck's slab with its top face, so it hides what stands under and behind it, every board's parts, and each deck's posts and screw heads. Every face then goes into the one depth buffer and `finishDepth()` runs once.
- Shadows, then each board's surface, lowest first, with the board, inner and clearance masks cleared and filled again for it. Each deck casts its outline from its parent's face up to its own top, so the ground under it is shaded as well as its cast shadow.
- The lines of every solid, each with its camera. After preserved space is trimmed, every board's edge and holes are drawn, so each stands whole. Counts add up over the boards.

A deck's parts' shadows stop at its edge, and a tall part on the parent casts no shadow on a deck above.

## Solids

`src/solid.ts` is the kit every model is built from:

- `prism(B, ring, z0, z1, o, out)`: sides facing the viewer go into the depth buffer; the outline's ends and folds between two visible sides are drawn upright; the bottom edge of the visible sides and the top's outline; the top face; a cast shadow, or a projected one if it floats.
- `shadeSide()`: upright strokes on sides that have their back to the sun, closer as they turn further away, and closer where the picture is dark.
- `cylinder()` and `shadeRound()`: a round side shaded with strokes evenly spaced across the sheet, thinning out in eighths towards the light.
- `hatchFace(B, face, angle, gap, pen, out, layer, holes)`: parallel strokes on the sheet clipped to a projected face, even-odd, with holes (pin-one dimples, lettering windows, a diode's band).
- `rect()`, `chamfered()`, `rounded()`, `circle()`, `at()`: rings.

Models (`src/models.ts`) add what each package needs: a moulded body with a parting line, pin-one dimple and marking; gull-wing leads as two edges and a toe each, or one band per row where single leads would close up on paper; heat sinks with fins; lying cylinders for axial resistors and discs, with bands round them; openings drawn on a connector's outward face, hidden when it faces away.

Each footprint has three constructions, chosen by `packageStyle(p.seed)`. Placement gives each part a seed derived from its position and the board seed. A Seed pin replaces it. The model uses this choice for features such as the profile of a lens, the winding on a former or the spring tabs on a metal shell. A flat test point takes its shape in the copper pass. The same construction appears in each sheet view, with fine features gated by their size on paper.

The clear envelopes of tubes and relays contribute outlines. Their opaque parts supply depth and shadows, so board detail shows through the glass around a Nixie's digit stack or a relay's coil. A fluorescent display draws each lit segment as a single stroke until there is room for the phosphor windows and the grid above them. Air-core coils likewise reduce each turn to a single stroke when its two edges would merge.

**Markings.** `markingOf()` (`src/markings.ts`) gives a chip what a real one of its package would carry, made from invented makers: a microcontroller's number split over two lines, then a lot code, then a country and a YYWW date code; 74-series logic; op-amps, memories, regulators, MOSFETs; a SOT-23's three-character code. Each line lists its spellings from longest to shortest. A board buys from a few makers, each with a logo of its own, and has a small catalogue per package, so like chips mostly share a number, and parts from one reel share its date and lot code. Date codes fall in the few years before the board's revision year. `print()` (`src/models.ts`) lays a marking on a flat face: the top of a moulded body, or the upright face of a standing TO-220 or TO-92. Its letters read left to right on the sheet, or upwards, and stay clear of pin one's dimple or a DIP's notch. It takes as many lines as fit near the package's own cap height, with the logo beside the first two, and lower lines drop out as the zoom falls (`LOD.marking`). A dark top's hatching leaves a window round it. The marking is decided at drawing time, so it never moves a part.

## Pens

| Pen | Draws |
| --- | --- |
| 1 Shadows | Cast shadows, shaded sides |
| 2 Copper | Traces, pads, vias, pour, fiducials, mounting-hole rings |
| 3 Silkscreen | Outlines, designators, the board's name |
| 4 Packages | Dark package tops, lettering on chips, band and polarity marks |
| 5 Linework | The board, part bodies, leads, connectors, heat sinks, margin |

Each feature is filed under a layer (`LAYERS` in `src/settings.ts`), which **Assign pens by feature** in **Pens** can give another pen.
