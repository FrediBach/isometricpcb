# Level of detail

A pen plotter can't draw anything smaller than a few pen widths: below that, lines close up into a blot, cost a pen lift each and spoil what is around them. So every drawn thing asks how big it will be on paper. A rule in `src/lod.ts` says how many millimetres (`mm`) a thing must span on paper before it is worth drawing; `m` is a typical one's size on the board.

```ts
shows(cam, LOD.lead, pitch)   // single leads, or a band per row
```

Sizes go through `cam.size()`: the zoom, then Detail on top (Detail 2 keeps things half as big), and a pen broader than 0.35 mm drops things sooner. Pass a stable hash as the fourth argument and things of a kind drop out one by one over a doubling of zoom rather than all at once. `finest(rule)` gives the least zoom a typical thing shows at.

| Rule | Typical size | On paper | What it governs |
| --- | --- | --- | --- |
| `part` | 1 mm | 1.1 mm | Any part: the longer side of its courtyard |
| `crease` | 0.8 mm | 0.9 mm | Folds between two visible sides of a body |
| `terminal` | 0.3 mm | 0.7 mm | The metal ends of chip resistors and capacitors |
| `lead` | 0.5 mm | 1.05 mm | Single gull-wing leads: their pitch |
| `pin` | 2.54 mm | 1.4 mm | Header pins standing up as posts rather than lines |
| `pinOne` | 0.6 mm | 0.9 mm | The pin-one dimple |
| `marking` | 1.2 mm | 2.2 mm | Markings on chips: their cap height as the view shortens it. A chip's lower lines drop out first |
| `fin` | 1.5 mm | 1.1 mm | Heat sink fins, and the knurls and threads of shafts and bushings: the gap between two |
| `vent` | 4 mm | 3 mm | The scored vent on a capacitor can |
| `trace` | 0.25 mm | 0.9 mm | Traces as two edges rather than one line |
| `pad` | 0.5 mm | 0.8 mm | Pads as outlines |
| `via` / `viaHole` | 0.6 / 0.3 mm | 0.9 / 0.75 mm | Vias, and their drill |
| `outline` | 1 mm | 1.6 mm | Silkscreen outlines round parts |
| `designator` | 0.8 mm | 1.7 mm | Reference designators |
| `fiducial` | 1 mm | 1.5 mm | Fiducial marks |
| `screw` | 5.5 mm | 2.2 mm | The slot or cross of a screw head on a deck's post: the head's diameter |
| `castellation` | 1.27 mm | 1.1 mm | A castellated deck's half-holes and solder fillets: their pitch |

Spacing follows the same idea: hatch and texture spacings go through `cam.gap()`, tone hatching (shadows, shaded sides) through `cam.tone()`. The router's grid (0.5 mm at 3:1) and the passive size placement uses (0402 from 5:1, 0603 from 2.2:1, else 0805) also open out at lower zooms, so a big board drawn small doesn't blot.
