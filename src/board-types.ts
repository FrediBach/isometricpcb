/**
 * Board types: presets that set the layout's character in one step, as a dev board, an audio
 * board or a phone's are each recognisable. A type is only a set of settings, the block mix,
 * technology, Layout style, sub-circuits, connectors, component rules and exotic parts, so
 * choosing one changes nothing the controls couldn't, and each of its settings can be moved on
 * from there.
 */
import { neutralRule, type ComponentTypeId, type PartRule } from './part-rules';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import { validDecks, type DeckSpec } from './stack';

/** The settings a board type sets: every one of them, so that types can be switched between cleanly. */
export const BOARD_TYPE_KEYS = [
  'era', 'techGroups',
  'mixBare', 'mixPour', 'mixTraces', 'mixPassives', 'mixLogic', 'mixCore', 'mixPower',
  'alignment', 'repetition', 'spacing', 'connectors', 'sizeTone', 'subCircuits', 'partRules', 'exotics',
  'stacking', 'stackMost', 'stackArrange', 'stackSize', 'stackRoles', 'stackLink', 'stackGap', 'decks',
] as const satisfies readonly (keyof Settings)[];
export type BoardTypeValues = Pick<Settings, (typeof BOARD_TYPE_KEYS)[number]>;

/** A board type: its name and what it makes, for the menu, and the settings it sets. */
export type BoardType = { id: string; label: string; note: string; values: BoardTypeValues };

/** A rule making a type of component `chance` times as likely as usual, in all its sizes. */
const likely = (type: ComponentTypeId, chance: number): PartRule => ({ ...neutralRule(type), chance });

/** The defaults: the picture alone decides the mix. */
const GENERAL = Object.fromEntries(BOARD_TYPE_KEYS.map((k) => [k, structuredClone(DEFAULT_SETTINGS[k])])) as BoardTypeValues;
/** A neutral block mix, which each type moves on from. */
const MIX = { mixBare: 0, mixPour: 0, mixTraces: 0, mixPassives: 0, mixLogic: 0, mixCore: 0, mixPower: 0 };
/** No decks: the stacking settings as the defaults have them. */
const FLAT = { stacking: 'off', stackMost: 2, stackArrange: 'either', stackSize: 0.5, stackRoles: [...DEFAULT_SETTINGS.stackRoles], stackLink: 'auto', stackGap: 0, decks: [] } satisfies Partial<Settings>;
/** These decks, each sited by the layout where its spec leaves it open. */
const stacked = (decks: Partial<DeckSpec>[]) => ({ ...FLAT, stacking: 'custom' as const, decks: validDecks(decks) });

