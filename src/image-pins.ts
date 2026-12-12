/**
 * Pins: things placed by hand on the picture, which the board is then laid out round. A pinned
 * processor takes the free spot nearest its pin before the blocks are populated, a pinned USB
 * socket the stretch of edge nearest it, a pinned block the cells under its circle. Each is
 * firm where the board can give it room and is left out where it can't, and the drawing reports
 * which.
 *
 * Pins are kept in fractions of the picture's width and height, as masks are, so they stay on the
 * same part of the picture when the crop or the view moves. This module draws nothing: the
 * interface uses it too, to show and drag the pins over the preview.
 */
import type { Zone } from './board';
import type { ExoticTypeId } from './part-types';
import { apply, compose, type PictureMap } from './image-map';

/**
 * What a pin asks of the layout: a block under its circle (`zone`), a part near it (`part`), a
 * connector on the edge nearest it (`edge`), a mounting hole (`hole`), a change to the part under
 * it once the board is laid out (`change`: take it away, turn it or put another in its place), or
 * a seed of its own for the part under it (`seed`).
 */
export type PinStage = 'zone' | 'part' | 'edge' | 'hole' | 'change' | 'seed';

/** What a kind of pin makes and the stage that makes it. */
export type PinKind = {
  label: string;
  stage: PinStage;
  /** Block kinds: the block the cells under the circle become. */
  zone?: Zone;
  /** What the panel says it does. */
  note: string;
  /** Where to move a pin that could not find room. */
  hint?: string;
};

const PART_HINT = 'Try a spot with more room, or lower Part density there with an image mask.';
const EDGE_HINT = 'Try another stretch of the edge, clear of the mounting holes and other connectors.';
const BLOCK_HINT = 'The circle may be smaller than the block needs: make it larger.';
const CHANGE_HINT = 'Move the pin onto a part. Parts of a circuit drawn along a stroke can’t be changed.';

