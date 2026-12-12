# Architecture

Floating Input is a static single-page app (Vite, React 19, TypeScript, Tailwind v4, shadcn/ui). There is no backend and nothing is fetched: the browser reads the picture, a Web Worker lays out and draws the board, and hands back a finished SVG.

## Two threads

```
Main thread (React)                         Worker (src/worker.ts)
───────────────────                         ──────────────────────
App.tsx ── settings ──► Renderer ── Job ──► boardScene()   read, zone, place, route, letter, tune
  ▲                    (app/renderer.ts)    render()       → pens of polylines
  │                                         planDrawing()  join + order strokes, stats, SVG
  └── RenderResult ◄── Reply (progress | done | error) ◄── likeness score, plan view
```

- **Main thread**: the settings panel, the image well, the SVG preview and its views, stats and the plot dialog. It never does heavy geometry.
- **Worker**: everything from the picture to the SVG string. The picture is sent with a job only when the worker doesn't have it yet; it keeps the last two.
- The `Renderer` runs **one job at a time** and always draws the *latest* settings next; intermediate changes are dropped, not queued.
- **Pen colours restyle the SVG immediately.** `recolor()` (`src/plot.ts`) rewrites the stroke colours in the finished SVG and stats. A pen change also asks the worker to score the drawing again (a `score` job), which costs no redraw.

## The pipeline