/** The board types, in the order the menu lists them. */
export const BOARD_TYPES: readonly BoardType[] = [
  {
    id: 'general',
    label: 'General purpose',
    note: 'The defaults. The image decides the mix of blocks.',
    values: GENERAL,
  },
  {
    id: 'dev',
    label: 'Dev board',
    note: 'A processor at the centre, with pin headers, buttons and LEDs around it and USB and other connectors on the edges.',
    values: {
      ...MIX, mixCore: 0.6, mixLogic: 0.2, mixPower: 0.2, mixPassives: 0.1, mixBare: -0.3,
      era: 0.15, techGroups: 0.4, alignment: -0.4, repetition: 0.1, spacing: 1.1, connectors: 1.6, sizeTone: 0.2, subCircuits: 0.6,
      partRules: [likely('headers', 2.5), likely('leds', 2), likely('switches', 1.5), likely('connectors', 1.5)],
      exotics: [],
      // A shield on headers over most of it.
      ...stacked([{ id: 'shield', role: 'general', link: 'headers', size: [0.7, 0.75], at: [0.45, 0.5] }]),
    },
  },
  {
    id: 'audio',
    label: 'Audio',
    note: 'Through-hole sections of chips, film and electrolytic capacitors, with knobs and a sturdy power stage.',
    values: {
      ...MIX, mixPower: 0.4, mixPassives: 0.5, mixPour: 0.2, mixCore: -0.7,
      era: 0.65, techGroups: 0.7, alignment: -0.6, repetition: 0.2, spacing: 1.25, connectors: 1.2, sizeTone: 0.4, subCircuits: 0.8,
      partRules: [likely('capacitors', 2), likely('resistors', 1.5), likely('knobs', 2.5)],
      exotics: [],
      ...FLAT,
    },
  },
  {
    id: 'power',
    label: 'Power supply',
    note: 'Mostly power stages: regulators on heat sinks, inductors and banks of capacitors, on broad ground planes.',
    values: {
      ...MIX, mixPower: 1, mixPour: 0.5, mixPassives: -0.2, mixTraces: -0.2, mixLogic: -0.6, mixCore: -1,
      era: 0.45, techGroups: 0.6, alignment: -0.5, repetition: 0.3, spacing: 1.4, connectors: 0.8, sizeTone: 0.7, subCircuits: 0.2,
      partRules: [likely('capacitors', 2), likely('inductors', 2.5), likely('diodes', 2), likely('power', 3)],
      exotics: [],
      ...FLAT,
    },
  },
  {
    id: 'retro',
    label: 'Retro computer',
    note: 'Rows of DIP logic and banks of memory round a socketed processor, through-hole throughout, with a windowed EPROM.',
    values: {
      ...MIX, mixLogic: 0.8, mixCore: 0.3, mixTraces: 0.3, mixPassives: -0.2, mixPour: -0.7,
      era: 0.95, techGroups: 0.2, alignment: -1, repetition: 0.7, spacing: 1.15, connectors: 1.2, sizeTone: 0.3, subCircuits: 0.3,
      partRules: [likely('chips', 1.5), likely('crystals', 1.5)],
      exotics: ['eproms'],
      // A memory card in a socket beside the processor.
      ...stacked([{ id: 'memory', role: 'memory', shape: 'card' }]),
    },
  },
  {
    id: 'phone',
    label: 'Phone',
    note: 'Tightly packed surface-mount parts round a large processor and its passives, with radio modules and few connectors.',
    values: {
      ...MIX, mixCore: 0.6, mixPassives: 0.7, mixPour: 0.3, mixLogic: 0.1, mixBare: -0.8,
      era: 0, techGroups: 0, alignment: -0.3, repetition: 0.2, spacing: 0.7, connectors: 0.4, sizeTone: 0.3, subCircuits: 0.4,
      partRules: [likely('modules', 2), likely('capacitors', 1.5), likely('headers', 0)],
      exotics: [],
      // A processor module and a radio module side by side.
      ...stacked([{ id: 'cpu', role: 'processor' }, { id: 'radio', role: 'radio', shape: 'chamfer' }]),
    },
  },
  {
    id: 'synth',
    label: 'Synth module',
    note: 'Panel pots, toggle switches and LEDs over through-hole chips, resistors and film capacitors, repeated channel by channel.',
    values: {
      ...MIX, mixPassives: 0.5, mixLogic: 0.3, mixPower: 0.1, mixCore: -0.6,
      era: 0.75, techGroups: 0.6, alignment: -0.7, repetition: 0.5, spacing: 1.2, connectors: 1, sizeTone: 0.2, subCircuits: 0.9,
      partRules: [likely('knobs', 4), likely('switches', 2.5), likely('leds', 2.5), likely('headers', 1.5)],
      exotics: [],
      // A front panel of knobs and lights on tall standoffs.
      ...stacked([{ id: 'panel', role: 'panel', size: [0.9, 0.85], at: [0.5, 0.5] }]),
    },
  },
  {
    id: 'carrier',
    label: 'Module carrier',
    note: 'A processor module on fine-pitch connectors over its carrier: the carrier’s power stages, connectors and passives round it.',
    values: {
      ...MIX, mixPassives: 0.4, mixPower: 0.3, mixTraces: 0.3, mixPour: 0.2, mixCore: -1,
      era: 0.1, techGroups: 0.3, alignment: -0.4, repetition: 0.1, spacing: 1, connectors: 1.6, sizeTone: 0.3, subCircuits: 0.5,
      partRules: [likely('connectors', 2), likely('capacitors', 1.5)],
      exotics: [],
      ...stacked([{ id: 'cpu', role: 'processor', size: [0.45, 0.5], at: [0.5, 0.45] }]),
    },
  },
  {
    id: 'nixie',
    label: 'Nixie clock',
    note: 'A front panel of Nixie tubes on standoffs over a through-hole driver board with its high-voltage supply.',
    values: {
      ...MIX, mixLogic: 0.5, mixPower: 0.4, mixPassives: 0.3, mixCore: -0.5,
      era: 0.85, techGroups: 0.5, alignment: -0.8, repetition: 0.4, spacing: 1.2, connectors: 0.8, sizeTone: 0.3, subCircuits: 0.4,
      partRules: [likely('resistors', 1.5), likely('transistors', 1.5)],
      exotics: ['nixies'],
      ...stacked([{ id: 'panel', role: 'panel', size: [0.85, 0.8], at: [0.5, 0.5] }]),
    },
  },
];

/** The board type whose settings the drawing has, or undefined once any of them was moved. */
export function boardTypeOf(set: Settings): BoardType | undefined {
  return BOARD_TYPES.find((t) => BOARD_TYPE_KEYS.every((k) => JSON.stringify(set[k]) === JSON.stringify(t.values[k])));
}

/** A copy of a board type's settings, safe to put into the drawing's. */
export const boardTypeValues = (t: BoardType): BoardTypeValues => structuredClone(t.values);
