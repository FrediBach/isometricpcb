/**
 * Types of electronic component as a person names them (resistors, crystals, connectors), each
 * covering the kinds of part and variants that are one. Settings can switch any type off; the
 * placer and the circuit art then leave those parts out and fill their ground with others.
 */
import { BEAD, CAP, LED, RES } from './footprints';

/** Every type of component, in the order the switches show. */
export const PART_TYPES = {
  resistors: 'Resistors',
  capacitors: 'Capacitors',
  inductors: 'Inductors',
  diodes: 'Diodes',
  leds: 'LEDs',
  displays: 'Displays',
  transistors: 'Transistors',
  power: 'Power packages',
  chips: 'Chips',
  crystals: 'Crystals',
  headers: 'Pin headers',
  connectors: 'Connectors',
  switches: 'Switches',
  knobs: 'Pots and encoders',
  sensors: 'Sensors',
  sounders: 'Buzzers',
  batteries: 'Batteries',
  modules: 'Radio modules',
  testPoints: 'Test points',
} as const;
export type PartTypeId = keyof typeof PART_TYPES;
export const PART_TYPE_IDS = Object.keys(PART_TYPES) as PartTypeId[];

/** The type of each kind of part whose size doesn't change it. */
const BY_KIND: Record<string, PartTypeId> = {
  sip: 'resistors', photoresistor: 'sensors',
  can: 'capacitors', radial: 'capacitors', tantalum: 'capacitors', film: 'capacitors', disc: 'capacitors',
  inductor: 'inductors', 'drum-inductor': 'inductors', toroid: 'inductors',
  diode: 'diodes', 'led-th': 'leds', 'seven-segment': 'displays',
  to92: 'transistors', to220: 'power', dpak: 'power', sot223: 'power',
  gull: 'chips', qfn: 'chips', bga: 'chips', dip: 'chips', zif: 'chips',
  crystal: 'crystals', header: 'headers',
  usbc: 'connectors', usba: 'connectors', rj45: 'connectors', jack: 'connectors', jst: 'connectors', terminal: 'connectors', sdslot: 'connectors', ffc: 'connectors', coax: 'connectors',
  switch: 'switches', 'tact-ra': 'switches', 'slide-switch': 'switches', 'dip-switch': 'switches', toggle: 'switches',
  pot: 'knobs', trimmer: 'knobs', encoder: 'knobs',
  mic: 'sensors', 'opto-slot': 'sensors', 'reflective-sensor': 'sensors',
  sounder: 'sounders', piezo: 'sounders',
  cell: 'batteries', coin: 'batteries',
  'radio-module': 'modules',
  tp: 'testPoints', 'loop-tp': 'testPoints',
};

/** The type a part of this kind and size is; undefined for a kind no switch covers. */
export function partType(kind: string, size: readonly number[]): PartTypeId | undefined {
  switch (kind) {
    case 'chip': {
      const cls = size[3];
      return cls === RES ? 'resistors' : cls === CAP ? 'capacitors' : cls === BEAD ? 'inductors' : cls === LED ? 'leds' : undefined;
    }
    // A resistor, or a rectifier or signal diode (see AXIALS).
    case 'axial': return size[3] ? 'diodes' : 'resistors';
    // SOT-23 with three leads is a transistor; with five or six, a small chip.
    case 'sot': return size[0] === 3 ? 'transistors' : 'chips';
    default: return BY_KIND[kind];
  }
}

/** Known types only, each once, in the order of `PART_TYPES`. */
export function validPartTypes(v: unknown): PartTypeId[] {
  const given = new Set(Array.isArray(v) ? v : []);
  return PART_TYPE_IDS.filter((t) => given.has(t));
}

/** A test whether a part may be placed, or undefined when every type is on. */
export function partTypes(off: readonly PartTypeId[]): ((kind: string, size: readonly number[]) => boolean) | undefined {
  if (!off.length) return undefined;
  const skip = new Set<string>(off);
  return (kind, size) => {
    const t = partType(kind, size);
    return !t || !skip.has(t);
  };
}
