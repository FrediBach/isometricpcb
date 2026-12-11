/**
 * The board rules on plain pictures and the app's defaults, and how a picture's tone fills the
 * board. The rules themselves are in test/support/board-rules.ts; layout-steered.test.ts checks
 * them under masks, pins, component rules and routing styles. See docs/board-rules.md.
 */
import { expect, test } from 'vitest';
import type { Board } from '@/board';
import { boardScene } from '@/scene';
import { fixturePicture, PICTURES } from '../support/pictures';
import { APP, boardRules, set, type LayoutCase } from '../support/board-rules';

const CASES: LayoutCase[] = [
  ['astronaut', () => fixturePicture('astronaut'), {}],
  ['astronaut, app defaults', () => fixturePicture('astronaut'), APP],
  ['landscape, app defaults', PICTURES.landscape, APP],
  ['astronaut, long routing', () => fixturePicture('astronaut'), { routing: 12 }],
  ['gradient', PICTURES.gradient, { bearing: 0 }],
  ['disc, through-hole', PICTURES.disc, { era: 1, zoom: 3 }],
  ['disc, through-hole supply branches', PICTURES.disc, { era: 1, zoom: 3, routing: 12 }],
  ['stripes, past the edge', PICTURES.stripes, { boardEdge: false }],
  ['landscape, dense and close', PICTURES.landscape, { density: 1, zoom: 4, routing: 2 }],
];

boardRules(CASES);

test('a darker picture lays down a busier board', () => {
  const light = PICTURES.gradient();
  const plain = (v: number) => ({ ...light, id: `plain-${v}`, rgba: new Uint8ClampedArray(light.rgba.length).map((_, i) => (i % 4 === 3 ? 255 : v)) });
  // Flat pictures keep how light they are, so one is light and the other dark.
  const ink = (b: Board) => b.parts.length + b.traces.length + b.plan.fill.reduce((a, f) => a + f, 0) + b.plan.pour.reduce((a, f) => a + f, 0);
  const pale = boardScene(plain(230), set(plain(230))).board;
  const dark = boardScene(plain(40), set(plain(40))).board;
  expect(ink(dark)).toBeGreaterThan(ink(pale) * 2);
});