const kinds = {
  bareBoard: { label: 'Bare board', stage: 'zone', zone: 'bare', note: 'The board under the circle stays bare: solder mask with the odd trace passing.', hint: BLOCK_HINT },
  groundPour: { label: 'Ground pour', stage: 'zone', zone: 'pour', note: 'Hatched copper stitched with vias under the circle, with small parts scattered through it.', hint: BLOCK_HINT },
  routing: { label: 'Routing', stage: 'zone', zone: 'traces', note: 'Buses of parallel traces between rows of vias under the circle.', hint: BLOCK_HINT },
  passives: { label: 'Passives', stage: 'zone', zone: 'passives', note: 'Rows of chip resistors and capacitors under the circle.', hint: BLOCK_HINT },
  logic: { label: 'Logic', stage: 'zone', zone: 'logic', note: 'Small chips in rows under the circle, each with its decoupling capacitor.', hint: BLOCK_HINT },
  processorBlock: { label: 'Processor block', stage: 'zone', zone: 'core', note: 'A processor block under the circle: a large chip ringed by decoupling. It needs about 15 × 15 mm of board.', hint: BLOCK_HINT },
  powerBlock: { label: 'Power block', stage: 'zone', zone: 'power', note: 'A power block under the circle: regulators, inductors and bulk capacitors. It needs about 10 × 10 mm of board.', hint: BLOCK_HINT },

  processor: { label: 'Processor', stage: 'part', note: 'The largest processor that fits near the pin, from a QFN to a BGA, with a capacitor by each side and its crystal close by.', hint: PART_HINT },
  logicChip: { label: 'Logic chip', stage: 'part', note: 'A small-outline chip with its decoupling capacitor, or a DIP on through-hole boards.', hint: PART_HINT },
  zif: { label: 'ZIF socket', stage: 'part', note: 'A zero-insertion-force socket: a 40-pin DIP locked in under its lever, or an empty socket with its lever up.', hint: PART_HINT },
  radio: { label: 'Radio module', stage: 'part', note: 'A shielded radio module with its printed antenna.', hint: PART_HINT },
  switcher: { label: 'Switching regulator', stage: 'part', note: 'An inductor with its regulator chip, Schottky diode and capacitors.', hint: PART_HINT },
  linear: { label: 'Regulator on a heat sink', stage: 'part', note: 'A TO-220 regulator standing on a finned heat sink, with its capacitors.', hint: PART_HINT },
  electrolytic: { label: 'Electrolytic capacitor', stage: 'part', note: 'A can on surface-mount boards, a radial one on through-hole boards.', hint: PART_HINT },
  toroid: { label: 'Toroidal inductor', stage: 'part', note: 'A wound ring core standing on the board.', hint: PART_HINT },
  coin: { label: 'Coin cell', stage: 'part', note: 'A coin cell in its holder, on drilled pins on through-hole boards.', hint: PART_HINT },
  battery: { label: 'Battery holder', stage: 'part', note: 'A holder with an AA cell in it, or an 18650 cell where there is room.', hint: PART_HINT },
  crystal: { label: 'Crystal', stage: 'part', note: 'A crystal with its two load capacitors.', hint: PART_HINT },
  button: { label: 'Push button', stage: 'part', note: 'A tactile push button.', hint: PART_HINT },
  slideSwitch: { label: 'Slide switch', stage: 'part', note: 'A small slide switch.', hint: PART_HINT },
  dipSwitch: { label: 'DIP switch', stage: 'part', note: 'A bank of eight DIP switches.', hint: PART_HINT },
  pot: { label: 'Potentiometer', stage: 'part', note: 'A 9 mm panel potentiometer with a threaded bushing and a knurled shaft.', hint: PART_HINT },
  toggle: { label: 'Toggle switch', stage: 'part', note: 'A miniature toggle switch with its nut and leaning bat.', hint: PART_HINT },
  trimmer: { label: 'Trimmer', stage: 'part', note: 'A trimmer potentiometer with its adjusting slot.', hint: PART_HINT },
  encoder: { label: 'Rotary encoder', stage: 'part', note: 'A rotary encoder with its shaft.', hint: PART_HINT },
  display: { label: 'Seven-segment display', stage: 'part', note: 'A seven-segment LED display.', hint: PART_HINT },
  led: { label: 'LED', stage: 'part', note: 'A chip LED with its resistor, or a 3 or 5 mm LED on through-hole boards.', hint: PART_HINT },
  sounder: { label: 'Piezo sounder', stage: 'part', note: 'A round piezo sounder.', hint: PART_HINT },
  piezo: { label: 'Piezo disc', stage: 'part', note: 'A bare piezo disc on a foam ring, wired to two pads.', hint: PART_HINT },
  mic: { label: 'Microphone', stage: 'part', note: 'A top-port MEMS microphone with its capacitor.', hint: PART_HINT },
  coax: { label: 'Coaxial socket', stage: 'part', note: 'A top-entry coaxial socket.', hint: PART_HINT },
  header: { label: 'Pin header', stage: 'part', note: 'A two-row pin header.', hint: PART_HINT },
  testLoop: { label: 'Test loop', stage: 'part', note: 'A test point on an insulated base with a metal loop for a probe clip.', hint: PART_HINT },

  valve: { label: 'Valve', stage: 'part', note: 'A noval valve in its socket, its electrodes showing through the glass and its top silvered by the getter, or a smaller seven-pin one.', hint: PART_HINT },
  nixies: { label: 'Nixie tubes', stage: 'part', note: 'A row of four Nixie tubes with a digit lit in each, or as many as fit.', hint: PART_HINT },
  vfd: { label: 'Fluorescent display', stage: 'part', note: 'A flat vacuum fluorescent display: eight digits under their grids and filaments, in glass.', hint: PART_HINT },
  airVariable: { label: 'Tuning capacitor', stage: 'part', note: 'An air-variable capacitor: interleaved plates in an open frame, the rotor turned partly out of mesh.', hint: PART_HINT },
  coreMemory: { label: 'Core memory', stage: 'part', note: 'A plane of ferrite cores threaded on a grid of wires, on a frame above the board.', hint: PART_HINT },
  airCoil: { label: 'Air-core coil', stage: 'part', note: 'A helix of bare wire standing on its two ends.', hint: PART_HINT },
  bareDie: { label: 'Bare die', stage: 'part', note: 'A bare chip glued to the board and wire-bonded to a ring of fingers, or sealed under a black glob.', hint: PART_HINT },
  dekatrons: { label: 'Dekatrons', stage: 'part', note: 'A row of three dekatron counting tubes, a glow on the cathode each counts at, or as many as fit.', hint: PART_HINT },
  relay: { label: 'Open relay', stage: 'part', note: 'A relay under a clear cover: its copper coil, armature and contact springs, with one pole or two.', hint: PART_HINT },
  crystalDetector: { label: 'Crystal detector', stage: 'part', note: 'A cat\'s-whisker detector: a lump of galena in a cup and a fine spring wire touching it from an arm on a ball joint.', hint: PART_HINT },
  ferriteRod: { label: 'Ferrite aerial', stage: 'part', note: 'A ferrite rod in two clips, with a tuned coil close-wound in copper and a coupling loop.', hint: PART_HINT },
  spiderwebCoil: { label: 'Spiderweb tuning coil', stage: 'part', note: 'Bare wire woven around the spokes of an upright former.', hint: PART_HINT },
  eprom: { label: 'Windowed UV EPROM', stage: 'part', note: 'A ceramic DIP with its memory die visible through a round quartz window.', hint: PART_HINT },
  waferSwitch: { label: 'Rotary wafer switch', stage: 'part', note: 'A spindle passing through stacked contact wafers with solder lugs around their rims.', hint: PART_HINT },
  reedSwitch: { label: 'Glass reed switch', stage: 'part', note: 'Two overlapping contact blades sealed in a glass capsule on bent wire leads.', hint: PART_HINT },
  humiditySensor: { label: 'Capacitive humidity sensor', stage: 'part', note: 'Two interleaved comb electrodes on the face of a ceramic tile.', hint: PART_HINT },
  filamentLamp: { label: 'Subminiature incandescent lamp', stage: 'part', note: 'A clear wire-ended bulb with a coiled filament between two support wires.', hint: PART_HINT },
  potCore: { label: 'Ferrite pot-core inductor', stage: 'part', note: 'Clipped ferrite cups enclose a winding visible through two side windows.', hint: PART_HINT },
  movingMeter: { label: 'Moving-coil meter', stage: 'part', note: 'A pointer sweeps a graduated arc above a round pivot.', hint: PART_HINT },
  flipDot: { label: 'Flip-dot display', stage: 'part', note: 'A seven by five matrix of discs flips to show a pattern.', hint: PART_HINT },
  magicEye: { label: 'Magic eye tube', stage: 'part', note: 'A tuning indicator with a fan of light around a central cap inside the glass.', hint: PART_HINT },
  camera: { label: 'Board camera', stage: 'part', note: 'A stepped lens barrel with an iris over the image sensor.', hint: PART_HINT },
  pir: { label: 'PIR motion sensor', stage: 'part', note: 'A passive infrared sensor under a faceted Fresnel dome.', hint: PART_HINT },
  ultrasonic: { label: 'Ultrasonic rangefinder', stage: 'part', note: 'A transmitter and receiver sit side by side under metal grilles.', hint: PART_HINT },
  fan: { label: 'Axial fan', stage: 'part', note: 'Swept blades surround the motor hub in an open square frame.', hint: PART_HINT },
  speaker: { label: 'Cone loudspeaker', stage: 'part', note: 'A suspended cone with a domed dust cap in the centre.', hint: PART_HINT },
  vibrationMotor: { label: 'Vibration motor', stage: 'part', note: 'A small cylindrical motor with an off-centre weight on its shaft.', hint: PART_HINT },
  opticalEncoder: { label: 'Optical encoder', stage: 'part', note: 'A slotted code wheel passes through the fork of an optical reader.', hint: PART_HINT },
  transformer: { label: 'Open-frame transformer', stage: 'part', note: 'Copper windings wrap around a laminated core held together by corner bolts.', hint: PART_HINT },
  springTank: { label: 'Spring reverb tank', stage: 'part', note: 'Fine springs stretch between two transducers in an open metal tray.', hint: PART_HINT },

  usbc: { label: 'USB-C socket', stage: 'edge', note: 'A USB-C socket on the edge nearest the pin, opening outwards.', hint: EDGE_HINT },
  usba: { label: 'USB-A socket', stage: 'edge', note: 'A USB-A socket on the edge nearest the pin, opening outwards.', hint: EDGE_HINT },
  rj45: { label: 'Ethernet socket', stage: 'edge', note: 'An RJ45 socket on the edge nearest the pin, opening outwards.', hint: EDGE_HINT },
  jack: { label: 'Barrel jack', stage: 'edge', note: 'A power jack on the edge nearest the pin, opening outwards.', hint: EDGE_HINT },
  terminal: { label: 'Screw terminal', stage: 'edge', note: 'A three-way screw terminal on the edge nearest the pin, its wire entries facing out.', hint: EDGE_HINT },
  sdslot: { label: 'SD card slot', stage: 'edge', note: 'A card slot on the edge nearest the pin.', hint: EDGE_HINT },
  jst: { label: 'JST connector', stage: 'edge', note: 'A four-way JST connector on the edge nearest the pin.', hint: EDGE_HINT },
  ffc: { label: 'Flat-flex socket', stage: 'edge', note: 'A flat-flex cable socket on the edge nearest the pin.', hint: EDGE_HINT },
  edgeButton: { label: 'Edge push button', stage: 'edge', note: 'A right-angle push button on the edge nearest the pin, its plunger facing out.', hint: EDGE_HINT },
  edgeHeader: { label: 'Edge header', stage: 'edge', note: 'An eight-pin header along the edge nearest the pin, a little in from it.', hint: EDGE_HINT },

  hole: { label: 'Mounting hole', stage: 'hole', note: 'A 3.2 mm mounting hole with its plated ring, and a keep-out round it.', hint: 'Try a spot clear of parts, at least 4 mm in from the edge.' },
  removePart: { label: 'Remove part', stage: 'change', note: 'Takes the part under the pin off the board and leaves its ground bare. Parts placed with it, such as its capacitors, stay.', hint: CHANGE_HINT },
  turnPart: { label: 'Turn part', stage: 'change', note: 'Turns the part under the pin about its middle, or as near its middle as there is room.', hint: 'Move the pin onto a part with room to turn. Connectors on the edge keep facing out, and parts of a circuit drawn along a stroke keep their turn.' },
  swapPart: { label: 'Swap part', stage: 'change', note: 'Puts the part chosen below in place of the part under the pin, as near where it stood as there is room.', hint: 'The new part needs more room than the old one left: remove a neighbour with another pin, or choose a smaller part.' },
  seed: { label: 'Seed', stage: 'seed', note: 'Its own seed for the part right under the pin: its markings and the variety in its looks. Other seeds leave it as it is.', hint: 'Move the pin onto a part.' },
} satisfies Record<string, PinKind>;

