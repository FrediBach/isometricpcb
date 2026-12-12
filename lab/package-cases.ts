import { CHIPS, GULLS } from '@/footprints';
import { PARTS, type PartSpec } from '@/part-rules';

/** Every kind of part in a typical size. */
export const KINDS: [string, number[]][] = [
  ...Object.values(CHIPS).flatMap((c) => [0, 1, 2, 3].map((cls) => ['chip', [...c, cls]] as [string, number[]])),
  ...Object.values(GULLS).map((g) => ['gull', [...g]] as [string, number[]]),
  ['sot', [3]], ['sot', [5]], ['sot', [6]], ['sot223', []], ['dpak', []], ['qfn', [5, 0.9, 0.5, 5]], ['bga', [17, 13, 1.9]],
  ['can', [6.3, 5.4]], ['radial', [8, 14.8, 5]], ['inductor', [10, 5]], ['crystal', [11.4, 4.7, 3.6, 0]], ['crystal', [3.2, 2.5, 0.8, 1]],
  ['trimmer', []], ['sip', [4]], ['dip-switch', [4]], ['toroid', []],
  ['slide-switch', []], ['mic', []], ['to92', []], ['film', []],
  ['ffc', []], ['drum-inductor', []], ['seven-segment', []], ['photoresistor', []],
  ['radio-module', []], ['reflective-sensor', []], ['encoder', []], ['loop-tp', []],
  ['coax', []], ['tantalum', []], ['opto-slot', []], ['sounder', []],
  ['led-th', [3]], ['led-th', [5]], ['dip', [16, 1]], ['zif', [40, 1]], ['zif', [28, 0]], ['pot', []], ['toggle', []], ['tact-ra', []],
  ['cell', [0]], ['cell', [1]], ['coin', [1]], ['piezo', []],
  ['diode', [4.3, 2.6, 2.1]], ['switch', [6, 5, 3.5]], ['header', [8, 2]], ['usbc', []], ['usba', []], ['rj45', []], ['jack', []],
  ['header', [6, 2, 1]], ['header', [8, 1, 1]], ['to220', [1]], ['to92', [1]], ['crystal', [11, 4.65, 13.5, 2]], ['crystal', [6, 2, 2, 3]],
  ['axial', [5.2, 2.7, 10.16, 1]], ['axial', [3.8, 1.8, 7.62, 2]], ['trimmer', [1]], ['switch', [12, 7.3, 0, 1]], ['bga', [17, 13, 1.9, 1]],
  ['encoder', [1]], ['pot', [1]], ['jst', [4, 1]],
  ['valve', [0]], ['valve', [1]], ['nixie', [3, 0]], ['nixie', [7, 1]], ['vfd', []], ['air-variable', []], ['core-memory', [8]], ['core-memory', [12]],
  ['air-coil', [6, 2.5]], ['air-coil', [9, 3.2]], ['die', [4, 8]], ['die', [6, 12]], ['die', [5, 10, 1]],
  ['dekatron', [0]], ['dekatron', [13]], ['relay', [1]], ['relay', [2]], ['crystal-detector', []], ['ferrite-rod', [40, 4]], ['ferrite-rod', [56, 5]],
  ['spiderweb-coil', [11]], ['spiderweb-coil', [16]],
  ['eprom', [24]], ['eprom', [28]],
  ['wafer-switch', [2]], ['wafer-switch', [3]],
  ['reed-switch', [10]], ['reed-switch', [14]],
  ['humidity-sensor', [7]], ['humidity-sensor', [11]],
  ['filament-lamp', [3]], ['filament-lamp', [5]],
  ['pot-core', [14]], ['pot-core', [20]],
  ['moving-meter', [20]], ['moving-meter', [26]],
  ['flip-dot', [2.54]], ['flip-dot', [3.5]],
  ['magic-eye', [16]], ['magic-eye', [20]],
  ['camera', [14]], ['camera', [18]],
  ['pir', [12]], ['pir', [16]],
  ['ultrasonic', [10]], ['ultrasonic', [16]],
  ['fan', [20]], ['fan', [25]],
  ['speaker', [16]], ['speaker', [23]],
  ['vibration-motor', [6]], ['vibration-motor', [8]],
  ['optical-encoder', [16]], ['optical-encoder', [22]],
  ['transformer', [18]], ['transformer', [24]],
  ['spring-tank', [38]], ['spring-tank', [50]],
  ['jst', [4]], ['terminal', [3]], ['sdslot', []], ['to220', []], ['dip', [16]], ['axial', [6.3, 2.4, 10.16]], ['disc', [5]], ['coin', []], ['tp', [1.5]],
];

/** Every catalogue size, placement-only package and heat-sink assembly for the contact sheets. */
export function packageCases(): PartSpec[] {
  const sinks = [{ kind: 'gull', size: [...GULLS['LQFP-144']] }, { kind: 'bga', size: [17, 13, 1.9] },
    { kind: 'dpak', size: [] }, { kind: 'to220', size: [] }].map(p => ({ ...p, sink: true }));
  const cases: PartSpec[] = [...Object.values(PARTS).flat(), ...KINDS.map(([kind, size]) => ({ kind, size })), ...sinks];
  const unique = new Map(cases.map(p => [[p.kind, ...p.size, p.sink ? 'sink' : ''].join('/'), p]));
  return [...unique.values()].sort((a, b) => a.kind.localeCompare(b.kind) || (a.size[0] ?? 0) - (b.size[0] ?? 0));
}
