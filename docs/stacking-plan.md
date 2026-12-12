# Stacked boards plan

A drawing can show more than one board: smaller boards, called **decks** here, standing on the main board or on each other. Real equipment is built this way: shields and hats on pin headers and standoffs, processor and radio modules on fine-pitch connectors or soldered down by their edges, memory on edge cards, front panels on tall standoffs. This plan covers how decks are described, laid out, wired and drawn, and how the user sets them up. The plan is for whoever builds it.

Three principles hold throughout:
- **Off changes nothing.** Stacking is off by default, and with it off every board draws exactly as today and no golden moves. Every phase below is first checked against that.
- **Plausible first.** A deck never stands over parts that could not be under it. Each deck has a function that decides what it carries. Its connector and standoffs meet the board below at the same place.
- **Everything on the picture acts on the board that shows there.** Masks, pins and likeness are read on the sheet, so a deck carries the part of the picture that falls on it.

Status: ✅ done, ⏳ in progress, ☐ not started. Phases 0–4 are built; phase 5 is for later. [What was built](#what-was-built) records where the build left this plan.

## Words

- **Deck**: a board standing on another. Not "layer": the router's layers are copper layers.
- **Parent**: the board a deck stands on, the main board or a lower deck. The decks standing on a board are its children.
- **Gap**: the clear height between the parent's top face and the deck's underside.
- **Link**: the connector joining a deck to its parent, in two halves, one on each board.
- **Posts**: the standoffs that hold a deck, each through a hole in both boards, with a screw on top.
- **Footprint**: the ground a deck covers on its parent, seen from straight above.
- **Stack**: the main board and all its decks.

```
        screw            pin tips
          ▼                ▼
      ┌───┬────────────────┴┴┴┴─────┐  ← deck, top face at height z
      └───┼────────────────▓▓▓▓─────┘
          ┃ post           ▓▓▓▓  link: the plug's spacer on a socket strip
          ┃                ▓▓▓▓  ↕ gap
  ════════┻════════════════▓▓▓▓══════════  ← parent, top face
```

## What real stacks look like

| Construction | Gap | Seen from above | Under it | What we take from it |
| --- | --- | --- | --- | --- |
| Shield or hat on pin headers and standoffs | 11 mm: an 8.5 mm socket strip and the plug's 2.5 mm spacer | Pin tips soldered on the deck's top, a screw at each post; the socket and posts in the gap | Short parts only | The default link. Under a deck, nothing taller than the gap less 1 mm |
| Stacking headers | 11 mm | Socket strips on the deck's top, bare legs in the gap | Short parts only | For decks that may carry another |
| Module on fine-pitch mezzanine connectors | 1.5–5 mm | Nothing of the link, which is underneath | Flat parts: chip passives, QFNs | Processor modules. Under them, passives and routing only |
| Castellated module soldered down | 0 | Half-holes round its edges, soldered onto pads that stand out from under it | Nothing | Radio and small processor modules. The parent keeps the footprint clear |
| Edge card | 2–4 mm | Gold fingers going into a low socket at one end, a screw in a notch at the other | Flat parts | Memory and radio cards |
| Front panel on tall standoffs | 10–20 mm | Displays, LEDs, buttons and knobs | The main board's logic | Decks holding what must be seen or reached stand at the top of their tower |

The rules that make a stack make sense:

1. A deck stands inside its parent's outline. Decks on the same parent keep 3 mm apart.
2. Under a deck nothing is taller than the gap less 1 mm. Nothing hot stands under it, and no heat sink stands within 3 mm of its footprint. Hot parts are heat sinks, power packages, power inductors, valves and lamps. Nothing under it needs to be seen, reached or plugged: connectors other than its own link, switches, knobs, displays, LEDs, sensors, battery holders, test loops, trimmers and radio modules.
3. Decks holding what must be seen, reached or cooled are never covered: front panels, power, radio, sensors and connector decks carry no decks of their own.
4. Each deck has a **function** that decides its blocks and the types of component it carries. A function also takes its types from the boards below. A carrier under a processor module has no processor of its own. A front panel takes the controls and displays, and a connector deck takes the edge connectors behind it.
5. The link's two halves and the posts' holes stand at the same place on both boards. The link's pins are on both boards' 1.27 mm grids.
6. Every deck keeps every rule in [board-rules.md](board-rules.md) on its own: the grid, quarter turns, courtyards, octilinear traces that never cross.

## The model

### Each deck is a board

```ts
/** A board standing on another, as laid out. */
export type Deck = {
  /** The board in its own frame: centred on its own origin, its x and y along the main board's. */
  board: Board;
  /** The board it stands on: −1 the main board, else an earlier deck. */
  on: number;
  /** Its middle in the main board's frame, mm, and the height of its top face over the main board's, drawn mm. */
  x: number; y: number; z: number;
  /** Clear height between its parent's top face and its underside, real mm. */
  gap: number;
  role: DeckRole;
  link: LinkKind;
  /** Its standoffs, in the main board's frame. */
  posts: [number, number][];
  /** What became of it: clamped, no room found, parts left out or made smaller under it. */
  report?: DeckReport;
};
// Board gains: decks?: Deck[], lowest first, on the main board only.
```

Each deck is laid out as a board of its own, in its own frame centred on its own origin. So `place()`, `route()`, `silkscreen()` and both tuning passes work on it as they are. The alternative, tagging every part, pad and trace with a level, would put a level test into every pass, and the occupancy grid and the router would still need one grid per level.

- Decks are not turned against the main board. A deck turned a quarter is the same rectangle with its length and width swapped. So parts keep quarter turns and the occupancy and router grids need no rotation.
- A deck's middle is a multiple of 1.27 mm from its parent's, so a point on one board's grid is on the other's. The link's pins then line up on both.
- Gaps are drawn at the main Component height (`heightScale`), as part heights are, and checked in real mm. A squashed drawing keeps the same rules. The link and posts use the main value, never a mask's, so they always meet the deck.

### The deck camera

The camera is orthographic, so a plane lifted by `z` and moved by `(ox, oy)` projects as the main board does, shifted on the sheet and in depth. In [camera.ts](../src/camera.ts):

```
cx' = cx + (ox·cb − oy·sb)·s
cy' = cy − ((ox·sb + oy·cb)·sa + z·ca)·s
d0  = (ox·sb + oy·cb)·ca − z·sa        // added by depth() and groundDepth()
```

`cam.deck(ox, oy, z)` returns that camera. `sx`, `sy`, `depth`, `ground`, `groundDepth`, `footprint` and `region` then work in the deck's frame. Every model, the pour, silkscreen and lettering draw on a deck unchanged. Views derive deck cameras from their own camera in the same way.

### Which board shows where: the cover map

The picture stays where it lies today: on the main board in perspective, or flat on the sheet when the board runs past it. Likeness is measured on the sheet, so a deck carries the part of the picture that falls on it there. The picture then reads as one across the stack, with no seams at deck edges. Printing the picture on each deck's own face would shift it at every deck edge.

- `coverMap(target, cam, decks)` gives, for each cell of the target, the board whose top face or edge is nearest there. Each deck's slab is rasterised on the target's grid, lowest first, ignoring parts.
- Each board reads a copy of the target whose `weight` is 0 wherever another board covers the sheet. Zoning ([zones.ts:99](../src/zones.ts#L99)), the fillers' tuning (`missAt()` in `tuneFillers()`) and the pour's tuning (`retune()`) already skip cells of weight 0, so they need no other change.
- A parent's ground hidden under a deck has weight 0, so zoning leaves it bare, unless the deck asks for ground there. Modules ask for pour, as carriers pour ground under them.
- The strip under a deck's near edge, seen through the gap, keeps its weight. It is zoned from the picture like any other ground, under the deck's rules. At the app's 70° tilt about 3.5 mm shows per 10 mm of gap; at 45°, about 10 mm.

## Settings

### The stack

| Key | Values | Default | What it does |
| --- | --- | --- | --- |
| `stacking` | `off`, `auto`, `custom` | `off` | No decks. Auto: as many as the picture and board type suggest, up to Most decks. Custom: exactly `decks` |
| `stackMost` | 1–4 | 2 | Auto: the most decks |
| `stackArrange` | `tower`, `side`, `either` | `either` | Auto: each deck on the last, all on the main board, or each its own way |
| `stackSize` | 0.2–1 | 0.5 | Auto: a deck's length and width as a share of its parent's, before its function and the picture move it |
| `stackRoles` | functions | all | Auto: what decks may be for |
| `stackLink` | `auto`, a link | `auto` | Auto: how decks are joined. Auto takes each function's usual link |
| `stackGap` | 0, or 1.5–25 mm | 0 | Auto: the gap. 0 takes each link's usual |
| `decks` | `DeckSpec[]` | `[]` | Custom: the decks, lowest first |

### A deck in Custom mode

```ts
/** A deck as the user set it up. A field left null or 'auto' is chosen by the layout, as in Auto. */
export type DeckSpec = {
  /** Stable name for the interface; the drawing never reads it. */
  id: string;
  /** Left out of the drawing, with every deck standing on it, but kept. */
  off: boolean;
  /** The board it stands on: −1 the main board, else an earlier deck. */
  on: number;
  role: DeckRole | 'auto';
  shape: 'rect' | 'chamfer' | 'round' | 'card' | 'notched';
  /** Corner radius, or the chamfer's size, mm. */
  corner: number;
  /** Length and width as shares of its parent's, 0.1–1. */
  size: [number, number] | null;
  /** Its middle as fractions of its parent from the left and far edges, as titleX and titleY. */
  at: [number, number] | null;
  /** Gap under it, mm. */
  gap: number | null;
  link: LinkKind | 'auto';
  /** Standoffs: the layout's choice, at its corners, or none, the link alone holding it. */
  posts: 'auto' | 'corners' | 'none';
  /** Board thickness, mm: 1.6, 1.0 or 0.8. */
  thickness: number;
  /** Types of component it carries, over its function's list. */
  parts: PartTypeId[] | null;
  exotics: ExoticTypeId[];
  /** Settings on it, over the drawing's and its function's, as a mask's values; and its rules and seed, as a mask's. */
  values: Partial<Record<MaskKey, number>>;
  rules?: PartRule[];
  seed?: number;
};
```

- `values`, `rules` and `seed` work as an `ImageMask`'s do ([image-masks.ts](../src/image-masks.ts)), over the whole deck. The deck panel reuses the mask panel's fields.
- In Auto mode, **Make editable** copies the decks the layout chose into `decks` and switches to Custom. One deck can then be moved without the others changing.
- `validate()` in `src/app/model.ts`: at most 4 decks and 3 high, so the stack stays on the sheet. A deck stands on the main board or on an earlier deck. A deck that is off takes the decks standing on it with it. Sizes are 0.1–1, gaps 0–25 mm, and values are clamped as a mask's.
- Links carry `decks` as JSON, as they carry masks, pins and views. `SETTING_LABELS` names each key.
- All the stacking keys are in `LAYOUT` in [scene.ts](../src/scene.ts#L59). The stack's height also goes into the `LOOK` key, because it sizes the board ([step 2](#the-layout-step-by-step)).
- Board types ([board-types.ts](../src/board-types.ts)) gain the stacking keys. General purpose leaves stacking off, so the defaults don't change. Dev board gets a shield, Phone a processor module and a radio module side by side, Synth module a front panel, and Retro computer a memory card. New types: **Module carrier** (a processor module and its carrier) and **Nixie clock** (a front panel of Nixie tubes over a driver board).

## Functions

| Function | What it carries, anchors first | Blocks | Usual link, gap | Size | Where it stands | Takes from below | Carries decks |
| --- | --- | --- | --- | --- | --- | --- | --- |
| General | What the picture asks for, as the main board | The drawing's mix | Stacking headers and 4 posts, 11 mm | 0.6–1 | Middle, or the parent's whole outline | Nothing | Yes |
| Processor module | A processor, memory chips beside it, a crystal, a power-management QFN, 0402 decoupling; dense pour; surface-mount only | Processor and passives up, logic, pour; no power block, no edge connectors | Mezzanine, 3 mm, 2 posts; castellated when small | 0.3–0.5 | Over the parent's processor block, or broad dark ground | The processor and its block | Rarely |
| Radio | A shielded can, a printed antenna over bare board at one end, a coaxial socket, a crystal, a few passives | Pour, passives, bare | Castellated, 0; headers on older boards | 0.15–0.3, about 1.5:1 | At an edge or corner, antenna end outwards | Radio modules, coaxial sockets | No |
| Front panel | Displays, LEDs, buttons, pots, encoders, toggles; Nixie, VFD tubes and dekatrons when switched on; their drivers and resistors | Logic, passives, bare | Headers and 4 posts, 14 mm | 0.7–1 | Top of its tower, middle | Controls, displays, LEDs | No |
| Power | Regulator stages, inductors, electrolytics, heat sinks, a jack or terminal block on a free edge | Power up, pour | Headers and posts, 11 mm | 0.3–0.5 | Top, at an edge | Power packages, large inductors, jacks | No |
| Connectors | Connectors along its free edges, ESD arrays, series resistors | Passives, routing, logic | Headers, 11 mm | A strip, 3:1 | Along its parent's edge | Edge connectors behind it | No |
| Sensors | Microphones, photoresistors, reflective sensors, humidity sensors when on, small chips and passives | Passives, logic, bare | A single-row header, 8.5 mm | 0.1–0.25 | Near an edge or corner | Sensors | No |
| Memory | A row of one memory chip (Repetition 1), decoupling at each, a bus | Logic up and repeated, routing | Edge card, 3 mm; headers on older boards | A strip, 2.5:1 | Beside the processor | Nothing | No |

A function is applied in four ways, each through machinery that already exists:

- **Settings over the drawing's**, as a board type is: the block mix, Repetition, Alignment, Spacing, Size follows tone, Sub-circuits, Connectors and their edges, part rules and exotic types. The deck's own `values` and `rules` go over those.
- **The types it carries.** A list of part types; the rest are off on the deck, as `partsOff` turns them off. Components on this deck edits the list.
- **Anchors are built-in pins.** What a function must carry is put down first, as pins are, each from its own stream, with an outcome. A processor module gets a Processor pin on the darkest broad ground of the deck. A radio deck gets a Radio module pin at its outward end, with a bare strip beyond for the antenna. A front panel gets Display, Pot and Encoder pins in a row read left to right. Power gets a Power block pin. Memory gets Logic chip pins in a row. The pin kinds are in [image-pins.ts](../src/image-pins.ts).
- **What it takes from below** becomes rules on the boards under it: chance 0 for the types it takes, and the block mix at −1 for blocks it takes. So a carrier's processor block becomes logic once a processor module stands on it.

## Links and posts

| Link | Gap | On the parent | In the gap | On the deck | May stand under it |
| --- | --- | --- | --- | --- | --- |
| Headers | 11 mm | A socket strip, 2 × N (`header [n, 2, 1]`) | The plug's dark 2.5 mm spacer | N pin tips through round pads | Up to 10 mm |
| Stacking headers | 11 mm | A socket strip | Bare legs | Socket strips | Up to 10 mm |
| Mezzanine | 1.5–5 mm, 3 by default | A fine-pitch receptacle | One dark block, receptacle and plug together | Nothing: the plug is underneath | Gap less 1 mm: chip passives, QFNs, SOT-23s |
| Castellated | 0 | A pad under each half-hole, standing out 0.6 mm | — | Half-holes round two to four edges, a pad by each | Nothing; the footprint is kept clear |
| Edge card | 2.5 mm | A low card socket at one end, a post at the other | — | Gold fingers at the socket end, a notch with a screw | Up to 1.5 mm |

- **Where the link goes**: headers run along one long edge of the deck, 1.5 mm in. That is one 2 × N strip, as on a hat, or two single rows on opposite edges, as on a shield, chosen from `LINK_SALT`. N follows the length, 4–20. The edge is the one facing the parent's main processor, or its middle if it has none. A mezzanine is one connector on decks under 40 mm and two at opposite ends above that.
- **Two new kinds**, with footprints in `footprints.ts`, models in `models.ts` and designator J on each board. `link` is the parent's half and stands exactly as tall as the gap, so it meets the deck. `link-top` is the deck's half. The height rule leaves them out: they are meant to touch.
- **Posts**: four at the corners, 3.5 mm in, on decks 40 mm across or more; two on a diagonal from 20 mm; none on castellated decks or mezzanine decks under 20 mm; one at a card's notch. A same-size deck stands on its parent's own corner holes. Each post is a hole in both boards, a hexagonal standoff in the gap and a screw head on top. Posts are not parts: they get no designator, and the parent's occupancy grid reserves 3.6 mm round each, as round mounting holes.

## Shapes

- **Rectangle**, with its corners rounded by `corner`. The default.
- **Chamfered**: corners cut at 45°, as many modules are.
- **Round**: a disc, for sensor rings and LED boards. Its posts stand on a circle.
- **Card**: 22 mm across in real terms, with fingers at one end and a half-round notch at the other for the screw.
- **Notched**: once the parent is placed, the rectangle is cut back round the parent's tall parts at its footprint's edge (connectors and jacks on a shared edge), as shields are cut round the main board's sockets. Each part's courtyard, grown by 1 mm, is cut from the outline where it reaches less than a third into the deck. A part reaching deeper is barred as usual.
- Castellations are cut into the outline of any shape whose link is castellated.

A shape that is not a rectangle keeps everything inside it in three ways:
- Cells outside the outline get weight 0 and zone bare.
- An **outline keep** (everything outside the outline, grown by the edge clearance, with a `hits()` test like `ArtKeep`) goes into `place()`'s occupancy grid and blocks `route()`'s grid.
- The pour and the silkscreen are already cut by the masks of the real outline (`M.board`, `M.inner`).

## What may stand under a deck

Each deck adds a hard-edged mask over its footprint on its parent. It is built in board mm, so `MaskField` needs to take board-mm rectangles as well as picture shapes. Zoning, placement and the rules read it where they already read masks:

- **Blocks**: the power block is barred under a deck (block mix −1). The processor block is barred too where the gap is under 6 mm. A mask or pin asking for either there loses to the deck, and the deck's report says so.
- **Heat sinks** are off under a deck and within 3 mm of it.
- **Rules** take out, at chance 0, the types that must not stand under it: connectors and pin headers (except its own link), switches, pots and encoders, displays, LEDs, sensors, buzzers, battery holders (a coin cell may stand under), radio modules, test loops (flat test points may), power packages, and the exotic tubes, lamps, relays, tuning capacitors and wafer switches. A filler site whose part is ruled out takes a likelier type in its place, as rules already do.
- **Headroom** is one new value the field carries: the gap less 1 mm, in real mm. `fits()` ([place.ts:403](../src/place.ts#L403)) refuses a courtyard over a deck's footprint whose part stands taller than that. The fillers then take the next size down or another type, as with a rule's size limit.
- The fillers' tuning adds only chip passives and SOT-23s, which fit under any deck except a castellated one. Under a castellated deck nothing is placed or routed.

## The layout step by step

1. **Resolve the stack**: from `decks`, or from the Auto settings, each deck's function, link, gap, thickness and shape. The stack's height is then known before anything is laid out.
2. **Size the board**: `boardSize()` ([board.ts:160](../src/board.ts#L160)) keeps room above the main board for the tallest chain of decks plus half the headroom of their parts. That is Σ(gap + thickness) + `HEADROOM`/2, scaled by Component height. The main board comes out a little smaller with stacking on, so the top deck never leaves the drawing area. Past the edge, each deck's site must keep it and its parts' headroom inside the drawing area instead.
3. **Read the picture**: unchanged.
4. **A provisional plan**: the main board zoned as today, which says what the picture asks for everywhere. Choosing sites reads it, then it is dropped.
5. **Choose each deck's site**, in Auto mode or where Custom leaves size or place to the layout. Decks are sited lowest first, each from its own stream (`DECK_SALT`).
   - **Candidates**: sizes from the function's range round Deck size, both ways round, middles on the parent's 1.27 mm grid about every sixteenth of its length.
   - **Hard limits**: inside the parent, 3 mm from its other decks, clear of pins, board art and asked blocks, inside the drawing area, and picture under at least half of its top.
   - **Score**:
     - *Function fit*: what the picture asks for on the ground its top will cover on the sheet. That is the provisional plan's zones, sampled where the deck's cells project through the main board's plane. A processor module wants processor and logic ground, a front panel lighter, busy ground.
     - *Edges*: the target's edge strength along its projected outline. A deck's edge and its shadow draw a strong line, which should fall on one of the picture's.
     - *What it hides*: a cost for covering what can't go under it, such as power blocks, or processor blocks under a small gap. A processor module over its parent's processor block scores well instead: the processor moves up.
     - *Where its function stands*: edges for radio, connectors and sensors; the middle for front panels and general decks; beside the processor for memory.
     - A little jitter from the deck's stream, so another seed gives another stack.
   - Auto keeps a deck only if its best site scores better than a threshold, so a picture with little room gets fewer decks than Most decks. Functions are drawn from Functions, weighted by how well each fits its best site and by the board type. Each is used at most once, except General and Sensors.
6. **Links and posts**, on each deck's footprint and on both boards' grids.
7. **The cover map**, and each board's target from it.
8. **Lay out the main board** with its target and its decks' masks.
   - Plan.
   - Place: holes and fiducials, then the posts' holes and the links' lower halves as pinned parts, then everything as today, under the decks' rules.
   - Route, then silkscreen.
   - The drawings the fillers' tuning measures include the decks' slabs, which are known by now, so the tone beside a deck is measured with its shadow.
9. **Lay out each deck**, lowest first, with `layout()` as it is.
   - Its camera, its target and its settings: the drawing's, then its function's, then its own. Its masks: the drawing's masks through its own picture map, plus its children's built-in masks.
   - Place: its posts' holes, its link's half, its anchors, then the ordinary passes. Its posts replace corner holes. It gets two fiducials when it is surface-mount and 30 mm across or more.
   - Route, then silkscreen, with designators of its own.
10. **Tune the pour across the stack**: the three tuning passes draw the whole stack and retune each board's plan from its own target. So `layout()` splits into laying out, run per board, and tuning, run once on the whole stack.

**Determinism.** New salts, unused today: `DECK_SALT` 7451 (Auto's count, functions and site jitter), `LINK_SALT` 7457 (where and how the link runs), 7459 for each deck's seed, `hash(seed, deck, 7459)` unless the deck has a seed of its own, and `POST_SALT` 7487 (the posts' and screws' looks). With stacking off nothing draws from them.

**Stability.** Outside the decks' footprints, the main board keeps its layout. It moves only where board-wide limits are recounted: the few parts a board carries only so many of, and the processor and power blocks' shares.

## Routing across the stack

- Each board is routed on its own. No net or via crosses between boards in the drawing.
- The link is a connector to the router's *who talks to whom*: on each board it talks to that board's main processor. Where the processor stands on a deck above, as with a processor module, the link stands in as the carrier's hub, so the carrier's buses run to it.
- Its supply pins join the supply rails. Its signal pins fan out as any connector's do, and a mezzanine's fine pitch fans out to staggered dog-bone vias, as now.
- Nothing is routed under a castellated deck. Under other decks traces and vias are allowed: they are hidden, except in the strip seen through the gap.
- Each deck's posts are holes to the router on both boards.

## Drawing the stack

`render()` ([render.ts](../src/render.ts)) keeps its pass order: masks before anything reads them, every face before `finishDepth()`, every line after it. What changes:

1. `Paper` gets a settable camera, `paper.use(cam, draw)`. Every deck camera has the same drawing area, so the paper's grid stays the same.
2. **Solids of every board**, each remembering its camera:
   - the main board's slab, sides only, as now;
   - each deck's slab, top face too, so a deck hides what is under and behind it;
   - parts, built with their own board's camera;
   - links and posts, built with their parent's camera.
3. Every face into the depth buffer, then `finishDepth()` once.
4. **For each board, lowest first**, the masks are cleared and filled again with its camera: board, inner, copper, clearance, shadow and footprints.
   - Shadows: its parts' casts. Each child deck casts its outline from its parent's face up to its own top, so the ground under a deck is shaded as well as its cast shadow, as the space under a board is dark.
   - Then its surface: pour, traces, pads, art, silkscreen, designators, title.
5. **The lines of every solid**, each with its camera.
6. Preserved space trims everything once. Then every board's edge and holes are drawn, so every board stands whole.
7. Humanize and the margin are unchanged. Counts sum over boards.

Not in the first version: a parent's parts taller than a deck shading the deck, and a deck's parts' shadows falling off its edge onto the parent. Those shadows are cut at the deck's edge.

**New models**, each gated by a rule in [lod.md](lod.md):
- The link's halves: a socket strip with the plug's spacer, bare legs in the gap (`LOD.pin`), the mezzanine block, and a card socket.
- Pin tips on the deck. Card fingers are pads.
- Posts: a hexagonal standoff with shaded sides, and a screw head with a slot or cross from `packageStyle()`, under a new `LOD.screw`.
- Castellations: a half-hole in the outline with a solder fillet, under a new `LOD.castellation`.

## Masks, pins, art and the title

- Pins land on the board the cover map gives under them, in that board's frame, through its camera's `ground()`. Block pins and edge pins work the same way: an edge pin over a deck puts its connector on that deck's nearest edge.
- Masks act on each board through that board's own picture map: picture to sheet, then sheet to the board's plane. Both steps are affine, as today.
- A mask's re-roll seed re-rolls the parts of every board in its area.
- Board art stays on the main board in this plan. Auto sites keep off it.
- Each deck letters a short name after the board's name (CPU, RF, PANEL, PSU, I/O, SENSE, MEM) and the revision, where they fit; small decks go without. Manual title placement is the main board's.
- The parent's silkscreen outlines each deck's footprint, as carriers print a module's outline. It is mostly hidden, but shows through the gap and round castellations.

## Interface

- A new section, **Stacked boards**, after Components; the numbers of the sections after it move up one. Its first control is Stacking: Off, Auto or Custom.
- **Auto**: Most decks, Arrangement (Tower, Side by side, Either), Deck size, Functions as switches (as Standard components are), Link, Gap, and Make editable.
- **Custom**: a list of deck cards, as the mask list is. Each card has:
  - Function, Stands on, Shape and Size (length and width, or Auto);
  - Place: Auto, Middle, a corner, an edge, or x and y;
  - Link, Gap, Posts and Thickness;
  - Components on this deck, Settings on this deck (the mask fields) and Seed;
  - an Off switch and Delete.
- **Reports**: a card shows what became of its deck. That covers a deck that found no room, a size that was clamped, parts made smaller or left out under it, and a mask's block that lost to it, as pins show their outcomes.
- The **Plan view** draws each deck's plan at its height over the main board's. The worker sends each deck's plan and projection.
- Later: dragging and resizing a deck on the stage in Custom mode, as masks are edited.
- Randomize leaves stacking alone.

## Testing and measuring

- With stacking off, every golden stays identical. Each phase checks this first.
- `test/support/board-rules.ts` runs the board rules on every deck's board too.
- A new `test/unit/stack.test.ts` covers Auto towers and side by side, every function, link and shape, the board's edge on and off, and a mask and pins over a deck. It checks that:
  - every deck stands inside its parent, and decks on one parent stay 3 mm apart;
  - nothing under a deck is taller than the gap less 1 mm, hot or one of the barred types;
  - each post's holes coincide on both boards, and so do the link's pins;
  - designators are unique on each board;
  - the stack stays inside the drawing area;
  - the same settings give the same stack, and another seed another;
  - a pin over a deck lands on the deck.
- Camera: `cam.deck(ox, oy, z)` projects a point as `cam` projects it moved by (ox, oy, z), and `ground()` goes back.
- Two new goldens: a tower on the astronaut with the whole board in view, and a processor module beside a radio module on the landscape past the edge.
- Labs: `npm run draw -- --json '{"stacking":"auto"}'` on the four lab pictures, with a plan per board, close-ups of the gap, and the squint view. Measure likeness and layout time against the same boards without decks. Aim for likeness within 2 points, and layout time no more than 60% longer with two decks.
- Calibration needs nothing new: it draws plain boards without decks.

## Implementation order

### Phase 0: groundwork, with nothing to see ✅

`cam.deck()`; `paper.use()`; `Board.decks`; `render()` looping over boards and their cameras; `layout()` split into laying out and tuning. No settings yet. Acceptance: every golden identical, `npm run build` and `npm test` pass.

### Phase 1: one deck, a shield ✅

Custom mode with a single General deck of rectangle shape, on headers and posts. This phase covers the cover map and each board's target, `boardSize()`'s headroom for the stack, the deck's built-in mask on its parent with the headroom test in `fits()`, laying out a deck with `layout()`, posts, the `link` and `link-top` kinds and their models, shadows under the deck, the stacking settings with validation, links and labels, a minimal Stacked boards section, the stack's tests and one golden. This is the slice that proves the design: if likeness or plausibility suffer here, the plan changes before the rest is built.

### Phase 2: functions and Auto ✅

The eight functions: settings over the drawing's, the types they carry, anchors as built-in pins, and what they take from below. Then Auto: provisional plan, candidate sites, score, count and arrangement; several decks; towers; Make editable; board types with stacking; reports in the cards.

### Phase 3: links and shapes ✅

Stacking headers, mezzanine, castellated, edge card; chamfered, round, card and notched shapes; the outline keep; castellations and their fillets; `LOD.screw` and `LOD.castellation`.

### Phase 4: the rest of the layout and the interface ✅

The link as a connector and a hub to the router; deck names; the footprint outline on the parent's silkscreen; pins and masks acting on decks through the cover map; the Plan view per deck; docs.

All of it is done:
- A deck's link halves are nodes of the router's tree, with long lines to the main processor. On a board with no processor of 40 pins or more, as under a processor module, the link is the main hub.
- Pins and block pins dropped where a deck shows move onto it, through its camera (`pinOnDeck()`); an edge pin goes to the deck's nearest edge. Their outcomes are reported on the main board.
- Each deck has a `MaskField` of its own (`Deck.field`), mapped from its top face to the sheet to the picture, mixing from the deck's settings. Placement, routing, tuning and drawing read it.
- The Plan view and the draw lab's plan draw each deck's plan at its height, over the ground it covers.

### Phase 5: later ☐

- Shadows between boards: tall parent parts onto a deck, deck parts off its edge.
- Ribbon and flat-flex cables between decks.
- Decks overhanging their parent, and upright cards.
- Board art on a deck.
- Caching each board's layout on its own, so changing one deck lays out only it and the decks above it.
- A `Paper` over just a deck's box for the fillers' tuning.

## What was built

Where the build differs from the plan above:

- **The ground under a deck** is a list of rectangles (`Under` in `src/stack.ts`), each with its headroom, that placement checks. It is not a built-in mask in the `MaskField`. A castellated deck's headroom is −1, so nothing but its pads stands under it.
- **Castellations** are drawn as models: fillets on the parent's pads (`castle`) and half-holes on the deck (`castle-top`). They are not cut into the deck's outline.
- **The card socket** is as tall as the gap, so the card stands in it, and the card's fingers are pads only.
- **Sizes.** Deck size runs through each function's share of its parent, then clamps the length to the function's range in mm, so a deck stays plausible on a large board.
- **Past the edge**, decks are sized and sited within the part of the main board the drawing shows (`siteFrame()`), not within the whole board.
- **Shaped decks** keep only the ground cut away from their outline (`outlineKeep()`), so edge connectors still reach a notched deck's edge.
- **Posts.** A deck on another reuses its parent's posts where they line up (`sharedPosts()`), and round decks put them across the diameter along the link.
- **Headers.** A General deck stands on pin headers; only a deck that carries another takes stacking headers.
- **Board types.** Dev board has a shield, Retro computer a memory card, Phone a processor and a radio module, Synth module a front panel, and two new types stand on stacks: Module carrier and Nixie clock.
- **Siting counts shade.** The site score also charges for the shadow a deck casts past its footprint where the picture is light. It uses the reference sun the layout measures with, so the sun never moves a deck.
- **Measured** with the draw lab at its presets, stacking off against Auto (runs `stack-off` and `stack-auto2`):

  | Picture | Likeness off → Auto | Layout time off → Auto |
  | --- | --- | --- |
  | astronaut | 40.6 → 42.0 | 1.8 → 3.7 s (+101%) |
  | lines-wallpaper | 56.2 → 51.7 | 1.9 → 2.4 s (+29%) |
  | logo | 20.0 → 18.6 | 0.7 → 1.3 s (+84%) |
  | typographic-art | 21.4 → 14.2 | 0.6 → 1.6 s (+152%) |

  Likeness stays within 2 points on two pictures and falls on the two line pictures. Making room for the stack changes the main board itself (typographic-art goes from 100 × 80 to 100 × 86 mm), so part of the fall is a different layout, not the decks. Layout time is over the 60% aim on three pictures. The remedies in phase 5 (caching each board's layout, and a `Paper` over just a deck's box for tuning) are the next step.

## Risks and open questions

- **Likeness.** A deck draws a hard outline and casts a large shadow. With the sun at 42°, a deck whose top stands 12.6 mm up casts a shadow reaching 14 mm. The site score and tuning should absorb this, but it needs measuring in phase 1.
- **A smaller main board.** With its edge in view, reserving the whole stack's height shrinks the board even when the decks stand near its front. The alternative is to reserve only for decks near the far edge, which means sizing the board after choosing sites and settling it in one more round.
- **Layout time.** Each deck is laid out in full, and each tuning drawing of the fillers allocates a whole sheet's `Paper`. Measure it; phase 5 has the remedies.
- **Hidden ground.** It is bare by default and only the strip through the gap shows. At low tilts that strip is wide, and what shows there has to hold up.
- **Designators.** They restart on each board, as on real stacks, so the plot shows R1 more than once.

## Docs to update as each phase lands

[board-rules.md](board-rules.md) (a section on stacks), [architecture.md](architecture.md) (the pipeline), [coordinates.md](coordinates.md) (deck frames and the deck camera), [render-pipeline.md](render-pipeline.md) (pass order), [lod.md](lod.md) (the new rules), [ui.md](ui.md), [extending.md](extending.md) (a new function and a new link), [testing.md](testing.md), and the README.