/** The kinds of pin. */
export type PinKindId = keyof typeof kinds;
/** What every kind of pin makes. */
export const PIN_KINDS: Record<PinKindId, PinKind> = kinds;
export const PIN_KIND_IDS = Object.keys(PIN_KINDS) as PinKindId[];

/** The pin for each exotic type, in the order the panel lists them. */
export const EXOTIC_PINS: Record<ExoticTypeId, PinKindId> = {
  valves: 'valve', nixies: 'nixies', vfds: 'vfd', airCaps: 'airVariable', coreMemory: 'coreMemory',
  airCoils: 'airCoil', bareDies: 'bareDie', dekatrons: 'dekatrons', relays: 'relay', detectors: 'crystalDetector',
  ferriteRods: 'ferriteRod', spiderwebCoils: 'spiderwebCoil', eproms: 'eprom', waferSwitches: 'waferSwitch',
  reedSwitches: 'reedSwitch', humiditySensors: 'humiditySensor', filamentLamps: 'filamentLamp', potCores: 'potCore',
  movingMeters: 'movingMeter', flipDots: 'flipDot', magicEyes: 'magicEye', cameras: 'camera',
  pirSensors: 'pir', rangefinders: 'ultrasonic', fans: 'fan', speakers: 'speaker', vibrationMotors: 'vibrationMotor',
  opticalEncoders: 'opticalEncoder', transformers: 'transformer', springTanks: 'springTank',
};

