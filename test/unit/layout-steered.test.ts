/**
 * The board rules under what steers a layout: masks and pins of every kind, routing styles,
 * component rules and exotic parts. The rules are in test/support/board-rules.ts and plain
 * pictures are in layout.test.ts. See docs/board-rules.md.
 */
import type { Settings } from '@/settings';
import { newMask } from '@/image-masks';
import { newPin, type PinKindId } from '@/image-pins';
import { EXOTIC_TYPE_IDS } from '@/part-types';
import { fixturePicture, PICTURES } from '../support/pictures';
import { APP, boardRules, type LayoutCase } from '../support/board-rules';

/** Masks and pins of every stage: a dense through-hole patch, a power block, parts, connectors, a hole and a seed. */
const STEERED: Partial<Settings> = {
  imageMasks: [
    { ...newMask('ellipse', [], 300, 200), pts: [0.3, 0.4, 0.2, 0.25], values: { density: 1, era: 1, buses: 1 } },
    { ...newMask('rect', [], 300, 200), id: 'm2', pts: [0.75, 0.65, 0.15, 0.2], zone: 'power', values: { pour: 0 } },
  ],
  imagePins: [
    newPin('processor', [], 0.5, 0.5),
    { ...newPin('header', [], 0.2, 0.3), id: 'p2' },
    { ...newPin('usbc', [], 1, 0.5), id: 'p3' },
    { ...newPin('rj45', [], 0.5, 0), id: 'p4' },
    { ...newPin('hole', [], 0.1, 0.9), id: 'p5' },
    { ...newPin('passives', [], 0.3, 0.7), id: 'p6' },
    { ...newPin('seed', [], 0.6, 0.3, 4242), id: 'p7' },
  ],
};

/** A pin for every exotic part. */
const EXOTIC_PINS: PinKindId[] = ['valve', 'nixies', 'vfd', 'airVariable', 'coreMemory', 'airCoil', 'bareDie', 'dekatrons', 'relay', 'crystalDetector', 'ferriteRod'];

const CASES: LayoutCase[] = [
  ['landscape, masks and pins', PICTURES.landscape, STEERED],
  ['stripes, masks and pins past the edge', PICTURES.stripes, { ...STEERED, boardEdge: false }],
  ['astronaut, tuned buses, wide traces', () => fixturePicture('astronaut'), { meanders: 1, bundling: 1, traceWidth: 1.6, routing: 2, buses: 1 }],
  ['landscape, curved and close', PICTURES.landscape, { traceCorners: 'curved', meanders: 1, zoom: 4, routing: 2 }],
  ['astronaut, every exotic type, app defaults', () => fixturePicture('astronaut'), { ...APP, exotics: [...EXOTIC_TYPE_IDS] }],
  ['landscape, component rules and a masked rule', PICTURES.landscape, { exotics: ['valves'], partRules: [{ type: 'chips', chance: 3, least: 3, most: 12, turn: 0.3 }, { type: 'capacitors', chance: 0.4, least: 0, most: 99 }, { type: 'valves', chance: 2, least: 0, most: 99 }, { type: 'connectors', chance: 1, least: 0, most: 99, turn: 0 }, { type: 'headers', chance: 1, least: 0, most: 99, turn: 1 }], imagePins: [newPin('ferriteRod', [], 0.7, 0.3), { ...newPin('usbc', [], 1, 0.5), id: 'p2' }], imageMasks: [{ ...newMask('ellipse', [], 300, 200), pts: [0.4, 0.5, 0.25, 0.3], rules: [{ type: 'leds', chance: 4, least: 0, most: 99, turn: 1 }, { type: 'chips', chance: 0, least: 0, most: 99 }] }] }],
  ['landscape, exotic pins, through-hole', PICTURES.landscape, { era: 1, exotics: ['airCoils', 'bareDies'], imagePins: EXOTIC_PINS.map((kind, i) => ({ ...newPin(kind, [], 0.15 + (i % 4) * 0.23, 0.2 + Math.floor(i / 4) * 0.3), id: `x${i}` })) }],
];

boardRules(CASES);
