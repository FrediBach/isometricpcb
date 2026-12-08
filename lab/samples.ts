/** Print-size samples of complete assemblies, with the same footprints and router as the worker. */
import { boardOutline, type Board, type Part, type Pad, type Plan } from '@/board';
import { Camera } from '@/camera';
import { readImage } from '@/image-read';
import { DEFAULT_SETTINGS } from '@/settings';
import { addPart } from '@/place';
import { bindRecipe, bufferedBus, bus, crossing, localRecipes, type Recipe } from '@/recipes';
import { render } from '@/render';
import { route } from '@/route';
import { planDrawing } from '@/panels';
import { silkscreen } from '@/silk';
import { drawnTone } from '@/tune';
import { paint } from './png';

/** Each print sample has a route to follow as well as the package outlines. */
export const samples = () => [...localRecipes(), bus(4, 24, 8), bufferedBus(4, 24, 8), crossing(12)];

/** Lay out one recipe without background parts. */
export function sampleBoard(recipe: Recipe, zoom: number) {
  const set = { ...DEFAULT_SETTINGS, bearing: 0, tilt: 70, zoom, penWidth: 0.35, marginalia: false, frame: false, pour: false };
  const cam = new Camera(set);
  const pic = { id: 'sample-grey', name: recipe.name, w: 2, h: 2, rgba: new Uint8ClampedArray(16).fill(255) };
  const target = readImage(pic, set, cam.rect);
  const hw = 40,
    hh = 32;
  const plan: Plan = {
    x0: -hw,
    y0: -hh,
    cell: 2,
    W: 40,
    H: 32,
    zone: new Uint8Array(1280),
    fill: new Float32Array(1280),
    tone: new Float32Array(1280),
    weight: new Float32Array(1280).fill(1),
    pour: new Float32Array(1280),
  };
  const parts: Part[] = [],
    pads: Pad[] = [];
  for (const s of recipe.sites) {
    const p = addPart(parts, pads, s, s.x, s.y, s.rot, 1, 0.65);
    p.ref = String(parts.length);
  }
  const assemblies = [bindRecipe(recipe, recipe.wires, parts, pads, 0, 0)];
  const copper = route(hw, hh, parts, pads, [], plan, set, undefined, assemblies);
  const board: Board = {
    hw,
    hh,
    r: 0,
    thickness: 1.6,
    edge: false,
    outline: boardOutline(hw, hh, 0),
    plan,
    parts,
    pads,
    assemblies,
    ...copper,
    holes: [],
    fiducials: [],
    pour: [],
    ...silkscreen(hw, hh, parts, plan, '', 1, zoom, false),
  };
  board.text = [];
  return { cam, set, target, board };
}

/** Render the layout at its physical scale and measure its tone inside the projected assembly. */
export function drawSample(recipe: Recipe, zoom: number) {
  const scene = sampleBoard(recipe, zoom);
  const { cam, set, target } = scene;
  const drawing = render(scene);
  const { svg } = planDrawing(drawing.pens, set, cam.layout);
  const occupied = drawing.pens.flat().filter((l) => l.length > 2);
  const xs = occupied.flatMap((l) => l.filter((_, i) => i % 2 === 0)),
    ys = occupied.flatMap((l) => l.filter((_, i) => i % 2 === 1));
  const rect: [number, number, number, number] = [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1];
  const sheet = paint(drawing.pens, set.pens, set.penWidth, 8, rect);
  const tone = drawnTone(drawing.pens, target, set);
  let sum = 0,
    n = 0;
  for (let k = 0; k < tone.length; k++) {
    const x = target.x0 + ((k % target.W) + 0.5) * target.cell,
      y = target.y0 + (Math.floor(k / target.W) + 0.5) * target.cell;
    if (x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]) {
      sum += tone[k];
      n++;
    }
  }
  return { svg, sheet, tone: sum / n };
}