`boardScene()` (`src/scene.ts`) caches in two steps. Settings in `LOOK` (the picture's fit, brightness, contrast and colour, the sheet, the view) read the picture again; settings in `LAYOUT` (zoom, technology, density, routing, likeness, seed, …) lay the board out again; Detail, pen width, the pour switch and the pour's shape are in it too, because tuning measures the drawing they change. The pour's shape places nothing differently; the pour switch decides where tuning adds parts, as parts shade the board where it has no pour. When routing is enabled, the global and masked highlight cutoffs also affect the layout because image-guided connections must stay on drawable paper. Pens, shadows, the other layers and Humanize only redraw the board.

1. **Board size** (`boardSize()` in `src/board.ts`): with its edge in view, the largest board of the picture's proportions (clamped to 0.5–2.2) whose projection, thickness and headroom for tall parts fit the drawing area; without, a board running past every edge.
2. **Reading** (`readImage()` in `src/image-read.ts`): the picture laid on the board in perspective (`onBoard()`), or flat on the sheet when the board runs past it, sampled into a target on a 0.5 mm sheet grid.
3. **Zoning** (`planBoard()` in `src/zones.ts`): a grid of cells over the board, each with a zone and a fill.
4. **Placement** (`place()` in `src/place.ts`). Each filler site, each block's patch and each edge draws its choices from its own random stream, so a slider changes the board a little at a time. After the fillers, two passes draw the board without copper in the reference pens, measure its tone, take lone fillers away where it came out too dark and add small parts where it came out too light and has no pour ([likeness.md](likeness.md#tuning)). Above 400% local Routing, the classic layout checks for dark strokes still short of terminals after ordinary placement. It fits complete resistor–capacitor channels there with the recipe fitter. Masked component height participates in the layout cache because it changes where the projected bodies fit.
5. **Routing** (`route()` in `src/route.ts`).
6. **Silkscreen** (`silkscreen()` in `src/silk.ts`) places the outlines and designators and records bare ground for the board’s name. During rendering, `boardTitle()` fits the name and revision where both can be seen.
7. **Tuning** (`src/tune.ts`): three passes of drawing the board, measuring its tone, and moving each cell's pour towards the picture.

**Board art** (`src/art.ts`) can include an imported SVG and a generated illustration with a caption. The main thread checks and stores the SVG (`app/art-store.ts`, Cache Storage, like the picture) and the worker reads its source again with `readSvg()`, which needs no DOM. `placeArt()` maps it through the picture and makes an `ArtKeep` from the dark shapes grown by 0.5 mm on a 0.25 mm grid. The SVG settings enter the layout key only while its source is on hand.

`makeMotif()` produces the same centred geometry from settings alone. Manual placement reserves its patch before decks are sited. Auto chooses from the main board's plan after siting decks and before placing parts. The worker returns the resolved settings so Manual can pick up where Auto left off. Each design has its own paint mask and layer. They share an `ArtKeep` for placement, routing and lettering. The layout key includes manual controls only in Manual mode, and reserved paper for Auto even when routing is off.

**Masks and pins** steer every step. `pictureMap()` (`src/image-map.ts`) gives affine maps between picture pixels, sheet mm and board mm. Tints (`src/image-tint.ts`) change the picture before it is read, and are part of the `LOOK` key. Each mask's settings become a `MaskField` (`src/image-masks.ts`): every changed setting's value on a grid, mixed from the drawing's own value through each mask's feathered outline. Reading uses one on the target's grid for brightness and contrast; zoning, placement, routing, silkscreen, tuning and drawing read one on a board-mm grid; hatching and preserved space read one on the target's grid. Asked-for blocks (masks' and block pins') pull the plan's cells towards them; other pins (`placePins()` in `src/image-pins.ts`) are placed after the mounting holes, each from its own random stream, so one pin doesn't reshuffle the rest of the board; pins that remove, turn or swap the part under them act last, on the board as placed. A mask with a seed of its own re-rolls the parts in its area: placement reads it with `MaskField.seedAt()`. The board carries each pin's outcome (`Board.pins`). The masks' and pins' keys are part of the `LAYOUT` key; masks that change only drawing settings redraw.

**Stacked boards** (`src/stack.ts`) add decks, smaller boards standing on the main board or on each other. `layout()` sizes the main board with room above it for the stack, then gives each deck its function's settings and sites it. A deck given no place is sited on a provisional plan of the main board. A cover map, the board on top at each point of the target, gives each board the part of the picture it shows. Then `layBoard()` lays out each board, lowest first, from steps 2–6. Each deck's posts and the parent's half of its link are placed first on its parent, and the ground under it is kept from parts that cannot stand there. Pins and block pins dropped where a deck shows move onto it, and each deck reads masks through a field of its own, mapped from its top face to the sheet to the picture. `tuneStack()` then tunes the pour of the whole stack once. The decks hang on the main board (`Board.decks`), each with its own board in its own frame; `Board.stack` tells the panel what became of each deck asked for. See [board-rules.md](board-rules.md#stacks).

`render()` (`src/render.ts`) then draws the board; see [render-pipeline.md](render-pipeline.md).

## Circuit-art preview

The review URL passes the circuit-art option to the drawing worker. `strokes.ts` thins the image mask to paths on the component grid. `circuits.ts` fits parts and required connections from `recipes.ts` before the usual zone placement fills the remaining space. A candidate must fit as a unit, including its projected height and copper. The router joins each accepted pad pair on one net, records paired vias for hidden segments and uses remaining ports for optional links. The Plan overlay draws the visible segments.

One intermediate render measures tone with the reference pens and the pour hidden. It guides a bounded pass of smaller connected stages. Finishing pour stays in contiguous areas with a limit on density and its area integral. The preview caches this finished board across pour and palette changes.

## Module map

| Module | Role |
| --- | --- |
| `worker.ts` | Worker entry: scene, render, plan, SVG, likeness, plan view |
| `scene.ts` | Pipeline and caches; laying the picture on the board |
| `board.ts` | Board, plan, part, pad, trace and via types; zones; board size and outline |
| `zones.ts`, `materials.ts` | The board's plan; each zone's calibrated tone by zoom |
| `place.ts`, `footprints.ts` | Placement; every kind of part's pads, courtyard and height |
| `board-types.ts` | Board types: presets of the block mix, technology, layout style, connectors and rules, and which one the drawing has |
| `part-types.ts`, `part-rules.ts`, `part-mix.ts` | Types of component as people name them (and the opt-in exotic ones); each type's chance and size limits; weighting parts by size class |
| `circuits.ts`, `recipes.ts`, `strokes.ts` | Circuit art: fitting connected assemblies along the picture's strokes; the assemblies' parts and copper, including the sub-circuits the classic placer puts down as units; thinning strokes to paths on the part grid |
| `package-style.ts` | Which of three constructions a footprint takes, from the part's seed |
| `route.ts` | Octilinear routing on a grid, vias, buses, stitching |
| `stack.ts` | Stacked boards: deck functions, links, shapes, Auto, siting, posts, and what may stand under a deck |
| `silk.ts` | Outlines, designators, the board's name |
| `art.ts` | Board art: reading an SVG, laying it on the board, the ground it keeps |
| `art-library.ts`, `art-placement.ts` | Illustrated notes, automatic choice and placement, reserving room for the caption |
| `tune.ts` | Measuring a drawing's tone and tuning the pour |
| `pour.ts` | The pour's planes: weights from the plan and picture, traced zones, clearances, outlines, hatch angles |
| `render.ts` | The pass order of one drawing; masks, shadows, copper, silkscreen, parts |
| `models.ts` | Every kind of part as a solid; laying markings out on a package's faces |
| `markings.ts` | What chips carry: part numbers, date and lot codes and makers' logos, from each part's kind, size and seed |
| `solid.ts` | Solids, prisms, cylinders, shaded sides, face hatching |
| `raster.ts` | `Paper`: depth buffer, masks, hidden-line tracing, hatching, per-pen output |
| `camera.ts` | Orthographic camera: board mm → sheet mm and depth |
| `lod.ts` | Level-of-detail rules |
| `lettering.ts`, `marginalia.ts` | Single-stroke capitals; the margin notes |
| `image-read.ts`, `image-fit.ts`, `image-tone.ts` | The target; where a picture lies; OKLab, pen mixing and likeness |
| `image-hatching.ts`, `image-space.ts` | Hatch spacing from the picture's tone; preserved blank space |
| `image-map.ts` | Affine maps between picture pixels, sheet mm and board mm |
| `image-masks.ts`, `image-tint.ts` | Masks: outlines, feathered weights, the field of local settings, validation; tinting the picture |
| `picture.ts` | The `Picture` type: an image normalised on the main thread |
| `image-pins.ts` | Pins: kinds, where they land on the board, validation |
| `humanize.ts` | Hand-drawn wobble |
| `plot.ts`, `panels.ts`, `gcode.ts` | Stroke joining and ordering, SVG, sets of sheets, G-code |
| `views.ts` | Drawing the laid-out board again once per sheet, each with its own centre and zoom |
| `rng.ts`, `geo.ts` | `hash()` and `sequence()`; ring helpers |
| `settings.ts`, `palettes.ts`, `harmony.ts` | Settings, pens and layers; pen sets; the palette generator |
| `netcache.ts` | Cache Storage for pictures and artwork, shared by every tab and the worker |
| `app/`, `components/` | The interface; see [ui.md](ui.md) |

## Principles

1. **Output is plotter linework.** Everything ends as polylines in sheet millimetres, assigned to one of five pens. No fills, no raster output.
2. **Hidden lines are removed geometrically** with a depth buffer, so nothing is drawn twice and nothing shows through a part.
3. **Plausible first.** The picture decides where blocks go and how full they are, never whether a board could be made. See [board-rules.md](board-rules.md).
4. **Deterministic.** The same picture, settings and seed give the same board.
5. **Plain data.** Geometry is flat `number[]`. Few classes (`Camera`, `Paper`, `Renderer`).