/** The groups the panel lists the kinds in. */
export const PIN_GROUPS: { caption: string; kinds: PinKindId[] }[] = [
  { caption: 'Blocks', kinds: ['bareBoard', 'groundPour', 'routing', 'passives', 'logic', 'processorBlock', 'powerBlock'] },
  { caption: 'Chips', kinds: ['processor', 'logicChip', 'zif', 'radio', 'crystal'] },
  { caption: 'Power', kinds: ['switcher', 'linear', 'electrolytic', 'toroid', 'coin', 'battery'] },
  { caption: 'Controls and indicators', kinds: ['button', 'slideSwitch', 'dipSwitch', 'trimmer', 'pot', 'toggle', 'encoder', 'display', 'led', 'sounder', 'piezo', 'mic'] },
  { caption: 'Connectors on the edge', kinds: ['usbc', 'usba', 'rj45', 'jack', 'terminal', 'sdslot', 'jst', 'ffc', 'edgeHeader', 'edgeButton'] },
  { caption: 'On the board', kinds: ['coax', 'header', 'testLoop', 'hole'] },
  { caption: 'Exotic', kinds: Object.values(EXOTIC_PINS) },
  { caption: 'The part under the pin', kinds: ['removePart', 'turnPart', 'swapPart', 'seed'] },
];

