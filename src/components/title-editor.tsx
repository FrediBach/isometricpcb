import { useRef, useState, type PointerEvent } from 'react';
import type { RenderResult } from '../app/renderer';
import { apply, invert } from '../image-map';
import { letter } from '../lettering';

type Point = [number, number];
const fraction = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;

/** Move the two lines as a unit on the displayed board. Only the drop asks the worker to redraw. */
export function TitleEditor({ result, position, onMove }: { result: RenderResult; position: Point; onMove: (x: number, y: number) => void }) {
  const drag = useRef<{ id: number; offset: Point } | null>(null);
  const [draft, setDraft] = useState<Point | null>(null);
  const { sheet, size, projection, title } = result;
  const [x, y] = draft ?? position;
  const cx = (x - 0.5) * size[0], cy = (0.5 - y) * size[1];
  const w = title?.width ?? 6, h = title?.height ?? 4;
  // Keep the lettering under the handle while the worker draws the new position.
  const waiting = title && (Math.abs(cx - title.cx) > 0.001 || Math.abs(cy - title.cy) > 0.001);
  const showGuideText = draft || waiting || !result.titleVisible;

  const point = (e: PointerEvent<SVGSVGElement>): Point => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse());
    return apply(invert(projection), p.x, p.y);
  };
  const requested = (p: Point, offset: Point): Point => [
    fraction(0.5 + (p[0] + offset[0]) / size[0]), fraction(0.5 - (p[1] + offset[1]) / size[1]),
  ];
  const begin = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || drag.current) return;
    const p = point(e);
    const grab = Math.abs(p[0] - cx) <= w / 2 && Math.abs(p[1] - cy) <= h / 2;
    const offset: Point = grab ? [cx - p[0], cy - p[1]] : [0, 0];
    drag.current = { id: e.pointerId, offset };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft(requested(p, offset));
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id === e.pointerId) setDraft(requested(point(e), drag.current.offset));
  };
  const end = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    if (e.type === 'pointerup') onMove(...requested(point(e), drag.current.offset));
    drag.current = null;
    setDraft(null);
  };

  return (
    <svg className="absolute inset-0 size-full touch-none cursor-crosshair text-signal" viewBox={`0 0 ${sheet[0]} ${sheet[1]}`}
      aria-label="Place the board title" data-no-pick onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <g transform={`matrix(${projection.join(' ')}) translate(${cx} ${cy})`}>
        <rect x={-w / 2} y={-h / 2} width={w} height={h} fill="transparent" stroke="currentColor" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" className={draft ? 'cursor-grabbing' : 'cursor-grab'} />
        {showGuideText && title?.lines.map((t, i) =>
          <g key={i} transform={`translate(${t.x - title.cx} ${t.y - title.cy}) scale(${t.dx} ${-t.dx})`}>
            {letter(t.text, 0, 0, { h: t.h, align: t.align, track: 0.3 }).map((line, k) =>
              <polyline key={k} points={line.join(' ')} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />)}
          </g>)}
      </g>
    </svg>
  );
}
