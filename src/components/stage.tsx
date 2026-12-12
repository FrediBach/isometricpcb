import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { DownloadIcon, Maximize2Icon, Minimize2Icon, PenToolIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { ToggleKey } from '@/components/ui/toggle-key';
import { cn } from '@/lib/utils';
import { metres, minutes, MONO_INK, num } from '../app/model';
import { usePlotActivity } from '../app/plot-activity';
import type { RenderResult, RenderStatus } from '../app/renderer';
import type { Placed } from '../image-fit';
import { panelCount, panelOrigin, type Layout } from '../panels';
import { PEN_NAMES } from '../settings';
import emptyBoard from './empty-board.svg';
import { DrawingProgress } from './drawing-progress';
import { PlanLayer, PlanLegend } from './plan-layer';
import type { PlanView } from '../worker';
import { PenDot } from './title-block';
import { MaskEditor, type MaskEditing } from './mask-editor';
import { PinLayer, type PinEditing } from './pin-layer';
import { TitleEditor } from './title-editor';
import { PinLens } from './pin-lens';
import { Rehearsal } from './rehearsal';
import { CompareLayer } from './snapshots';
import type { CompareMode, Shown } from '../app/use-snapshots';
import { apply } from '../image-map';
import { onEdge } from '../image-pins';

export type Zoom = 'fit' | '0.5' | '1' | '2';

/**
 * The preview's views: the image laid over it, the drawing blurred to its tone, the plan the
 * board was laid out on, the plot played on the sheet, and the filmstrip of kept drawings.
 */
export type Views = { overlay: boolean; squint: boolean; plan: boolean; rehearse: boolean; snapshots: boolean };

const VIEW_KEY = 'w-auto grow justify-center @max-[1060px]:gap-1.5 @max-[1060px]:px-1.5 @max-[440px]:px-1 @max-[440px]:text-xs @max-[370px]:col-span-2 @max-[370px]:nth-[n+4]:col-span-3';
const TEXT_BUTTON = 'rounded-sm text-[13px] text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50';

type ToolbarProps = {
  zoom: Zoom;
  onZoom: (z: Zoom) => void;
  /** Whether the preview fills the window, with the side and bottom panels hidden. */
  full: boolean;
  onFull: (full: boolean) => void;
  status: RenderStatus;
  canDownload: boolean;
  /** How many sheets the drawing on show is split over: a set downloads as a ZIP of one SVG each. */
  sheets: number;
  onDownload: () => void;
  onAbout: () => void;
  /** The views laid over the preview, and turning one on or off. */
  look?: { views: Views; onView: (view: keyof Views, on: boolean) => void };
};

/** A short lamp label leaves room for the keys. Always announce the full drawing status. */
function DrawingStatus({ status, canDownload }: Pick<ToolbarProps, 'status' | 'canDownload'>) {
  const ready = status.state === 'idle' && canDownload;
  const label = { idle: ready ? 'Ready' : 'Idle', working: 'Busy', error: 'Error' }[status.state];
  const message = status.text || label;
  return (
    <span role="status" title={message} className={cn('readout @container/status flex min-w-12 flex-1 items-center gap-2 text-[11px] text-muted-foreground @[900px]:justify-end', status.state === 'error' && 'text-destructive')}>
      <span
        aria-hidden
        className={cn(
          'size-1.5 shrink-0 rounded-full transition-colors',
          status.state === 'working' && 'bg-signal motion-safe:[animation:lamp_1s_ease-in-out_infinite]',
          status.state === 'idle' && (ready ? 'bg-live' : 'bg-muted-foreground/60'),
          status.state === 'error' && 'bg-destructive',
        )}
      />
      <span className="truncate @max-[210px]/status:sr-only">{message}</span>
      <span aria-hidden className="@[210px]/status:hidden">{label}</span>
    </span>
  );
}

/** Preview controls and the export action share the dark strip above the sheet. */
export function Toolbar({ zoom, onZoom, full, onFull, status, canDownload, sheets, onDownload, onAbout, look }: ToolbarProps) {
  return (
    <div className="dark flex min-h-17 flex-wrap items-center gap-x-2 gap-y-2 border-b bg-background px-3 py-2.5 text-foreground @[1060px]:gap-x-3 @[1060px]:px-5">
      <div className="flex items-center gap-2 @max-[640px]:w-full">
        <span className="micro mr-1 @min-[640px]:@max-[1060px]:hidden @max-[325px]:hidden">Preview</span>
        <Segmented
          aria-label="Preview zoom"
          value={zoom}
          onValueChange={onZoom}
          className="h-8 font-mono @max-[640px]:grow"
          items={[
            { value: 'fit', label: 'Fit' },
            { value: '0.5', label: '50%' },
            { value: '1', label: '100%' },
            { value: '2', label: '200%' },
          ]}
        />
        <Button
          variant="outline"
          size="icon"
          aria-label={full ? 'Exit full size' : 'Full size'}
          aria-pressed={full}
          title={full ? 'Exit full size (Esc)' : 'Full size'}
          onClick={() => onFull(!full)}
        >
          {full ? <Minimize2Icon /> : <Maximize2Icon />}
        </Button>
      </div>
      {look && (
        <div className="flex flex-wrap gap-1 @min-[640px]:border-l @min-[640px]:pl-2.5 @min-[1060px]:gap-1.5 @min-[1060px]:pl-4 @max-[900px]:grow @max-[640px]:w-full @max-[370px]:grid @max-[370px]:grid-cols-6">
          <ToggleKey pressed={look.views.overlay} onPressedChange={(on) => look.onView('overlay', on)} className={VIEW_KEY} title="Lay the image over the drawing, to see how they line up">
            Image
          </ToggleKey>
          <ToggleKey pressed={look.views.squint} onPressedChange={(on) => look.onView('squint', on)} className={VIEW_KEY} title="Blur the drawing, to see the light and dark it makes from a step away">
            Squint
          </ToggleKey>
          <ToggleKey pressed={look.views.plan} onPressedChange={(on) => look.onView('plan', on)} className={VIEW_KEY} title="Colour the drawing by the blocks the board was laid out in, to see why it is populated as it is">
            Plan
          </ToggleKey>
          <ToggleKey pressed={look.views.rehearse} onPressedChange={(on) => look.onView('rehearse', on)} className={VIEW_KEY} title="Play the plot on the sheet in plot order, pen by pen, before you start it; while a pen plots, follow it">
            Rehearse
          </ToggleKey>
          <ToggleKey pressed={look.views.snapshots} onPressedChange={(on) => look.onView('snapshots', on)} className={VIEW_KEY} title="Keep drawings you like, and compare the one on show with them">
            Snapshots
          </ToggleKey>
        </div>
      )}
      <div className="flex min-w-min flex-1 items-center gap-2.5 @min-[640px]:@max-[900px]:basis-full @[1060px]:gap-3">
        <DrawingStatus status={status} canDownload={canDownload} />
        <button type="button" onClick={onAbout} className={TEXT_BUTTON}>
          About
        </button>
        <Button variant="signal" size="lg" className="h-9 rounded-md px-3.5 disabled:opacity-60 @max-[960px]:px-2" disabled={!canDownload} onClick={onDownload} title={sheets > 1 ? `A ZIP of ${sheets} SVG files, one for each sheet` : undefined}>
          <DownloadIcon data-icon="inline-start" />
          {sheets > 1 ? `Download ${sheets} SVGs` : 'Download SVG'}
        </Button>
      </div>
    </div>
  );
}

type PreviewProps = {
  result: RenderResult | null;
  /** Size of the drawing, mm: the sheet, or the wall a set of sheets makes. */
  sheet: [number, number];
  /** How the drawing is split over sheets, each shown as its own sheet of paper with the gaps between them. */
  layout: Layout;
  zoom: Zoom;
  pens: string[];
  mono: boolean;
  status: RenderStatus;
  /** The image to lay over the drawing, where it lies on the sheet: flat on it, or on the board in perspective. */
  overlay?: Overlay | null;
  /** Blur the drawing to its tone, as seen from a step away. */
  squint?: boolean;
  /** The plan the board was laid out on, over the drawing. */
  plan?: PlanView | null;
  /** The mask being edited, over the drawing. */
  masking?: MaskEditing | null;
  /** The pin being edited, over the drawing; a click on the drawing moves it there. */
  pinning?: PinEditing | null;
  titlePosition?: [number, number];
  onTitleMove: (x: number, y: number) => void;
  /**
   * In views mode, where the first sheet shows the 1× drawing (`viewMap()`): the image, the plan
   * and the editors work in the 1× drawing's sheet mm and are laid over the first sheet through it.
   */
  firstView?: ViewMap | null;
  /** Play the plot on the sheet, or follow a running one. */
  rehearse?: boolean;
  /** Show only this pen, counted from 0. */
  solo?: number | null;
  /** Nib width, mm, for the rehearsal. */
  penWidth: number;
  /** A kept drawing to compare with, laid over the paper. */
  compare?: { shown: Shown; mode: CompareMode; at: number } | null;
  /** What docks under the stage, below the rehearsal's transport bar. */
  below?: ReactNode;
};

/** A 1× drawing's sheet mm onto a view's sheet: scaled by `k`, then moved by `dx`, `dy`. */
type ViewMap = { k: number; dx: number; dy: number };

/** The image over the preview: flat on the sheet as Fill or Fit put it, or on the board, with its corners on the sheet. */
export type Overlay = { url: string; placed: Placed; rect: [number, number, number, number] } | { url: string; corners: [number, number][] };

/** How far Squint blurs, mm on the sheet: about what arm's length does to a pen line. */
const SQUINT_MM = 1.5;

export function Preview({ result, sheet, layout, zoom, pens, mono, status, overlay, squint = false, plan, masking, pinning, titlePosition, onTitleMove, firstView, rehearse = false, solo = null, penWidth, compare, below }: PreviewProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const ink = useRef<HTMLDivElement>(null);
  // Where the rehearsal's transport bar goes, under the stage.
  const [dock, setDock] = useState<HTMLDivElement | null>(null);

  const drawing = result?.svg;
  const several = panelCount(layout) > 1;
  useEffect(() => {
    if (!drawing) {
      ink.current!.replaceChildren();
      return;
    }
    // Parse as XML rather than HTML: the SVG is our own output, and this keeps it out of the HTML parser.
    const doc = new DOMParser().parseFromString(drawing, 'image/svg+xml');
    const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
    // Over a set of sheets the paper colour belongs on the sheets, not on the gaps between them.
    paper.current!.style.setProperty('--sheet-paper', svg.style.backgroundColor || 'var(--paper)');
    if (several) svg.style.backgroundColor = '';
    ink.current!.replaceChildren(svg);
  }, [drawing, several]);

  // Pen colours change without redrawing: just restyle the preview layers.
  useEffect(() => {
    const svg = ink.current!.querySelector('svg');
    if (!svg || mono) return;
    pens.forEach((c, i) => svg.querySelector<SVGGElement>(`#pen-${i + 1}`)?.setAttribute('stroke', c));
  }, [pens, mono, drawing]);

  useSolo(ink, solo, drawing);

  useLayoutEffect(() => {
    const vp = viewport.current!;
    const layout = () => {
      const [w, h] = sheet;
      let scale: number;
      if (zoom === 'fit') {
        const pad = 48;
        scale = Math.min((vp.clientWidth - pad) / w, (vp.clientHeight - pad) / h);
      } else scale = Number(zoom) * (96 / 25.4);
      paper.current!.style.width = `${w * scale}px`;
      paper.current!.style.height = `${h * scale}px`;
      // Pixels per sheet mm, for anything sized on the sheet (Squint's blur).
      paper.current!.style.setProperty('--mm', `${scale}px`);
    };
    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [sheet, zoom]);

  usePinPick(paper, ink, masking ? null : pinning, firstView);

  const working = status.state === 'working';
  const rehearsing = rehearse && !!result;
  return (
    <div className="flex min-h-0 flex-col">
      <div className="relative min-h-0 flex-1">
        <div ref={viewport} className={cn('drill-grid absolute inset-0', zoom === 'fit' ? 'grid place-items-center overflow-hidden' : 'grid place-items-start overflow-auto p-6')}>
          <div
            ref={paper}
            title={result && pinning && !masking ? 'Click to move the selected pin here' : undefined}
            className={cn(
              'sheet relative transition-opacity duration-300',
              several ? 'overflow-visible' : cn('overflow-hidden', SHEET),
              // Fade the old drawing only once the progress card shows, so quick redraws don't flicker.
              working && 'opacity-55 delay-350',
            )}
          >
            {several && <Sheets layout={layout} sheet={sheet} />}
            {!result && <EmptySheet several={several} compare={compare} masking={masking} pinning={pinning} zoom={zoom} status={status} />}
            <div ref={ink} className="relative size-full" style={inkStyle(squint, rehearsing)} />
            <CompareLayer compare={rehearsing ? null : compare} filter={inkStyle(squint, false).filter} />
            {rehearsing && <Rehearsal result={result} solo={solo} pens={pens} mono={mono} penWidth={penWidth} dock={dock} />}
            <Over result={result} sheet={sheet} layout={layout} overlay={overlay} plan={plan} masking={masking} pinning={pinning} titlePosition={titlePosition} onTitleMove={onTitleMove} firstView={firstView} />
          </div>
        </div>
        {plan && <PlanLegend plan={plan} />}
        {pinning && !masking && <PinLens key={pinning.selected} pinning={pinning} drawing={drawing} pens={pens} mono={mono} view={firstView} />}
        <DrawingProgress status={status} />
      </div>
      <div ref={setDock} />
      {below}
    </div>
  );
}

/** Only a blank fitted sheet can show the guide. Leave editors and comparisons clear. */
function EmptySheet({ several, compare, masking, pinning, zoom, status }: Pick<PreviewProps, 'compare' | 'masking' | 'pinning' | 'zoom' | 'status'> & { several: boolean }) {
  if (several || compare || masking || pinning || zoom !== 'fit' || status.state !== 'idle') return null;
  return (
    <div className="empty-preview pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
      <img src={emptyBoard} alt="" />
      <p className="font-semibold tracking-tight">Start with an image</p>
      <p className="mt-1.5 text-sm text-muted-foreground">Choose a file or try the sample to preview your board.</p>
    </div>
  );
}

/** Squint blurs the drawing; a rehearsal fades it to a ghost of what is still to come. */
function inkStyle(squint: boolean, rehearsing: boolean): CSSProperties {
  return { filter: squint ? `blur(calc(var(--mm) * ${SQUINT_MM}))` : undefined, opacity: rehearsing ? 0.14 : undefined };
}

/** A pen chosen in the stats footer shows alone. */
function useSolo(ink: RefObject<HTMLDivElement | null>, solo: number | null, drawing: string | undefined) {
  useEffect(() => {
    ink.current!.querySelectorAll<SVGGElement>('g[id^="pen-"]').forEach((g) => {
      g.style.display = solo === null || g.id === `pen-${solo + 1}` ? '' : 'none';
    });
  }, [ink, solo, drawing]);
}

/** A click on the drawing moves the pin being edited there; clicks on the editors themselves (`data-no-pick`) don't. */
function usePinPick(paper: RefObject<HTMLDivElement | null>, ink: RefObject<HTMLDivElement | null>, pinning: PinEditing | null | undefined, view: ViewMap | null | undefined) {
  const pick = useRef<(sx: number, sy: number) => void>(() => {});
  useLayoutEffect(() => {
    pick.current = (sx, sy) => {
      if (!pinning) return;
      const { pins, selected, map, onChange } = pinning;
      // Under views, from the first sheet back to the 1× drawing.
      const [px, py] = view ? apply(map.toPicture, (sx - view.dx) / view.k, (sy - view.dy) / view.k) : apply(map.toPicture, sx, sy);
      onChange(pins.map((p) => (p.id === selected ? onEdge({ ...p, x: px / map.w, y: py / map.h }, map) : p)));
    };
  });
  useEffect(() => {
    const el = paper.current!;
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-no-pick]')) return;
      const m = ink.current!.querySelector('svg')?.getScreenCTM();
      if (!m) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      pick.current(p.x, p.y);
    };
    el.addEventListener('click', click);
    return () => el.removeEventListener('click', click);
  }, [paper, ink]);
}