/** A pin on the picture. */
export type ImagePin = {
  /** Stable name for editing and reporting the placement outcome. */
  id: string;
  kind: PinKindId;
  /** Where it stands, in fractions of the picture's width (x) and height (y). */
  x: number;
  y: number;
  /** Block kinds: the circle's radius, as a share of the picture's shorter side. */
  r: number;
  /** Block kinds: the width of the circle's soft edge, as a share of the picture's shorter side, centred on the circle. */
  feather: number;
  /** Left out of the drawing, but kept. */
  off: boolean;
  /** Seed pins: the seed for the part under the pin, 1–`SEED_MAX`. */
  seed?: number;
  /** Turn pins: how many quarter turns anticlockwise the part under the pin takes, 1–3. */
  turn?: number;
  /** Swap pins: the kind of part pin whose part takes the place of the one under the pin. */
  swap?: PinKindId;
};

/** The largest seed, as the Seed section takes it. */
export const SEED_MAX = 99999;
/** Most pins a drawing keeps. */
export const PINS_MAX = 48;
/** The smallest and largest circle a block pin takes, as a share of the picture's shorter side. */
export const PIN_RADIUS: [number, number] = [0.02, 0.4];
/** A new block pin's circle. */
const PIN_RADIUS_NEW = 0.1;
/** The widest soft edge a block pin takes, as a share of the picture's shorter side. */
export const PIN_FEATHER_MAX = 0.3;

/** Whether a kind asks for a block under a circle rather than something at a spot. */
export const isBlock = (kind: PinKindId) => PIN_KINDS[kind].stage === 'zone';
/** Whether a kind keeps to the edge of the board. */
export const isEdge = (kind: PinKindId) => PIN_KINDS[kind].stage === 'edge';
/** Whether a kind acts on the part already under it rather than asking for something new. */
export const isOnPart = (kind: PinKindId) => PIN_KINDS[kind].stage === 'change' || PIN_KINDS[kind].stage === 'seed';
/** The kinds a swap pin can put in a part's place: every kind of part pin. */
export const SWAP_KINDS = PIN_KIND_IDS.filter((k) => PIN_KINDS[k].stage === 'part');
/** What a new swap pin puts down. */
const SWAP_NEW: PinKindId = 'logicChip';

/** The point on the edge of a rectangle ([x0, y0, x1, y1]) nearest a point, and the outward direction there. */
export function edgePoint(rect: readonly number[], x: number, y: number): { x: number; y: number; nx: number; ny: number } {
  const [x0, y0, x1, y1] = rect;
  const cx = Math.max(x0, Math.min(x1, x)), cy = Math.max(y0, Math.min(y1, y));
  const gaps = [cx - x0, cy - y0, x1 - cx, y1 - cy];
  const side = gaps.indexOf(Math.min(...gaps));
  if (side === 0) return { x: x0, y: cy, nx: -1, ny: 0 };
  if (side === 1) return { x: cx, y: y0, nx: 0, ny: -1 };
  if (side === 2) return { x: x1, y: cy, nx: 1, ny: 0 };
  return { x: cx, y: y1, nx: 0, ny: 1 };
}

/** The board's rectangle, board mm, for a map whose board edge is in view. */
const boardRect = ([hw, hh]: [number, number]) => [-hw, -hh, hw, hh];

