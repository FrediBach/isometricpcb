import { describe, expect, test } from 'vitest';
import { Camera, viewMap } from '@/camera';
import type { Target } from '@/image-read';
import { layout, panelCount, panelLabel, panelOrigin } from '@/panels';
import { REFERENCE_SETTINGS, type Settings } from '@/settings';
import { viewCamera, viewTarget } from '@/views';

const set: Settings = {
  ...structuredClone(REFERENCE_SETTINGS),
  sheet: 'a4',
  panelMode: 'views',
  panelCols: 3,
  panelRows: 2,
  panelGap: 30,
  views: [{ x: 0.5, y: 0.5, zoom: 1 }, { x: 0.3, y: 0.7, zoom: 2.5 }],
};

describe('views', () => {
  test('hang in a row, a sheet each, whatever the tiles are set to', () => {
    const l = layout(set);
    expect(l.mode).toBe('views');
    expect([l.cols, l.rows]).toEqual([2, 1]);
    expect(l.wall).toEqual([2 * 297 + 30, 210]);
    expect(panelOrigin(l, 1)).toEqual([327, 0]);
    expect(panelLabel(l, 1)).toEqual({ title: 'view 2 of 2', file: '-view-2' });
    expect(panelLabel(layout({ ...set, panelMode: 'tiles' }), 4)).toEqual({ title: 'sheet 5 of 6 (row 2, column 2)', file: '-row-2-column-2' });
  });

  test('lay the board out on one sheet', () => {
    const cam = new Camera(set);
    const one = new Camera({ ...set, panelMode: 'tiles', panelCols: 1, panelRows: 1 });
    expect(panelCount(cam.layout)).toBe(1);
    expect([cam.rect, cam.s, cam.cx, cam.cy]).toEqual([one.rect, one.s, one.cx, one.cy]);
  });

  test('a view is the 1× drawing scaled about its point, with its point in the middle', () => {
    const base = new Camera(set);
    const v = set.views[1];
    const cam = viewCamera(base, set, v);
    const { k, dx, dy, at } = viewMap(base, v);
    expect(k).toBe(2.5);
    expect(cam.s).toBeCloseTo(base.s * 2.5, 9);
    // The view's point lands in the middle of the drawing area.
    expect(cam.sx(...at)).toBeCloseTo(base.cx, 6);
    expect(cam.sy(...at, 0)).toBeCloseTo(base.cy, 6);
    for (const [x, y, z] of [[0, 0, 0], [30, -12, 4], [-55, 20, 9]]) {
      expect(cam.sx(x, y)).toBeCloseTo(k * base.sx(x, y) + dx, 6);
      expect(cam.sy(x, y, z)).toBeCloseTo(k * base.sy(x, y, z) + dy, 6);
      // Ground and depth agree with the moved projection.
      const [gx, gy] = cam.ground(cam.sx(x, y), cam.sy(x, y, 0));
      expect(gx).toBeCloseTo(x, 6);
      expect(gy).toBeCloseTo(y, 6);
      expect(cam.groundDepth(cam.sy(x, y, 0))).toBeCloseTo(cam.depth(x, y, 0), 6);
    }
  });

  test("a view reads the picture's target where the 1× drawing does", () => {
    const base = new Camera(set);
    const v = set.views[1];
    const cam = viewCamera(base, set, v);
    const { k, dx, dy } = viewMap(base, v);
    const t = { x0: 10, y0: 12, cell: 0.5, W: 400, H: 300 } as Target;
    const moved = viewTarget(base, cam, t);
    // A cell's corner lands where the 1× drawing's sheet point does on the view's sheet.
    expect(moved.cell).toBeCloseTo(0.5 * k, 9);
    expect(moved.x0).toBeCloseTo(k * t.x0 + dx, 6);
    expect(moved.y0).toBeCloseTo(k * t.y0 + dy, 6);
  });
});
