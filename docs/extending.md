# Extending

## A new kind of part

1. **Footprint** (`src/footprints.ts`, `shape()`): its designator letter, courtyard half length and width, height and pads in its own frame (`a` along it, `b` across), with each pad's role (`sig`, `pwr`, `gnd`, `nc`) and, for leads a trace must leave straight, an `out` direction. Connectors open towards +a. `footprint()` grows the courtyard to cover the pads.
2. **Model** (`src/models.ts`, `model()`): a `case` building it from `prism`, `cylinder`, `lying`, `moulded`, `leads`, `darkTop`, `heatSink` and `mouth`, in board mm, heights times `set.heightScale`. Gate small details with a rule from `src/lod.ts` and the relevant setting (`leads`, `topHatch`, `heatsinks`). File lines under a layer (`parts`, `leads`, `tops`, `heatsinks`, `connectors`).
3. **Silkscreen** (`src/silk.ts`): a `case` if its legend isn't a plain box.
4. **Placement** (`src/place.ts`): where it goes: in a zone's row filler, beside a host with `beside()`, or as a connector option. Respect [board-rules.md](board-rules.md).
5. **Type** (`src/part-types.ts`): the type of component its switch falls under, in `BY_KIND` or, if its size decides, in `partType()`. List it in its type's `PARTS` in `src/part-rules.ts` in every size the layout uses, so size rules can swap to and from it and its type's size dials reach it. An exotic, opt-in kind gets a type of its own in `EXOTIC_TYPES` and `EXOTIC_KINDS` instead, and its blocks, count and spacing in `EXOTIC_PLACES` (`src/place.ts`); the ordinary fillers never place it.
6. Give an exotic type a pin in `kinds` and `EXOTIC_PINS` in `src/image-pins.ts` and a symbol in `src/components/pin-icons.ts`. The placer picks a single part from the catalogue unless `pinPart()` gives it special treatment. Include drilled kinds in `THROUGH_HOLE` in `src/route.ts`. Check which decks can carry it and whether it can stand under a deck in `src/stack.ts`.
7. Add it to `KINDS` in `lab/package-cases.ts`, run `npm test`, look at the drawings, and if it changes what a zone lays down, `npm run calibrate -- --write`.
8. Add it to the README's part table.

## A variant of a kind of part

A variant is another look for the same kind, carried in its `size` (often one more number at the end, such as `header [8, 2, 1]` for a socket strip or `to220 [1]` laid flat). Only add one that reads as different on paper, not just bigger.

1. Branch on that size in `shape()` and `model()`, and in `silk.ts` if its legend changes. If its pads are drilled but its kind is not in `THROUGH_HOLE` (`src/route.ts`), say so in `drilled()`.
2. Pick it in `variant()` in `src/place.ts`. It draws from a stream of its own (`VARY_SALT`), so choosing a variant moves nothing else on the board.
3. Add it to `KINDS` in `lab/package-cases.ts` and to the README's part table, then run the tests and `npm run calibrate -- --write`.

For another construction with the **same footprint**, build it in `model()` using `packageStyle(p.seed)`. Keep lead ends, pin one, connector mouths and polarity aligned with the footprint. Use the appropriate LOD rule for details like a spring or a scored vent. A flat test point is drawn with the pad outlines in `render.ts`. Inspect the three constructions side by side with `npm run draw -- --packages --name seeded-packages`.

## A new illustrated note

1. Add an entry to `MOTIFS` in `src/art-library.ts` with a stable id, a name, four captions and a drawing function. Give each caption its own variation of the picture. Return fresh flat paths from `draw(variation)`, with y down and the icon centred near the origin. The picker shows a 68 × 48 box. `makeMotif()` adds the lettering and fits the two together.
2. Give the design a weight in `chooseDesign()` in `src/art-placement.ts`. Add its id to `copperDesigns` if Auto should draw it in copper.
3. Run `npm test` and inspect the [sheet of variations](testing.md) and an actual board close-up. Check that small details survive at the intended pen width.

## A new setting

1. Add it to `Settings` and `REFERENCE_SETTINGS` (`src/settings.ts`). `DEFAULT_SETTINGS`, what the app starts from, takes everything it doesn't name from there; name the setting there too if the app should start elsewhere.
2. Validate it in `src/app/model.ts` (`RANGES` for numbers, `BOOL_KEYS` for switches), add it to `NumberKey`/`BoolKey`, and a readout to `FORMAT` for numbers.
3. Put it in the right cache in `src/scene.ts`: `LOOK` if it changes how the picture is read, `LAYOUT` if it changes the board's layout or what tuning measures; otherwise it only redraws.
4. Use `NumberSetting` or `BoolSetting` in the section where the setting belongs. Board view, components, copper and linework live in `src/components/board-sections.tsx`. The image, local editors, sheet and pens live in `src/components/sections.tsx`.
   Name it in `SETTING_LABELS` (`src/app/setting-changes.ts`) as the panel does, for the list of what differs from a snapshot; TypeScript asks for it.
5. If masks should change it locally, add it to `MASK_KEYS` (and `MASK_SWITCHES` for a switch) and to the key group of the step that reads it in `src/image-masks.ts`, give it a field in `components/mask-panel.tsx`, and read it through the mask field where it is used.

## A new deck function

1. Add it to `DECK_ROLES` and `ROLES` in `src/stack.ts`. Give it a label and short name, settings over the drawing's, the component types it carries, its usual link and gap, its size range (a share of its parent and a length in mm), its proportions, where it likes to stand, the types and blocks it takes from below, whether it may carry another deck, the zones it suits and its weight in Auto.
2. Its anchors, the parts it is built round, in `anchors()`.
3. Run `test/unit/stack.test.ts`. Its function tests go over every entry in `ROLES`. Look at a drawing with it on, and add it to a board type in `src/board-types.ts` if it suits one.

## A new link

1. Add it to `LINK_KINDS` and `LINK_GAP` in `src/stack.ts`, its gap's limits in `gapOf()`, and its name to `LINK_NAMES` in `components/stack-panel.tsx`.
2. Its two halves as kinds of part: a footprint in `src/footprints.ts` and a model in `src/models.ts`, gated by a rule from `src/lod.ts`. List them in `LINK_PART_KINDS`, and in `THROUGH_HOLE` (`src/route.ts`) if they are drilled.
3. Where its halves and posts go on both boards, in `joinery()`. Both halves must meet at the same place.
4. If a half reaches past the deck's edge, allow it in `test/support/board-rules.ts`.

## A new zone

1. Add it to `ZONES` and `ZONE_INFO` in `src/board.ts` (zones are indexed, so mind every `zone === n` and `zone >= LOGIC`), a colour in `ZONE_COLOURS` (`src/components/plan-layer.tsx`) and `lab/lab.ts`.
2. Its least area in `LEAST`, its prior and its structure cost in `src/zones.ts`, and its starting pour in `pourFor()`.
3. What it holds in `src/place.ts` and how it is wired in `src/route.ts`.
4. `npm run calibrate -- --write`, then the tests.