/** An edge pin moved onto the board's edge nearest it, in fractions of the picture. Other pins, and every pin when the board runs past the drawing, are left as they are. */
export function onEdge<P extends Pick<ImagePin, 'kind' | 'x' | 'y'>>(pin: P, map: PictureMap): P {
  if (!isEdge(pin.kind) || !map.edge) return pin;
  const [bx, by] = apply(map.toBoard, pin.x * map.w, pin.y * map.h);
  const e = edgePoint(boardRect(map.edge), bx, by);
  const [px, py] = apply(map.fromBoard, e.x, e.y);
  return { ...pin, x: px / map.w, y: py / map.h };
}

/**
 * Where a new edge pin starts, as fractions of the picture: halfway along the board's left edge,
 * or on the edge across from the last edge pin when there is one, so they spread round the board.
 */
export function edgeStart(pins: readonly ImagePin[], map: PictureMap): [number, number] {
  let x = -(map.edge?.[0] ?? 0), y = 0;
  const last = pins.filter((p) => isEdge(p.kind)).at(-1);
  if (last && map.edge) {
    const [bx, by] = apply(map.toBoard, last.x * map.w, last.y * map.h);
    const e = edgePoint(boardRect(map.edge), bx, by);
    x = -e.x;
    y = -e.y;
  }
  const [px, py] = apply(map.fromBoard, x, y);
  return [px / map.w, py / map.h];
}

/** Points round a block pin's circle on the sheet. */
const RING = 64;

/** A circle on the picture, centre and radius in picture pixels, as it lies on the sheet: on the board it is seen in perspective. */
export function ringOnSheet(map: PictureMap, cx: number, cy: number, r: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < RING; k++) {
    const t = (k / RING) * Math.PI * 2;
    out.push(...apply(map.toSheet, cx + Math.cos(t) * r, cy + Math.sin(t) * r));
  }
  return out;
}

/** Where an edge pin stands on the sheet and the way into the board there, a unit vector on the sheet. */
export function edgeOnSheet(map: PictureMap, pin: Pick<ImagePin, 'x' | 'y'>): { x: number; y: number; ix: number; iy: number } | null {
  if (!map.edge) return null;
  const [hw, hh] = map.edge;
  const [bx, by] = apply(map.toBoard, pin.x * map.w, pin.y * map.h);
  const e = edgePoint([-hw, -hh, hw, hh], bx, by);
  const boardToSheet = compose(map.toSheet, map.fromBoard);
  const [x, y] = apply(boardToSheet, e.x, e.y);
  const [ox, oy] = apply(boardToSheet, e.x - e.nx, e.y - e.ny);
  const len = Math.hypot(ox - x, oy - y) || 1;
  return { x, y, ix: (ox - x) / len, iy: (oy - y) / len };
}

/** Pins that take part in the drawing. */
export const activePins = (pins: readonly ImagePin[] | undefined) => (pins ?? []).filter((p) => !p.off && PIN_KINDS[p.kind]);

/**
 * A pin placed on the board, board mm. An edge pin stands on the board's edge nearest it, and
 * `out` is the way out of the board there.
 */
export type PlacedPin = { id: string; kind: PinKindId; x: number; y: number; out?: [number, number]; seed?: number; turn?: number; swap?: PinKindId };

/** What a pin of a kind carries besides its place: a seed pin's seed, a turn pin's turn, a swap pin's part. */
function extras(p: Pick<ImagePin, 'kind' | 'seed' | 'turn' | 'swap'>): Pick<ImagePin, 'seed' | 'turn' | 'swap'> {
  if (p.kind === 'seed') return { seed: p.seed ?? 1 };
  if (p.kind === 'turnPart') return { turn: p.turn ?? 1 };
  if (p.kind === 'swapPart') return { swap: p.swap ?? SWAP_NEW };
  return {};
}

/**
 * Every pin but block pins where it was dropped on the main board's top face, edge pins not yet
 * moved onto an edge, so that a pin over a deck can be moved onto that deck (`src/stack.ts`).
 */
