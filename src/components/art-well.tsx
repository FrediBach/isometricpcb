import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/lib/utils';
import { readSvg, type ArtGeometry } from '../art';
import { fitImage } from '../image-fit';
import type { Settings } from '../settings';

type Rect = [number, number, number, number];

type Props = {
  /** An imported SVG or the geometry of a generated design. */
  source: string | ArtGeometry;
  /** The picture as the image well shows it, and its size; null while there is none. */
  picture: { url: string; w: number; h: number } | null;
  /** The board, or the drawing area when the board runs past it, mm. */
  rect: Rect;
  set: Pick<Settings, 'imageFit' | 'imageFocus' | 'artX' | 'artY' | 'artSize' | 'artTurn' | 'artLine'>;
  onMove: (x: number, y: number) => void;
};

/** Arrow keys move the artwork by this share of the picture; with Shift, by more. */
const NUDGE = 0.005;
const SHOVE = 0.05;

/** The artwork's shapes as SVG path data, each with its paint, in the units `readSvg()` gives. */
function paths(geo: ArtGeometry) {
  return geo.shapes.map((s) => ({
    d: s.paths.map((p, i) => `M${p.map((v) => v.toFixed(4)).join(' ')}${s.closed[i] ? 'Z' : ''}`).join(''),
    fill: s.fill,
    stroke: s.stroke,
    width: s.width,
  }));
}

const PAINT = { dark: 'var(--foreground)', light: 'var(--card)' } as const;

/** Draw the same paths in the position well and at reading size in the library. */
export function ArtPreview({ geo, line = 1 }: { geo: ArtGeometry; line?: number }) {
  const shapes = useMemo(() => paths(geo), [geo]);
  return (
    <svg viewBox={`${-geo.w / 2} ${-geo.h / 2} ${geo.w} ${geo.h}`} className="block size-full overflow-visible" aria-hidden>
      {shapes.map((s, i) => (
        <path
          key={i}
          d={s.d}
          fillRule="evenodd"
          fill={s.fill ? PAINT[s.fill] : 'none'}
          stroke={s.stroke ? PAINT[s.stroke] : 'none'}
          strokeWidth={s.width * line}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

/**
 * The artwork over the picture, where it will lie on the board, as the reader lays it: dark paint
 * in ink, light paint cutting it away. Drag it, or use the arrow keys, to move it.
 */
export function ArtWell({ source, picture, rect, set, onMove }: Props) {
  const geo = useMemo(() => {
    if (typeof source !== 'string') return source;
    try {
      return readSvg(source);
    } catch {
      return null;
    }
  }, [source]);
  const frame = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; from: [number, number]; now: [number, number] } | null>(null);
  const [x0, y0, x1, y1] = rect;
  const W = x1 - x0, H = y1 - y0;
  // Where the picture lies, and the part of it that shows: the artwork's size is a share of that.
  const placed = fitImage(rect, picture?.w ?? W, picture?.h ?? H, set.imageFit, set.imageFocus);
  const vw = Math.min(placed.x + placed.w, x1) - Math.max(placed.x, x0), vh = Math.min(placed.y + placed.h, y1) - Math.max(placed.y, y0);
  const L = set.artSize * Math.max(0.01, Math.min(vw, vh));
  const [ax, ay] = drag?.now ?? [set.artX, set.artY];
  const cx = placed.x + ax * placed.w, cy = placed.y + ay * placed.h;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  /** Pointer movement in px as a share of the picture's width and height. */
  const share = (dx: number, dy: number): [number, number] => {
    const mm = W / (frame.current?.clientWidth || 1);
    return [(dx * mm) / placed.w, (dy * mm) / placed.h];
  };

  function down(e: PointerEvent<HTMLDivElement>): void {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ x: e.clientX, y: e.clientY, from: [set.artX, set.artY], now: [set.artX, set.artY] });
  }
  function move(e: PointerEvent<HTMLDivElement>): void {
    if (!drag) return;
    const [dx, dy] = share(e.clientX - drag.x, e.clientY - drag.y);
    setDrag({ ...drag, now: [clamp(drag.from[0] + dx), clamp(drag.from[1] + dy)] });
  }
  function up(): void {
    if (!drag) return;
    setDrag(null);
    if (drag.now[0] !== set.artX || drag.now[1] !== set.artY) onMove(drag.now[0], drag.now[1]);
  }
  function key(e: KeyboardEvent<HTMLDivElement>): void {
    const step = e.shiftKey ? SHOVE : NUDGE;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    onMove(clamp(set.artX + d[0]), clamp(set.artY + d[1]));
  }

  return (
    <div
      ref={frame}
      role="group"
      aria-label="Where the artwork lies. Drag it or use the arrow keys to move it."
      tabIndex={0}
      onKeyDown={key}
      className="relative mb-3 w-full touch-none overflow-hidden rounded-md border border-input bg-card outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
      style={{ aspectRatio: `${W} / ${H}` }}
    >
      {picture && (
        <img
          src={picture.url}
          alt=""
          draggable={false}
          className="pointer-events-none absolute max-w-none opacity-35"
          style={{ left: pct(placed.x - x0, W), top: pct(placed.y - y0, H), width: pct(placed.w, W), height: pct(placed.h, H) }}
        />
      )}
      {geo && (
        <div
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className={cn('absolute', drag ? 'cursor-grabbing' : 'cursor-grab', typeof source !== 'string' && 'bg-card/90 outline-1 outline-offset-2 outline-primary/60')}
          style={{
            left: pct(cx - x0 - (geo.w * L) / 2, W),
            top: pct(cy - y0 - (geo.h * L) / 2, H),
            width: pct(geo.w * L, W),
            height: pct(geo.h * L, H),
            transform: `rotate(${-set.artTurn}deg)`,
          }}
        >
          <ArtPreview geo={geo} line={typeof source === 'string' ? set.artLine : Math.max(2, set.artLine)} />
        </div>
      )}
    </div>
  );
}