/** The mask or the pins being edited, over the drawing: a mask being edited hides the pins. */
function Editors({ masking, pinning, sheet, result, titlePosition, onTitleMove }: Pick<PreviewProps, 'masking' | 'pinning' | 'sheet' | 'result' | 'titlePosition' | 'onTitleMove'>) {
  if (masking) return <MaskEditor {...masking} sheet={sheet} />;
  if (pinning) return <PinLayer {...pinning} sheet={sheet} />;
  return result && titlePosition ? <TitleEditor result={result} position={titlePosition} onMove={onTitleMove} /> : null;
}

/** A sheet of paper lying on the stage. */
const SHEET = 'rounded-[2px] bg-paper shadow-[0_1px_2px_rgb(0_0_0/0.4),0_16px_48px_rgb(0_0_0/0.35)]';

/** The sheets of a set as they hang, each its own piece of paper, with the stage showing through the gaps. */
function Sheets({ layout, sheet }: { layout: Layout; sheet: [number, number] }) {
  const at = (v: number, of: number) => `${(v / of) * 100}%`;
  return Array.from({ length: panelCount(layout) }, (_, i) => {
    const [x, y] = panelOrigin(layout, i);
    return (
      <div
        key={i}
        aria-hidden
        className={cn('absolute', SHEET)}
        style={{ left: at(x, sheet[0]), top: at(y, sheet[1]), width: at(layout.sheet[0], sheet[0]), height: at(layout.sheet[1], sheet[1]), backgroundColor: 'var(--sheet-paper)' }}
      />
    );
  });
}