export function dropPins(pins: readonly ImagePin[] | undefined, map: PictureMap): PlacedPin[] {
  return activePins(pins).filter((p) => PIN_KINDS[p.kind].stage !== 'zone').map((p) => {
    const [x, y] = apply(map.toBoard, p.x * map.w, p.y * map.h);
    return { id: p.id, kind: p.kind, x, y, ...extras(p) };
  });
}

/** The pins on the board. Edge pins are left out when the board runs past the drawing: they have no edge to keep to. */
export function placePins(pins: readonly ImagePin[] | undefined, map: PictureMap): PlacedPin[] {
  const out: PlacedPin[] = [];
  for (const p of activePins(pins)) {
    const stage = PIN_KINDS[p.kind].stage;
    if (stage === 'zone') continue;
    const [x, y] = apply(map.toBoard, p.x * map.w, p.y * map.h);
    if (stage === 'edge') {
      if (!map.edge) continue;
      const e = edgePoint(boardRect(map.edge), x, y);
      out.push({ id: p.id, kind: p.kind, x: e.x, y: e.y, out: [e.nx, e.ny] });
    } else out.push({ id: p.id, kind: p.kind, x, y, ...extras(p) });
  }
  return out;
}

/** A cache key for the layout: every pin it reads and where it stands. */
export function pinsKey(pins: readonly ImagePin[] | undefined): string {
  const out = activePins(pins).map((p) => [p.id, p.kind, p.x, p.y, ...(isBlock(p.kind) ? [p.r, p.feather] : []), ...Object.values(extras(p))]);
  return out.length ? JSON.stringify(out) : '';
}

/** What became of each pin in the drawing: true where the board made it, false where it had no room. */
export type PinOutcomes = Record<string, boolean>;

/** A pin's name in the interface: its kind, numbered among the pins of that kind. */
export function pinName(pin: ImagePin, pins: readonly ImagePin[]): string {
  const same = pins.filter((p) => p.kind === pin.kind);
  return same.length > 1 ? `${PIN_KINDS[pin.kind].label} ${same.indexOf(pin) + 1}` : PIN_KINDS[pin.kind].label;
}

/** A new pin's id, unique among `pins`. */
export function newPinId(pins: readonly ImagePin[]): string {
  let n = pins.length + 1;
  while (pins.some((p) => p.id === `p${n}`)) n++;
  return `p${n}`;
}

/** A new pin of a kind at a point of the picture, by default its middle. A seed pin takes `seed`, a turn pin a quarter turn, a swap pin a logic chip. */
export function newPin(kind: PinKindId, pins: readonly ImagePin[], x = 0.5, y = 0.5, seed = 1): ImagePin {
  return { id: newPinId(pins), kind, x, y, r: PIN_RADIUS_NEW, feather: 0, off: false, ...extras({ kind, seed }) };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Pins from storage or a link: known kinds, numbers in range. Anything broken is dropped. */
export function validPins(raw: unknown): ImagePin[] {
  if (!Array.isArray(raw)) return [];
  const out: ImagePin[] = [];
  for (const p of raw.slice(0, PINS_MAX)) {
    if (!p || typeof p !== 'object') continue;
    const r = p as Record<string, unknown>;
    const kind = PIN_KIND_IDS.find((k) => k === r.kind);
    if (!kind || !finite(r.x) || !finite(r.y)) continue;
    const id = typeof r.id === 'string' && /^[a-z0-9]{1,12}$/.test(r.id) && !out.some((o) => o.id === r.id) ? r.id : newPinId(out);
    out.push({
      id,
      kind,
      x: Math.max(-1, Math.min(2, r.x)),
      y: Math.max(-1, Math.min(2, r.y)),
      r: finite(r.r) ? Math.max(PIN_RADIUS[0], Math.min(PIN_RADIUS[1], r.r)) : PIN_RADIUS_NEW,
      feather: finite(r.feather) ? Math.max(0, Math.min(PIN_FEATHER_MAX, r.feather)) : 0,
      off: r.off === true,
      ...extras({
        kind,
        seed: finite(r.seed) ? Math.max(1, Math.min(SEED_MAX, Math.round(r.seed))) : undefined,
        turn: finite(r.turn) ? Math.max(1, Math.min(3, Math.round(r.turn))) : undefined,
        swap: SWAP_KINDS.find((k) => k === r.swap),
      }),
    });
  }
  return out;
}
