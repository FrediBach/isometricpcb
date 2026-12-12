# Documentation

- [architecture.md](architecture.md): the two threads, the pipeline, the module map and the principles behind the code.
- [coordinates.md](coordinates.md): board millimetres, the sheet, the camera and determinism. Read before touching geometry.
- [board-rules.md](board-rules.md): the rules that keep a board plausible: zones, placement, routing, pour, silkscreen.
- [likeness.md](likeness.md): how the picture is read, zoned, calibrated and tuned, and how likeness is scored.
- [render-pipeline.md](render-pipeline.md): the passes of one drawing, solids, shading and hidden lines.
- [lod.md](lod.md): level of detail, one rule per kind of thing.
- [testing.md](testing.md): unit tests, golden drawings and the labs.
- [extending.md](extending.md): recipes for a new kind of part, a new setting and a new zone.
- [ui.md](ui.md): the panel, the preview and its views, the plot dialog.

## Design plans

- [Making the picture out of circuits](circuit-art-plan.md) proposes connected component groups, image-guided placement and routing, and a smaller role for ground hatching.

- [Routing realism](routing-plan.md) lists changes that make the copper read as a real board's: pad exits, fan-outs, supply rails, circuit motifs, buses and layer hops.

- [Routing through ground-plane areas](routing-and-pour-plan.md) measures where hatch dominates, records a first round of connected routes through those areas and plans a second from its diagnostics.

- [Circuit-art review](circuit-art-review.md) records the preview controls, reproducible drawings and release measurements.

- [Stacked boards](stacking-plan.md) plans, and records the build of, optional decks: smaller boards standing on the main board or on each other, each with a function, joined by headers, mezzanine connectors, castellations or an edge card, with rules for what may stand under them.
