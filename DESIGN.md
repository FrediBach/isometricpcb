# Design system

Floating Input takes its colours and markings from a printed circuit board. The drawing sits on its own paper, framed by deep green solder mask. A pale settings panel keeps long sessions and dense groups of controls easy to read.

The interface uses [shadcn/ui](https://ui.shadcn.com), Radix and Tailwind v4. Tokens live in [`src/index.css`](src/index.css). The project owns the [shared controls](src/components/ui).

## Principles

1. **Let the drawing lead.** A fine grid of drill points marks the work surface. Keep traces and pads in the interface clear of the artwork.
2. **Label controls like a silkscreen.** Use Inter for words and IBM Plex Mono for readings, coordinates, indices and small captions. The `readout` and `micro` utilities set these styles.
3. **Keep detail at the edges.** Use hairline rules, small radii (5px by default) and a single routed line beside each settings group.
4. **Make state legible in shape and colour.** A key’s empty ring fills when pressed. Selected positions in a switch have a solid background. Open sections have a filled number and an upturned chevron. Closed sections show a summary.
5. **Reserve gold for small details.** Use it for contacts, the product mark and the primary action on dark surfaces. On pale surfaces, green gives controls and focus marks stronger contrast.

## Tokens

Five colours define the interface. CSS `color-mix` supplies the lighter and darker shades.

| Primitive | Value | Use |
| --- | --- | --- |
| `--mask` | `#0d302b` | Dark toolbar, stage and base for text and rules |
| `--silk` | `#f4f7f4` | Panel background and light lettering |
| `--trace` | `#086f58` | Selected controls, readouts, focus and actions on light surfaces |
| `--contact` | `#efb965` | Gold details, focus and actions on dark surfaces |
| `--fault` | `#ad3e32` | Errors and destructive actions |

The `.dark` class remaps the same semantic tokens for the masthead, toolbar, plan legend and progress card. In particular, `--signal` changes from green to gold and `--live` changes from green to mint.

Paper and pens belong to the drawing. The backing for transparent SVGs and their snapshot thumbnails stays at `--paper` (`#f2f1eb`). A custom SVG background and the pen colours come from the drawing settings.

## Components

| Component | Use |
| --- | --- |
| `Slider` | Thin track with printed ticks and a round pad. Its centre turns gold on keyboard focus or while dragging. |
| `ToggleKey` | On/off key with an empty ring when off and a filled lamp when on |
| `Segmented` | Selector switch for exclusive options such as zoom or orientation |
| `Button` variant `signal` | Primary action such as Download SVG |
| `Select`, `Dialog`, `Collapsible` | Shared controls themed through tokens |

App patterns include `FoldingSection` (index number, title, folded summary and chevron), `FieldGroup` (a fold within a section), `SliderField` (label, mono readout, slider and note), `KeyGrid`, `Caption` and `Hint`. [Field components](src/components/fields.tsx)

Composed fields (the seed) put the input and its action key inside one frame instead of side by side. Below the last section, a hairline row says whether any setting differs from the defaults, with a Reset to defaults text button. It asks once (Cancel, or Reset in the error colour) and keeps the picture and any imported SVG. Generative art returns to Off.

Four headings organise the numbered sections in the order of making a drawing.

- **Source** starts with **Source image**, the only section open initially. The image well has the board’s proportions, or the drawing area’s when the board extends beyond it. Choose an image or the sample photograph. With an image loaded, the well shows its crop, dimensions and name. **Fill area** can crop the picture. **Fit whole image** keeps its edges in view. Dragging or the arrow keys move a crop. The question-mark key explains how the picture shapes the board. **Image adjustments** controls tone, likeness, image-driven hatching and blank areas.
- **Board layout** starts with **Board view** for the camera and board outline. **Components** covers placement, the seed and the choice of parts. The component lists fold with counts so a user can reach the rules without passing every switch. **Traces & copper** groups routing, trace geometry and ground pour.
- **Local edits** brings together **Image masks** for changes within a shape, **Placement pins** for specific parts and blocks, and **Board artwork** for illustrated notes and supplied SVGs. The generative art picker shows a grid of icons and a larger preview with the lettering. Auto shows the chosen design and Manual starts at its position. Each design has its own placement well over the faded picture, layer, size, rotation and stroke width. SVGs also have a fill switch.
- **Drawing & output** holds **Linework & light**, **Sheet layout** and **Pens**. Lettering sits with the silkscreen controls. Each output section starts with the choices that affect the controls below it, such as pen mode before palette.

Before the first drawing, a fitted single sheet shows a [small isometric board](src/components/empty-board.svg) and a prompt to choose an image. The illustration belongs to the interface and stays out of the exported SVG. The footer shows the current pens in plot order until the drawing has statistics.

On narrow screens the settings and drawing stack. A sticky bar jumps to **Preview** or returns to the last visible control used in **Settings**.

The toolbar has five lamp keys, **Image** (the picture laid on the board at half strength, in perspective), **Squint** (the preview blurred to its tone), **Plan**, **Rehearse** and **Snapshots**, and the stats footer a mono **Likeness** readout out of 100. Plan multiplies a colour for each block into the paper, so the ink still shows. Its legend is a dark card at the stage's lower left like the drawing progress card: a micro *Blocks* heading and a row per block (square swatch, name, mono share), each row's title saying what the block holds. The block colours are data, as the pen colours are, so they stand outside the five-colour palette: bare board off-white, the pour copper, routing amber, green passives, blue logic, violet processors and red power.

The title block at the top of the panel ([`src/components/title-block.tsx`](src/components/title-block.tsx)) records what is on the sheet: board, sheet, scale and pens. You can rename the board right there: it is lettered on the silkscreen and in the margin. A small pencil beside the name shows that it can be edited. Enter or leaving the field saves it, Escape cancels. A muted chevron beside the pen dots opens a palette menu that lists each palette's name with its five pens and a check against the current one. With one pen the dots are shown alone, with no menu.

The pen palette picker ([`src/components/palette-picker.tsx`](src/components/palette-picker.tsx)) shows each palette as a tiny test plot of a chip on a board: every pen does its own job in it (shadow hatching, copper traces, the silkscreen outline, the hatched package top, linework), with a strip of the five colours below. It is a single-choice group; editing any pen by hand makes the set "Custom" and nothing is selected. Palettes live in [`src/palettes.ts`](src/palettes.ts), in pen order, darkest pen last. Each one, like Newsprint, gives the copper and the package tops two colours that harmonise, and the shadows, silkscreen and linework quiet dark greys.

Below the pen list, a key strip makes new sets: **Harmonise** gives the unlocked pens new colours, built on a colour-wheel scheme turned to fit the locked pens, then scored for separation (≥ 0.19 in OKLab), a clearly darkest linework pen and gentle board sense (warm copper, green silkscreen, coloured package tops, dark shadows) ([`src/harmony.ts`](src/harmony.ts), colour maths by culori). Each pen row has a lock, and picking a colour by hand locks that pen. Undo steps back through recent sets, and Copy puts the set on the clipboard as a `PALETTES` line.

While a drawing is made, a progress card sits over the stage ([`src/components/drawing-progress.tsx`](src/components/drawing-progress.tsx)). It names the current step and shows a small isometric line icon for it, plotted the way the plotter would: pen down, lift, again. One signal-coloured element per icon is the live part (the pen, the route). Below it, a segmented scale shows the six steps. The card fades in only after 350 ms so quick redraws don't flash, and it is static under reduced motion. The steps are defined in [`src/app/stages.ts`](src/app/stages.ts) and reported by the worker.

The stats footer is a plot sheet: per-pen bars show each pen's share of plot time. They are coloured by pen and always labelled by pen name, so colour is never the only cue. Each pen's name is a key: choosing it shows that pen alone on the preview and dims the other rows; choosing it again shows every pen.

**Rehearse** plays the plot on the sheet before it starts. The drawing fades to a faint ghost of what is still to come, and the strokes are drawn over it in plot order, pen by pen and sheet by sheet, in their pen colours. Pen-up travel shows as faint signal-coloured lines under the ink, and the pen as a signal-coloured ring, filled while it is down, with a dashed line behind it while it travels. A light transport bar docks under the stage, above the stats footer: Back to the start and Play keys, a mono readout of the sheet, pen and stroke, and the clock against the total, then the scrubber. The scrubber is a strip coloured by pen in plot order, with a gap at each pen change and a taller mark where a new sheet starts, the part still to come veiled, a printed scale in minutes and a narrow playhead. A selector switch sets the speed (×10 to ×1,500; it starts at the slowest one that plays the plot in about a minute) and a **Travel** key hides the travel lines. With one pen chosen in the footer, the rehearsal plays that pen alone. While a pen plots over USB, the same layer follows the plotter: the play keys give way to a lit *Following the plotter* label, and the scrubber shows where the plot stands but cannot be moved.

**Snapshots** docks a filmstrip under the stage, like the rehearsal's transport bar. At its left, a micro *Snapshots* heading with a mono count out of 24, a **Keep** key and an **Import** text key; then the kept drawings, newest first, each a thumbnail on its paper with a mono caption of when it was kept and its likeness. With none kept, a line says what keeping is for. Choosing a thumbnail outlines it in ink and lays the kept drawing over the sheet, sheet millimetre on sheet millimetre, on paper of its own; choosing it again stops comparing. A selector switch sets how: **Wipe** shows the kept drawing left of a signal-coloured hairline with a round knob, dragged or moved with the arrow keys, and **Blink** shows the two in turn, 0.8 s each. Dark micro tags name each side (*Kept 19:34*, *Now*) in the sheet's top corners. Beside the strip, a hairline column reads *Kept … against now*: a mono table of likeness, ink, lifts and time, kept, now and the change, and the settings that differ in the panel's words, *before → after*. Below them **Restore** (one change that Undo steps back; off when nothing differs), **Export** and a **Remove** text key. Squint blurs the kept drawing too; Rehearse hides it.

**Pen Plot**, an outline button at the lower right of the stats footer, opens the plot dialog. While a plotter is connected, a lit signal lamp takes the place of its icon. The dialog has two modes in a selector switch, **Over USB** and **G-code file**, and lays out its work as numbered steps like the panel: Connect (with a live mono readout of the machine state and position), Paper and origin (a jog pad, pen up and down, Set origin here, Trace outline, and the plotter set-up), then Plot, pen by pen. A card names the next pen to put in, with its colour dot. While a pen plots, the card shows a signal-coloured progress bar with Pause and Stop, and a **Follow on the sheet** key that closes the dialog and turns on Rehearse. The pen table repeats the stats footer's columns, with a Plot or Again key per row; the next pen's key is the signal colour.

In **Pens**, **Assign pens by feature** lets each drawable feature keep its usual pens or use one of the five numbered pens. Turning it off preserves the assignments. **Reset assignments** clears them, and **One black pen** takes precedence. **Sheet layout** offers an **SVG background** colour for the preview and exported SVG. Drawing colours are user data, independent of the interface palette.

Below the title block, **Undo** and **Redo** step through drawing settings for this session. **Randomize** rolls the unlocked image adjustment, camera, component size and density, seed, copper, linework and lighting controls together. Each participating field has a lock beside it. Use **Lock all**, then unlock individual fields to vary only those values. Locks are local browser preferences and manual edits always work.