/** What lies over the drawing: the plan, the image and the editors; under views, on the first sheet through its view. */
function Over({ result, sheet, layout, overlay, plan, masking, pinning, titlePosition, onTitleMove, firstView }: Pick<PreviewProps, 'result' | 'sheet' | 'layout' | 'overlay' | 'plan' | 'masking' | 'pinning' | 'titlePosition' | 'onTitleMove' | 'firstView'>) {
  // In the 1× drawing's sheet mm: the whole wall, or under views the first sheet's 1× drawing.
  const under = firstView ? layout.sheet : sheet;
  const over = (
    <>
      {plan && <PlanLayer plan={plan} sheet={under} />}
      {overlay && <ImageOverlay overlay={overlay} sheet={under} />}
      <Editors masking={masking} pinning={pinning} sheet={under} result={result && firstView ? { ...result, sheet: under } : result} titlePosition={titlePosition} onTitleMove={onTitleMove} />
    </>
  );
  return firstView ? <FirstSheet view={firstView} layout={layout} sheet={sheet}>{over}</FirstSheet> : over;
}

/** The first sheet, clipped to its edges, with the 1× drawing's sheet laid over it as its view sees it. */
function FirstSheet({ view, layout, sheet, children }: { view: ViewMap; layout: Layout; sheet: [number, number]; children: ReactNode }) {
  const [w, h] = layout.sheet;
  const at = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="absolute top-0 left-0 overflow-hidden" style={{ width: at(w, sheet[0]), height: at(h, sheet[1]) }}>
      <div className="absolute" style={{ left: at(view.dx, w), top: at(view.dy, h), width: `${view.k * 100}%`, height: `${view.k * 100}%` }}>
        {children}
      </div>
    </div>
  );
}

