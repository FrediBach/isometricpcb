import { describe, expect, test } from 'vitest';
import { DEFAULT_SETUP, fromMachine, layerCode, machine, type PenLayer, type PlotterSetup } from '@/gcode';
import { LIFT_SECONDS, measure } from '@/plot';
import { along, follow, moment, timeAt, timeline } from '@/rehearsal';

const layer = (pen: number, lines: number[][]): PenLayer => ({ pen, label: `Pen ${pen}`, color: '#000000', lines });
const speed = 10;
const a = layer(0, [
  [10, 0, 20, 0],
  [20, 10, 20, 30, 40, 30],
]);
const b = layer(3, [[5, 5, 5, 15]]);

describe('timeline', () => {
  test('takes as long as measure() says, pen by pen and in all', () => {
    const tl = timeline([{ panel: 0, at: [0, 0], layers: [a, b] }], speed);
    expect(tl.runs).toHaveLength(2);
    expect(tl.runs[0].end - tl.runs[0].start).toBeCloseTo(measure(a.lines, speed).seconds, 9);
    expect(tl.runs[1].end - tl.runs[1].start).toBeCloseTo(measure(b.lines, speed).seconds, 9);
    expect(tl.seconds).toBeCloseTo(measure(a.lines, speed).seconds + measure(b.lines, speed).seconds, 9);
  });

  test('runs the sheets of a set one after another, each from its own corner', () => {
    const tl = timeline(
      [
        { panel: 0, at: [0, 0], layers: [a] },
        { panel: 1, at: [300, 0], layers: [a] },
      ],
      speed,
    );
    expect(tl.runs.map((r) => [r.panel, r.at[0]])).toEqual([
      [0, 0],
      [1, 300],
    ]);
    expect(tl.runs[1].start).toBeCloseTo(tl.runs[0].end, 9);
    expect(tl.runs[1].end - tl.runs[1].start).toBeCloseTo(tl.runs[0].end - tl.runs[0].start, 9);
  });
});

describe('moment', () => {
  const tl = timeline([{ panel: 0, at: [0, 0], layers: [a, b] }], speed);
  const run = tl.runs[0];

  test('starts at the origin with nothing drawn, travelling to the first stroke', () => {
    const c = moment(tl, 0);
    expect(c).toMatchObject({ run: 0, stroke: 0, part: 0, pos: [0, 0], from: [0, 0] });
  });

  test('is halfway along a stroke halfway through drawing it', () => {
    const c = moment(tl, (run.down[0] + run.up[0]) / 2);
    expect(c.stroke).toBe(0);
    expect(c.part).toBeCloseTo(0.5, 9);
    expect(c.pos![0]).toBeCloseTo(15, 9);
    expect(c.from).toBeNull();
  });

  test('travels from the end of one stroke to the start of the next', () => {
    const arrive = run.down[1] - LIFT_SECONDS;
    const c = moment(tl, (run.up[0] + arrive) / 2);
    expect(c.stroke).toBe(1);
    expect(c.from).toEqual([20, 0]);
    expect(c.pos![0]).toBeCloseTo(20, 9);
    expect(c.pos![1]).toBeCloseTo(5, 9);
  });

  test('goes home after the last stroke, then moves to the next pen', () => {
    expect(moment(tl, (run.up[1] + run.end) / 2)).toMatchObject({ run: 0, stroke: 2 });
    expect(moment(tl, run.end).run).toBe(1);
    expect(moment(tl, tl.seconds + 1).run).toBe(2);
  });

  test('timeAt() reads the clock back from a cursor', () => {
    for (const t of [0.5, run.down[1] + 0.7, tl.runs[1].down[0] + 0.2]) {
      const c = moment(tl, t);
      if (c.part > 0) expect(timeAt(tl, c)).toBeCloseTo(t, 9);
    }
    expect(timeAt(tl, moment(tl, tl.seconds))).toBe(tl.seconds);
  });
});

describe('along', () => {
  test('cuts a polyline by length', () => {
    const { line, pos } = along([0, 0, 10, 0, 10, 10], 0.75);
    expect(line).toEqual([0, 0, 10, 0, 10, 5]);
    expect(pos).toEqual([10, 5]);
  });
});

describe('follow', () => {
  const starts: number[] = [];
  layerCode(a, [100, 100], DEFAULT_SETUP, 600, starts);

  test('layerCode() records where each stroke starts', () => {
    const code = layerCode(a, [100, 100], DEFAULT_SETUP, 600);
    expect(starts).toEqual([0, 4]);
    expect(code[starts[1]]).toMatch(/^G0 X20 Y10$/);
  });

  test('finds the stroke the pen is drawing, behind the lines GRBL has taken', () => {
    expect(follow(a.lines, starts, 9, [30, 30], true)).toEqual({ stroke: 1, part: expect.closeTo(30 / 40, 9) });
    expect(follow(a.lines, starts, 9, [14, 0], true)).toEqual({ stroke: 0, part: expect.closeTo(0.4, 9) });
  });

  test('with the pen up, it is on the way into a stroke, or home', () => {
    expect(follow(a.lines, starts, 9, [20, 4], false).stroke).toBe(1);
    expect(follow(a.lines, starts, 9, [5, 0], false).stroke).toBe(0);
    expect(follow(a.lines, starts, 10, [20, 15], false).stroke).toBe(2);
  });
});

describe('fromMachine', () => {
  const sheet: [number, number] = [297, 210];
  const setups: PlotterSetup[] = [
    DEFAULT_SETUP,
    { ...DEFAULT_SETUP, corner: 'bottom-left' },
    { ...DEFAULT_SETUP, turn: true },
    { ...DEFAULT_SETUP, corner: 'bottom-left', turn: true },
  ];
  test.each(setups)('undoes machine() for %o', (setup) => {
    const to = machine(sheet, setup);
    const back = fromMachine(sheet, setup);
    const [X, Y] = to(31.5, 72.25);
    const [x, y] = back(X, Y);
    expect(x).toBeCloseTo(31.5, 9);
    expect(y).toBeCloseTo(72.25, 9);
  });
});
