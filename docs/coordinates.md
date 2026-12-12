# Coordinates, camera and determinism

| Space | Units | Axes | Where |
| --- | --- | --- | --- |
| Board | millimetres | x along the board, y across it (up), z up from its top face; origin at the board's centre | `Board`, `Plan`, parts, copper, silkscreen, all drawing code |
| Part frame | millimetres | `a` along the part, `b` across it | `footprints.ts`, `models.ts`, before turning onto the board |
| Sheet | millimetres | x right, **y down** | `Paper`, pens, SVG, the target |
| Depth | board mm | grows away from the viewer | depth buffer, visibility tests |
| Picture | pixels | x right, y down | `image-fit.ts`; the picture's top lies along the board's far (+y) edge |

The board's top face is z = 0 and its underside z = −1.6. Copper and silkscreen are drawn at z = 0, so parts standing in front of them hide them through the depth buffer like anything else.

## Camera

`Camera` (`src/camera.ts`) is orthographic. `bearing` turns the board under the view; `tilt` is the elevation of the view; `zoom` is sheet mm per board mm.

```ts
cam.sx(x, y)        // sheet x, mm
cam.sy(x, y, z)     // sheet y, mm (down)
cam.depth(x, y, z)  // larger = farther
cam.ground(sx, sy)  // sheet → point on the board's top face
cam.up              // board unit vector pointing up the sheet
cam.s               // sheet mm per board mm (the zoom)
cam.lod             // cam.s × Detail × 0.35 / pen width, for level of detail
cam.gap(mm)         // a hatch or texture spacing on paper, scaled by Detail and pen width
cam.tone(mm)        // a tone hatch spacing on paper, scaled by pen width only
cam.rect            // drawing area on the sheet, [x0, y0, x1, y1] mm
cam.region(h)       // board-plane bounding box that can show, with parts of height h in front
```

Ask `src/lod.ts` with a thing's size instead of comparing `cam.lod` with numbers ([lod.md](lod.md)). Use `cam.s` only to convert between board and sheet millimetres.

## Decks

A deck of a stack (`src/stack.ts`) is a `Board` in its own frame: centred on its own origin, its x and y along the main board's, its top face at z = 0. `Deck.x`, `Deck.y` place its middle in the main board's frame and `Deck.z` is its top face's height over the main board's, drawn mm (heights times `heightScale`). A deck standing on another is still placed in the main board's frame.

`cam.deck(ox, oy, z)` is the camera for such a frame: it projects a point as `cam` projects it moved by (ox, oy, z). The view is orthographic, so it only moves the sheet's centre and adds `d0` to depth, and `sx`, `sy`, `depth`, `ground` and `region` work in the deck's frame. All the boards share one depth buffer. `paper.use(cam, draw)` draws with another camera for a while; `levels()` gives every board of a stack with its camera. With a stack, the main camera is `lowered()` by half the stack's height, so the board and its tower stand in the middle of the drawing area.

## Turning parts

A part's `rot` turns it by quarter turns: `axes(rot)` gives the board vectors its own `a` and `b` become. Because parts only turn by quarter turns, their courtyards are axis-aligned rectangles on the board (`cx`, `cy` half extents), which is what the occupancy grid and the router rely on.

## Rings

Rings are flat `[x0, y0, x1, y1, …]`, counter-clockwise with y up. `ringArea()` is positive for counter-clockwise. Never call `.reverse()` on a flat ring: it swaps x and y. Hatching and masks fill even-odd, so holes need no particular winding.

## Panels

A drawing can be split over a set of sheets (`panelCols` × `panelRows`, `src/panels.ts`). The camera draws the whole wall at once; `trimToPanels()` cuts every stroke to each sheet's drawing area and each sheet gets its own frame and notes.

## Views

In `views` mode (`panelMode`) each sheet draws the same board on its own (`src/views.ts`). The board is laid out once, by a camera for a single sheet at the Drawing scale setting, whatever the tiles would be; the views only redraw it. A view (`views[i]`: `x`, `y` as fractions of the 1× drawing area from its left and top, and `zoom` as a multiple of the Drawing scale setting) gets a camera `zoom` times closer, built with `at`, the board point under (x, y) in the 1× drawing. `at` only moves `cx` and `cy`, so `sx`, `sy`, `ground`, `depth` and `groundDepth` stay consistent. Both cameras look the same way, so a view is the 1× sheet scaled about a point: `viewMap()` gives that map (k, dx, dy), `viewTarget()` moves and grows the target's grid by it without touching its cells, and the preview lays the image, plan and editors over the first sheet through it. Every view letters the title where the 1× drawing put it. Likeness is scored on the 1× drawing; when no view is that drawing it is drawn once more for this. The views hang in a row, so `planDrawing()`, `panelSvg()` and the plot dialog treat them as a row of sheets.

## Determinism

- Placement draws from `sequence(set.seed × k + c)` streams and `hash(x, y, set.seed, SALT)`. Each decision gets its own salt; grep before reusing one.
- A deck lays itself out with its own seed, or one drawn from the drawing's with `DECK_SEED_SALT`; Auto's choices use `DECK_SALT` and `LINK_SALT`, and posts `POST_SALT`.
- Never use `Math.random()` in drawing code. The UI may (Shuffle picks a new seed).
- The layout is a function of the picture and the `LAYOUT` settings only. Pens and the layers never move a part; Detail, pen width, the pour switch and the pour's shape retune the ground pour, since tuning measures the drawing they change, but place and route nothing differently.
