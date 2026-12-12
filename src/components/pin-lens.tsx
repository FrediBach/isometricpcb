import { useEffect, useRef, useState } from 'react';
import { MinusIcon, PlusIcon } from 'lucide-react';
import { apply, scaleOf } from '../image-map';
import { edgeOnSheet, isBlock, isEdge, isOnPart, PIN_KINDS, pinName } from '../image-pins';
import type { PinEditing } from './pin-layer';

/** The lens's side on screen, px. */
const SIZE = 232;
/** How far each zoom step goes, and the narrowest and widest the lens looks, sheet mm. */
const STEP = 2;
const SPAN: [number, number] = [2, 240];
/** The gap the crosshair leaves round the pin's point, and its arms, as shares of the lens. */
const GAP = 0.06;
const ARM = 0.1;

/**
 * Where the lens looks, sheet mm: the pin's point (on the board's edge for a connector), the span
 * it frames at first, and a block pin's circle. It frames a block pin's whole circle, the part
 * under a pin that changes or reseeds it and its neighbours, and the parts round anything else.
 */
function frameOf({ pins, selected, map }: PinEditing): { cx: number; cy: number; framing: number; ring: number } {
  const pin = pins.find((p) => p.id === selected);
  if (!pin) return { cx: 0, cy: 0, framing: 24, ring: 0 };
  const edge = isEdge(pin.kind) ? edgeOnSheet(map, pin) : null;
  if (edge) return { cx: edge.x, cy: edge.y, framing: 32, ring: 0 };
  const [sx, sy] = apply(map.toSheet, pin.x * map.w, pin.y * map.h);
  // Sheet mm per picture pixel, on average: on the board a circle is seen as an ellipse.
  const short = Math.min(map.w, map.h) * scaleOf(map.toSheet);
  if (isBlock(pin.kind)) return { cx: sx, cy: sy, framing: 2.4 * (pin.r + pin.feather / 2) * short, ring: pin.r * short };
  return { cx: sx, cy: sy, framing: isOnPart(pin.kind) ? 10 : PIN_KINDS[pin.kind].stage === 'hole' ? 16 : 24, ring: 0 };
}

type Props = {
  pinning: PinEditing;
  drawing: string | undefined;
  pens: string[];
  mono: boolean;
  /** In views mode, the 1× drawing onto the first sheet, where the lens looks. */
  view?: { k: number; dx: number; dy: number } | null;
};

/**
 * A close-up of the drawing under the pin being edited, in the corner of the preview, so the
 * pin's symbol doesn't hide what it changes. It frames a block pin's circle and a point pin's
 * surroundings; the crosshair leaves the point itself clear. Key it on the pin, so each pin
 * starts at its own framing.
 */
export function PinLens({ pinning, drawing, pens, mono, view }: Props) {
  const ink = useRef<HTMLDivElement>(null);
  const { pins, selected } = pinning;
  const pin = pins.find((p) => p.id === selected);
  const [zoom, setZoom] = useState(1);
  const { cx, cy, framing, ring } = frameOf(pinning);
  const k = view?.k ?? 1;
  const span = Math.max(SPAN[0], Math.min(SPAN[1], framing / zoom));
  // Under views, the same patch of board as the first sheet shows it.
  const [lx, ly, ls] = view ? [k * cx + view.dx, k * cy + view.dy, k * span] : [cx, cy, span];
  const box = `${lx - ls / 2} ${ly - ls / 2} ${ls} ${ls}`;

  // The drawing's own copy, parsed as the preview's is, framed round the pin.
  useEffect(() => {
    const el = ink.current!;
    if (!drawing) {
      el.replaceChildren();
      return;
    }
    const doc = new DOMParser().parseFromString(drawing, 'image/svg+xml');
    const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.style.width = svg.style.height = '100%';
    el.replaceChildren(svg);
  }, [drawing]);

  useEffect(() => {
    ink.current!.querySelector('svg')?.setAttribute('viewBox', box);
  }, [box, drawing]);

  // Pen colours follow the preview's without a redraw.
  useEffect(() => {
    const svg = ink.current!.querySelector('svg');
    if (!svg || mono) return;
    pens.forEach((c, i) => svg.querySelector<SVGGElement>(`#pen-${i + 1}`)?.setAttribute('stroke', c));
  }, [pens, mono, drawing]);

  const circle = ring / span;
  const name = pin ? pinName(pin, pins) : '';
  const zoomButton = 'grid size-6 place-items-center rounded-[4px] text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';
  return (
    <figure
      data-no-pick
      hidden={!pin}
      className="absolute right-3 bottom-3 m-0 overflow-hidden rounded-md border bg-card shadow-[0_16px_48px_rgb(0_0_0/0.35)]"
      style={{ width: `min(${SIZE}px, 40vw)` }}
    >
      <div className="relative aspect-square bg-paper">
        <div ref={ink} role="img" aria-label={`Close-up of the drawing under ${name}`} className="absolute inset-0" />
        <svg aria-hidden viewBox="0 0 1 1" className="pointer-events-none absolute inset-0 size-full">
          {[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => (
            <line key={`${dx}${dy}`} x1={0.5 + dx * GAP} y1={0.5 + dy * GAP} x2={0.5 + dx * (GAP + ARM)} y2={0.5 + dy * (GAP + ARM)} className="stroke-signal" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          ))}
          {circle > 0 && circle < 0.5 && <circle cx={0.5} cy={0.5} r={circle} fill="none" className="stroke-signal" strokeOpacity={0.6} strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        </svg>
      </div>
      <figcaption className="flex items-center gap-1 border-t px-2 py-1">
        <span className="micro mr-auto truncate">{name}</span>
        <span className="readout text-[11px] text-muted-foreground">{span < 10 ? span.toFixed(1) : Math.round(span)} mm</span>
        <button type="button" className={zoomButton} aria-label="Zoom out" title="Zoom out" disabled={span >= SPAN[1]} onClick={() => setZoom((z) => z / STEP)}>
          <MinusIcon />
        </button>
        <button type="button" className={zoomButton} aria-label="Zoom in" title="Zoom in" disabled={span <= SPAN[0]} onClick={() => setZoom((z) => z * STEP)}>
          <PlusIcon />
        </button>
      </figcaption>
    </figure>
  );
}