/** The image laid over the drawing at half strength, where the board was laid out under it. */
function ImageOverlay({ overlay, sheet }: { overlay: Overlay; sheet: [number, number] }) {
  if ('corners' in overlay) {
    // On the board: the picture's corners onto the board's, as an affine map in sheet mm.
    const [a, b, , d] = overlay.corners;
    const m = [b[0] - a[0], b[1] - a[1], d[0] - a[0], d[1] - a[1], a[0], a[1]].map((v) => Number(v.toFixed(3)));
    return (
      <svg aria-hidden className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${sheet[0]} ${sheet[1]}`}>
        <image href={overlay.url} width={1} height={1} preserveAspectRatio="none" opacity={0.5} transform={`matrix(${m.join(' ')})`} />
      </svg>
    );
  }
  const { url, placed, rect } = overlay;
  const [x0, y0, x1, y1] = rect;
  const at = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div aria-hidden className="pointer-events-none absolute overflow-hidden" style={{ left: at(x0, sheet[0]), top: at(y0, sheet[1]), width: at(x1 - x0, sheet[0]), height: at(y1 - y0, sheet[1]) }}>
      <img src={url} alt="" className="absolute max-w-none opacity-50" style={{ left: at(placed.x - x0, x1 - x0), top: at(placed.y - y0, y1 - y0), width: at(placed.w, x1 - x0), height: at(placed.h, y1 - y0) }} />
    </div>
  );
}

const pct = (before: number, after: number) => (before > 0 ? `−${Math.round((1 - after / before) * 100)}%` : '');

/** Opens the plot dialog. A lit lamp replaces its icon while a plotter is connected. */
function PlotButton({ disabled, onPlot }: { disabled: boolean; onPlot: () => void }) {
  const activity = usePlotActivity();
  return (
    <Button variant="outline" className="shrink-0" disabled={disabled && !activity} onClick={onPlot} title={activity ?? 'Plot on a pen plotter, or download G-code'}>
      {activity ? <span aria-hidden className="mx-[5px] size-1.5 rounded-full bg-signal shadow-[0_0_6px_var(--signal)]" /> : <PenToolIcon data-icon="inline-start" />}
      Pen Plot
      {activity && <span className="sr-only">: {activity}</span>}
    </Button>
  );
}

type StatsProps = {
  result: RenderResult | null;
  pens: string[];
  mono: boolean;
  look: string;
  onPlot: () => void;
  /** The pen shown alone, and choosing one; choosing it again shows every pen. */
  solo: number | null;
  onSolo: (pen: number | null) => void;
};

export function Stats({ result, pens, mono, look, onPlot, solo, onSolo }: StatsProps) {
  if (!result) {
    return (
      <footer className="flex flex-wrap items-center gap-4 border-t bg-card px-5 py-3.5 text-[13px] @max-[720px]:px-4">
        <span className="micro @max-[720px]:mr-auto">Pen order</span>
        <ol className="mr-auto flex flex-wrap gap-x-5 gap-y-2 @max-[720px]:order-last @max-[720px]:w-full @max-[720px]:gap-x-3 @max-[720px]:text-xs @max-[440px]:grid @max-[440px]:grid-cols-3">
          {(mono ? [MONO_INK] : pens).map((color, i) => (
            <li key={PEN_NAMES[i]} className="flex items-center gap-1.5">
              <PenDot color={color} size={10} />
              {mono ? 'Black' : PEN_NAMES[i]}
            </li>
          ))}
        </ol>
        <PlotButton disabled onPlot={onPlot} />
      </footer>
    );
  }
  const likeness = result.likeness?.look === look ? result.likeness : undefined;
  const rows = result.stats.pens.map((p, i) => ({ p, i })).filter(({ p }) => p.lifts > 0);
  const total = result.stats.seconds || 1;
  const th = 'micro pb-2 text-left text-primary';
  const td = 'py-[5px] pr-3 align-middle @max-[440px]:pr-1.5 @max-[360px]:pr-1 last:pr-0';
  const scene = [
    `${Math.round(result.size[0])} × ${Math.round(result.size[1])} mm`,
    `${num(result.counts.parts)} parts`,
    `${num(result.counts.pads)} pads`,
    `${num(result.counts.traces)} traces`,
    `${num(result.counts.vias)} vias`,
  ].join(', ');

  return (
    <footer className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-x-10 gap-y-2 overflow-auto border-t bg-card px-5 pt-3.5 pb-3 text-[13px] @max-[680px]:grid-cols-1 @max-[680px]:px-4 min-[901px]:max-h-[42vh]">
      <table className="w-full border-collapse @max-[360px]:text-xs @max-[360px]:[&_.readout]:text-[11px]">
        <thead>
          <tr className="border-b border-primary/45">
            <th className={th}>Pen<span className="@max-[440px]:sr-only">, in plot order</span></th>
            <th className={cn(th, 'w-[28%] @max-[440px]:w-[15%]')}>
              <span className="sr-only">Share of plot time</span>
            </th>
            <th className={cn(th, 'text-right')}>Ink</th>
            <th className={cn(th, 'text-right')}>Lifts</th>
            <th className={cn(th, 'pr-0 text-right')}>Time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ p, i }) => {
            const share = p.seconds / total;
            const color = result.mono ? MONO_INK : p.color;
            const alone = solo === i;
            return (
              <tr key={i} className={cn('border-b transition-opacity', solo !== null && !alone && 'opacity-40')}>
                <td className={td}>
                  <button
                    type="button"
                    aria-pressed={alone}
                    title={alone ? 'Show every pen' : 'Show only this pen'}
                    onClick={() => onSolo(alone ? null : i)}
                    className="-mx-1 flex items-center gap-2 rounded-sm px-1 text-left outline-none hover:underline hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <PenDot color={color} />
                    <span className="readout w-3 text-[11px] text-muted-foreground">{result.mono ? '' : i + 1}</span>
                    {result.mono ? 'Black' : p.name}
                  </button>
                </td>
                <td className={td} title={`${Math.round(share * 100)}% of plot time`}>
                  <span className="block h-1 rounded-r-full bg-muted">
                    <span className="block h-full rounded-r-full" style={{ width: `${Math.max(share * 100, 1.5)}%`, background: color }} />
                  </span>
                </td>
                <td className={cn(td, 'readout text-right')}>{metres(p.ink)}</td>
                <td className={cn(td, 'readout text-right')}>{num(p.lifts)}</td>
                <td className={cn(td, 'readout pr-0 text-right')}>{minutes(p.seconds)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td className={cn(td, 'pt-2 font-semibold')} colSpan={2}>
              All pens
            </td>
            <td className={cn(td, 'readout pt-2 text-right font-medium')}>{metres(result.stats.ink)}</td>
            <td className={cn(td, 'readout pt-2 text-right font-medium')}>{num(result.stats.lifts)}</td>
            <td className={cn(td, 'readout pt-2 pr-0 text-right font-medium')}>{minutes(result.stats.seconds)}</td>
          </tr>
        </tfoot>
      </table>
      <dl className="m-0 self-start">
        <div className="micro flex justify-between border-b border-primary/45 pb-2 text-primary">
          <span>Optimised for the plotter</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] items-baseline gap-3 border-b py-1.5">
          <dt className="text-muted-foreground">Pen travel</dt>
          <dd className="readout m-0 flex items-baseline justify-between gap-2 text-[12px]">
            <span>
              <span className="text-muted-foreground">{metres(result.stats.rawTravel)} → </span>
              {metres(result.stats.travel)}
            </span>
            <span className="text-muted-foreground">{pct(result.stats.rawTravel, result.stats.travel)}</span>
          </dd>
        </div>
        <div className="grid grid-cols-[96px_1fr] items-baseline gap-3 border-b py-1.5">
          <dt className="text-muted-foreground">Pen lifts</dt>
          <dd className="readout m-0 flex items-baseline justify-between gap-2 text-[12px]">
            <span>
              <span className="text-muted-foreground">{num(result.stats.rawLifts)} → </span>
              {num(result.stats.lifts)}
            </span>
            <span className="text-muted-foreground">{pct(result.stats.rawLifts, result.stats.lifts)}</span>
          </dd>
        </div>
        <div className="grid grid-cols-[96px_1fr] items-baseline gap-3 border-b py-1.5">
          <dt className="text-muted-foreground">Board</dt>
          <dd className="m-0 text-pretty">{scene}</dd>
        </div>
        {likeness && (
          <div className="grid grid-cols-[96px_1fr] items-baseline gap-3 border-b py-1.5">
            <dt className="text-muted-foreground">Likeness</dt>
            <dd
              className="readout m-0 flex items-baseline justify-between gap-2 text-[12px]"
              title="How closely the drawing, seen from a step away, matches the image's light, dark and colour through these pens: 0 is no better than blank paper, 100 a perfect match."
            >
              <span>
                {Math.round(Math.max(0, likeness.score) * 100)}
                <span className="text-muted-foreground"> of 100</span>
              </span>
              <span className="text-muted-foreground">ΔE {likeness.dE[1].toFixed(3)}</span>
            </dd>
          </div>
        )}
        <div className="grid grid-cols-[96px_1fr] items-baseline gap-3 py-1.5">
          <dt className="text-muted-foreground">Drawn in</dt>
          <dd className="readout m-0 text-[12px]">{(result.ms / 1000).toFixed(1)} s</dd>
        </div>
      </dl>
      <div className="col-span-full flex items-end justify-between gap-4">
        <p className="m-0 text-[11.5px] text-muted-foreground">
          Times are estimates at {result.speed} mm/s drawing, twice that for pen-up moves, plus 0.3 s per pen lift. Plot the pens top to bottom; choose one to see it alone.
        </p>
        <PlotButton disabled={false} onPlot={onPlot} />
      </div>
    </footer>
  );
}
