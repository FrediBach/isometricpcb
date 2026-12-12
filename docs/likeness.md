# Likeness

How a picture shapes the board, and how close the drawing comes to it.

## Reading the picture

`readImage()` (`src/image-read.ts`) samples the picture onto a 0.5 mm grid over the drawing area in OKLab, in linear light. With the board's edge in view the picture lies **on the board** in perspective (`onBoard()` in `src/scene.ts`): each sheet cell is traced back to the board's top face and then into the picture, whose top lies along the board's far edge, so the turned, foreshortened board carries all of it, like a print lying on a table. Cells off the board have no picture. Without the edge, the picture lies flat on the sheet, cropped (**Fill area**) or whole (**Fit whole image**).

Auto levels, Contrast and Brightness map its lightness into **tone**, 0 (the darkest a believable board gets: the linework pen at 55% coverage) to 1 (bare paper). The layout reads the tone with the reference pens on white paper, so pens never move a part. The same pass finds edges (Canny), which way contours run and how clearly (the structure tensor), and thin lines (the Hessian).

## Zoning

`planBoard()` (`src/zones.ts`) gives each cell a zone and a fill.

- Each zone's **material** (`src/materials.ts`) is the tone it lays down at its emptiest and fullest, by zoom. A cell's tone outside a zone's range costs the square of the miss (in units of 0.07). Where the picture is darker than the darkest any zone reaches, no zone can match it: a zone within `SHADOW` (0.25) of that darkest, scaled by how far towards black the picture is, counts as reaching it, so structure decides there.
- **Structure** decides between zones that match equally: clear oriented lines favour routing, busy texture (edges) favours passives and logic, fine texture (edges on more than 5% of a cell's points, counted on a 5 × 5 grid, and wholly fine from 15%) passives over logic, broad even areas the pour, and broad even *dark* areas the processor (darkest) and power (the shades round it) blocks.
- A small prior favours the simpler zones where the picture doesn't decide.
- Eight passes of iterated conditional modes add a cost for each neighbour of another zone, scaled by (1.15 − Likeness) and Block size. The Block mix dials take a block's cost down or up before that, and bar it at −1. Processor and power blocks are then held to their share of the board, the patches that suit them least going to their next best zone, and patches too small for their zone are merged ([board-rules.md](board-rules.md#zones)).
- **Fill** is where the cell's tone lies in its zone's range: 0 at the light end, 1 at the dark end. Placement reads it to decide how full a spot is and how dark package tops are hatched.

## Calibration

`npm run calibrate` (`lab/calibrate.mjs`) draws boards that are all one zone at fill 0 and at fill 1, at zooms 1 to 9, with two seeds each, and measures the tone over the middle of the board as seen from afar (linear light averaged, then OKLab). `--write` puts the table into `src/materials.ts`; zoning interpolates it on a log scale of zoom. Recalibrate when a change alters what a zone lays down.

## Tuning

The calibrated tone is what a block lays down on average; where it stands, beside its neighbours, it lays down more or less. `src/tune.ts` closes the gap with the **ground pour**, the board's finest tone, without moving a part:

1. draw the board (without margin, humanize or preserved space),
2. measure its tone over the target's grid, blurred to 2.5 mm,
3. move each plan cell's pour (0 to 2; the planes break it into weights at 0.25, 0.75 and 1.5, see [board-rules.md](board-rules.md#ground-pour)) by the miss over about 0.45 tone per unit of pour, more at higher Likeness,
4. even the pour out among neighbours of the same zone.

`boardScene()` runs three passes. Parts stay where they are, so the board converges without jumping, and the pour fills in exactly where the parts left the drawing too light.

Before routing, placement tunes with parts (`tuneFillers()` in `src/place.ts`): two passes draw the placed parts and the circuits' copper in the reference pens and layers, without pour, and compare the tone with the picture blurred the same way. Lone fillers go where the drawing is more than 0.12 darker, the more surely the more it missed; small parts are added, on the grid, where it is more than 0.12 lighter and the pour is off, up to a share of those spots that grows with Likeness. Routing darkens the board later, so only a clear miss counts. Where the pour is on, the pour's tuning closes the rest.

## Image hatching

`ImageHatching` (`src/image-hatching.ts`) spaces package-top, shaded-side and shadow hatching by the picture's tone where it lands on the sheet: closer where it is dark, sparser where light, according to **Image-driven hatching**.

## Preserved space

`ImageSpace` (`src/image-space.ts`) clips every stroke out of transparent parts of the picture, and with a lower Highlight cutoff out of its lightest parts too. The board's edge and holes are drawn after the clipping, so the board always stands whole.

## Scoring

`likeness()` (`src/image-tone.ts`) compares the drawing's pen coverage, mixed into colour on the paper, with the target, both blurred to arm's length (1.2 mm) and across the room (3 mm): 1 − mean ΔE in OKLab over the ΔE of blank paper (chroma weighted by **Colour matching**), and the structural similarity of lightness. 0 is no better than blank paper. The stats footer shows it out of 100; the draw lab prints it for each picture.

## The draw lab

`npm run draw` (`lab/draw.mjs`, `lab/lab.ts`) draws boards from `lab/images` (or `--dir`) with `--set key=value,…` and writes to `lab/out/<name>/`:

- `<image>.svg` and `<image>.png`, the sheet at true pen width,
- `<image>-close-<n>.png`, close-ups (`--closeups x,y,width;…` in sheet mm),
- `<image>-plan.png`, the picture's tone beside the board's plan (zones coloured as in the app's Plan view, deeper for fuller),
- `<image>-squint.png`, the picture's tone beside the drawing's, both blurred to 3 mm,

The lab repeats the render with `-no-pour` and `-structure` suffixes on the same layout. Each view has a JSON file with absolute plot costs, likeness, layout time, render time and ink by feature. Either `--routing-report` or `--circuits` also exports the placed assemblies and their connections by reference designator and terminal number. [Review commands](circuit-art-review.md)
