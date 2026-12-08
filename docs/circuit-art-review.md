# Circuit-art preview

Open the app at `/?circuits=1` to draw with connected assemblies. In Plan, the lines show required top-side connections. The legend counts complete groups, pad pairs and paired-via transitions. Ground pour switches the finishing layer on the cached board. The ordinary app URL still selects the established generator while print spacing is under review.

## Reproducing the comparison

The offline inputs are `lab/images/typographic-art.png` and `lab/images/lines-wallpaper.png`. Both use landscape A3, a 0.35 mm pen, 0° bearing, 70° tilt and a neutral board title. The lab sets the lettering to 4.55:1 and the wallpaper to 1:1. They are reconstructions of the two examples in the plan.

```sh
npm run draw -- --circuits --name circuit-after --images typographic-art,lines-wallpaper,logo,astronaut
npm run draw -- --circuits --name circuit-seed-2 --set seed=2 --images typographic-art,lines-wallpaper
npm run draw -- --circuits --name circuit-seed-3 --set seed=3 --images typographic-art,lines-wallpaper
npm run draw -- --circuits --name circuit-mono --set mono=true --images lines-wallpaper
npm run draw -- --name circuit-samples --samples
npm run calibrate -- --circuits --write
```

Each review lays out the picture once. The full, pour-hidden and unshaded views have matching crops and 3 mm squints. The connection JSON identifies the terminal number and designator at each end of a required trace. A bridge entry gives both via centres in board millimetres. The unresolved list covers attempted optional pad pairs. A rejected assembly leaves no parts or copper behind. The sample run exports each recipe at both print scales and measures tone across its projected bounds. The calibration command measures the underlying zones at seven zooms with finishing pour hidden.

## Measured drawings

Seed 1 with Classic pens. The before run used the generator from the repository revision preceding this implementation, including its original material table. Ink lengths below are per feature.

| Drawing | Full likeness, before → preview | Pour-hidden likeness, before → preview | Pour, before → preview | Traces, before → preview | Complete groups | Required pad connections |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Typographic Art | 66.5 → 45.4 | 3.8 → 32.6 | 40.89 → 8.87 m | 0.44 → 3.61 m | 38 | 47 |
| Lines Wallpaper | 62.9 → 58.9 | 54.7 → 51.8 | 8.42 → 5.38 m | 4.49 → 7.07 m | 214 | 388 |
| Transparent logo | 25.0 → 26.7 | 8.1 → 22.0 | 2.00 → 0.53 m | 0.03 → 0.17 m | 29 | 31 |
| Astronaut | 51.7 → 48.9 | 31.6 → 43.5 | 10.93 → 3.06 m | 1.89 → 4.03 m | 159 | 199 |

| Drawing | Full pen lifts, before → preview | Full ink, before → preview | Estimated plotting minutes, before → preview | Layout seconds, before → preview |
| --- | ---: | ---: | ---: | ---: |
| Typographic Art | 3,370 → 6,830 | 51.5 → 37.7 m | 41 → 54 | 1.3 → 1.8 |
| Lines Wallpaper | 21,612 → 19,493 | 69.4 → 57.2 m | 145 → 129 | 2.0 → 2.2 |
| Transparent logo | 1,063 → 1,492 | 8.1 → 8.0 m | 10 → 12 | 1.0 → 1.3 |
| Astronaut | 7,490 → 8,915 | 38.3 → 36.5 m | 57 → 65 | 1.4 → 1.6 |

Layout times are single local measurements. On the largest single-sheet test, A2 at 1:1, the wallpaper board measured 382 × 382 mm and held 2,484 parts in about 3.9 seconds of layout time.

## Print review

In the pour-hidden squints for seeds 1, 2 and 3, the three letters and the openings in A and R are visible. Coverage of the R shoulder varies, particularly with seed 1. In the wallpaper close-ups, one bus continues across the intersection and the other ends at paired vias. Both diagonal runs also show in the single-pen rendering. The pale stripe separates the bus from the denser field. The four-lane sample can be followed between the pin banks through its two bends.

The logo falls three points short of its pour-hidden target. Its narrowest coloured strokes have room for individual stages and short connections, leaving gaps between groups. The astronaut clears both likeness targets. The remaining release check is an A3 print or plot at the intended pen width, especially the pin exits, via separation and letter openings. Screen crops do not measure ink spread on paper.
