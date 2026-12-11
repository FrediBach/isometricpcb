import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { BookmarkPlusIcon, DownloadIcon, RotateCcwIcon, UploadIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';
import { metres, minutes, num } from '../app/model';
import type { DesignStats } from '../app/design-file';
import { settingChanges } from '../app/setting-changes';
import { SNAPSHOTS_MAX, type Snapshot } from '../app/snapshot-store';
import { drawingStats, type CompareMode, type Shown, type SnapshotsState } from '../app/use-snapshots';
import type { RenderResult } from '../app/renderer';
import type { Settings } from '../settings';

/** When a snapshot was kept: the time today, the day and time before that. */
function keptAt(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
}

const score = (l: number | null) => (l === null ? '—' : String(Math.round(Math.max(0, l) * 100)));
const signed = (n: number, text: string) => (n > 0 ? `+${text}` : n < 0 ? `−${text}` : text);
/** The change in likeness, in points out of 100. */
function gain(a: number | null, b: number | null): string {
  if (a === null || b === null) return '';
  const d = Math.round(b * 100) - Math.round(a * 100);
  return signed(d, String(Math.abs(d)));
}

type FilmstripProps = {
  snaps: SnapshotsState;
  /** The drawing on show, to keep and to compare with. */
  result: RenderResult | null;
  /** The settings in the panel, to compare with. */
  set: Settings;
  onKeep: () => void;
  onRestore: (id: string) => void;
  onImport: (file: File) => void;
};

/**
 * The filmstrip under the stage: Keep pins the drawing on show to it, Import reads a design file
 * into it, and choosing a snapshot compares it with the drawing on show.
 */
export function Filmstrip({ snaps, result, set, onKeep, onRestore, onImport }: FilmstripProps) {
  const file = useRef<HTMLInputElement>(null);
  const canKeep = !!result;
  const now = { set, stats: result && drawingStats(result, set) };
  const { list, selected } = snaps;
  return (
    <section aria-label="Snapshots" className="flex items-stretch gap-4 border-t bg-background px-[22px] py-2.5 text-foreground @max-[960px]:flex-wrap @max-[680px]:px-4">
      <div className="flex w-[104px] shrink-0 flex-col gap-1.5">
        <span className="micro flex justify-between">
          Snapshots<span className="readout text-[10.5px]">{list.length}/{SNAPSHOTS_MAX}</span>
        </span>
        <Button variant="outline" size="sm" className="justify-start" disabled={!canKeep || snaps.full || snaps.busy} onClick={onKeep}
          title={snaps.full ? `The filmstrip holds ${SNAPSHOTS_MAX}. Remove one to keep another.` : 'Keep the drawing on show, with its settings, picture and artwork, to compare with later'}>
          <BookmarkPlusIcon />Keep
        </Button>
        <Button variant="ghost" size="sm" className="justify-start text-muted-foreground" disabled={snaps.busy} onClick={() => file.current?.click()} title="Open a design file exported from a snapshot">
          <UploadIcon />Import
        </Button>
        <input ref={file} type="file" accept=".zip,application/zip" hidden onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (f) onImport(f);
        }} />
      </div>
      <div className="flex min-w-[200px] flex-1 flex-col gap-1">
        {list.length ? (
          <ol aria-label="Kept drawings" className="flex min-w-0 gap-2 overflow-x-auto pb-1">
            {[...list].reverse().map((s) => (
              <li key={s.id} className="shrink-0">
                <Tile snapshot={s} on={selected?.id === s.id} onChoose={() => snaps.select(selected?.id === s.id ? null : s.id)} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="m-0 max-w-[52ch] pt-5 text-[12px] text-pretty text-muted-foreground">
            Keep a drawing you like to compare later ones with it, bring its settings back, or export it with its picture to another browser.
          </p>
        )}
        {snaps.error && <p role="alert" className="m-0 text-[12px] text-destructive">{snaps.error}</p>}
      </div>
      {selected && <Comparison snapshot={selected} snaps={snaps} now={now} onRestore={() => onRestore(selected.id)} />}
    </section>
  );
}

function Tile({ snapshot: s, on, onChoose }: { snapshot: Snapshot; on: boolean; onChoose: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onChoose}
      title={on ? 'Stop comparing' : `Compare with the drawing on show. Seed ${s.set.seed}`}
      className={cn('group flex flex-col gap-1 rounded-sm p-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50', on ? 'bg-muted' : 'hover:bg-muted')}>
      <img src={s.thumb} alt={`Drawing kept ${keptAt(s.at)}`} draggable={false}
        className={cn('h-16 w-auto rounded-[2px] shadow-[0_0_0_1px_var(--border)]', on && 'shadow-[0_0_0_2px_var(--foreground)]')}
        style={{ aspectRatio: `${s.sheet[0]} / ${s.sheet[1]}` }} />
      <span className="readout flex justify-between gap-2 px-px text-[10.5px] text-muted-foreground">
        <span className={cn(on && 'text-foreground')}>{keptAt(s.at)}</span>
        <span title="Likeness out of 100">{score(s.stats.likeness)}</span>
      </span>
    </button>
  );
}

/** The selected snapshot against the drawing on show: what it measured, what changed, and what can be done with it. */
function Comparison({ snapshot: s, snaps, now, onRestore }: { snapshot: Snapshot; snaps: SnapshotsState; now: { set: Settings; stats: DesignStats | null }; onRestore: () => void }) {
  const changes = settingChanges(s.set, now.set);
  const a = s.stats, b = now.stats;
  const rows: [string, string, string, string][] = [
    ['Likeness', score(a.likeness), b ? score(b.likeness) : '—', b ? gain(a.likeness, b.likeness) : ''],
    ['Ink', metres(a.ink), b ? metres(b.ink) : '—', b ? signed(b.ink - a.ink, metres(Math.abs(b.ink - a.ink))) : ''],
    ['Lifts', num(a.lifts), b ? num(b.lifts) : '—', b ? signed(b.lifts - a.lifts, num(Math.abs(b.lifts - a.lifts))) : ''],
    ['Time', minutes(a.seconds), b ? minutes(b.seconds) : '—', b ? signed(Math.round(b.seconds / 60) - Math.round(a.seconds / 60), minutes(Math.abs(b.seconds - a.seconds))) : ''],
  ];
  const th = 'micro pb-1 text-right font-normal';
  return (
    <div className="flex w-[min(600px,52%)] shrink-0 flex-col gap-2 border-l pl-4 @max-[960px]:w-full @max-[960px]:border-t @max-[960px]:border-l-0 @max-[960px]:pt-2 @max-[960px]:pl-0">
      <div className="flex items-center gap-3">
        <span className="micro">Kept {keptAt(s.at)} against now</span>
        <div className="flex-1" />
        <Segmented<CompareMode> aria-label="How to compare" value={snaps.mode} onValueChange={snaps.setMode} className="h-7"
          items={[{ value: 'wipe', label: 'Wipe', title: 'A divider across the sheet: kept on the left, now on the right' }, { value: 'blink', label: 'Blink', title: 'Show the kept drawing and the one now in turn' }]} />
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-5 @max-[680px]:grid-cols-1">
        <table className="border-collapse self-start text-[12px]">
          <thead>
            <tr className="border-b border-foreground/70">
              <th className="micro pb-1 text-left font-normal"><span className="sr-only">Measure</span></th>
              <th className={th}>Kept</th>
              <th className={th}>Now</th>
              <th className={cn(th, 'pl-3')}>Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, kept, then, change]) => (
              <tr key={label} className="border-b last:border-b-0">
                <td className="py-[3px] pr-3 text-muted-foreground">{label}</td>
                <td className="readout py-[3px] pl-3 text-right">{kept}</td>
                <td className="readout py-[3px] pl-3 text-right">{then}</td>
                <td className={cn('readout py-[3px] pl-3 text-right', /^[+−]/.test(change) ? 'text-foreground' : 'text-muted-foreground')}>{change}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="min-w-0">
          <div className="micro border-b border-foreground/70 pb-1">{changes.length ? `${changes.length} ${changes.length === 1 ? 'setting differs' : 'settings differ'}` : 'Settings'}</div>
          {changes.length ? (
            <ul className="m-0 max-h-[78px] list-none overflow-y-auto p-0 text-[12px]">
              {changes.map((c) => (
                <li key={c.key} className="flex items-baseline justify-between gap-3 border-b py-[3px] last:border-b-0">
                  <span className="truncate text-muted-foreground">{c.label}</span>
                  <span className="readout shrink-0 truncate text-[11px]" title={`${c.before} → ${c.after}`}>
                    <span className="text-muted-foreground">{c.before} → </span>{c.after}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 py-[3px] text-[12px] text-muted-foreground">The same as the panel now.</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="outline" size="sm" disabled={snaps.busy || !changes.length} onClick={onRestore} title="Bring back this drawing’s settings, picture and artwork; Undo steps back">
          <RotateCcwIcon />Restore
        </Button>
        <Button variant="outline" size="sm" disabled={snaps.busy} onClick={() => void snaps.exportOne(s.id)} title="Download its settings, picture, artwork and drawing as one file, to import in another browser">
          <DownloadIcon />Export
        </Button>
        <div className="flex-1" />
        <button type="button" onClick={() => snaps.remove(s.id)}
          className="rounded-sm text-[12px] text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
          Remove
        </button>
      </div>
    </div>
  );
}

/** How long each drawing shows when blinking, ms. */
const BLINK_MS = 800;

type CompareLayerProps = {
  shown: Shown;
  mode: CompareMode;
  /** When the snapshot was kept, for its label. */
  at: number;
  /** Blur it as Squint blurs the drawing on show, as a CSS filter. */
  filter?: string;
};

const TAG = 'micro rounded-sm bg-foreground/80 px-1.5 py-0.5 text-background';

/**
 * A kept drawing laid over the paper at the same scale, sheet millimetre on sheet millimetre:
 * left of a divider that can be dragged across the sheet, or shown and hidden in turn. It is an
 * image of the SVG, so nothing in an imported drawing runs.
 */
export function CompareLayer({ compare, filter }: { compare: { shown: Shown; mode: CompareMode; at: number } | null | undefined; filter?: string }) {
  if (!compare) return null;
  const props = { ...compare, filter };
  return compare.mode === 'wipe' ? <Wipe key={compare.shown.id} {...props} /> : <Blink key={compare.shown.id} {...props} />;
}

/** The kept drawing on paper of its own, over the drawing on show. */
function Kept({ shown, filter, style }: { shown: Shown; filter?: string; style?: CSSProperties }) {
  const [w, h] = shown.sheet;
  return (
    <div className="absolute inset-0" style={style}>
      <div className="absolute inset-0 bg-paper" />
      <img src={shown.url} alt="" draggable={false} className="absolute top-0 left-0 max-w-none" style={{ width: `calc(var(--mm) * ${w})`, height: `calc(var(--mm) * ${h})`, filter }} />
    </div>
  );
}

function Wipe({ shown, at, filter }: CompareLayerProps) {
  const box = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(0.5);
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 overflow-hidden">
      <Kept shown={shown} filter={filter} style={{ clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` }} />
      {/* Each side's name in its top corner, while that side is wide enough to hold it. */}
      {split > 0.25 && <span className={cn(TAG, 'absolute top-2 left-2')}>Kept {keptAt(at)}</span>}
      {split < 0.88 && <span className={cn(TAG, 'absolute top-2 right-2')}>Now</span>}
      <Divider box={box} split={split} onSplit={setSplit} />
    </div>
  );
}

function Blink({ shown, at, filter }: CompareLayerProps) {
  const [kept, setKept] = useState(true);
  useEffect(() => {
    const id = setInterval(() => setKept((k) => !k), BLINK_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {kept && <Kept shown={shown} filter={filter} />}
      <span className={cn(TAG, 'absolute top-2 left-2')}>{kept ? `Kept ${keptAt(at)}` : 'Now'}</span>
    </div>
  );
}

/** The wipe's divider: drag it, or move it with the arrow keys. */
function Divider({ box, split, onSplit }: { box: RefObject<HTMLDivElement | null>; split: number; onSplit: (v: number) => void }) {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const move = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    onSplit(clamp((e.clientX - r.left) / r.width));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, number> = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step };
    if (e.key in moves) onSplit(clamp(split + moves[e.key]));
    else if (e.key === 'Home') onSplit(0);
    else if (e.key === 'End') onSplit(1);
    else return;
    e.preventDefault();
  };
  return (
    <div className="absolute inset-y-0 -translate-x-1/2" style={{ left: `${split * 100}%` }}>
      <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-signal" />
      <div
        data-no-pick
        role="slider"
        tabIndex={0}
        aria-label="Wipe between the kept drawing and the one now"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(split * 100)}
        aria-valuetext={`${Math.round(split * 100)}% kept`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e);
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={key}
        title="Drag across the sheet"
        className="pointer-events-auto absolute top-1/2 left-1/2 flex size-7 -translate-1/2 cursor-ew-resize touch-none items-center justify-center gap-[3px] rounded-full border border-input bg-card shadow-[0_1px_3px_rgb(0_0_0/0.3)] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span aria-hidden className="h-2.5 w-px bg-muted-foreground" />
        <span aria-hidden className="h-2.5 w-px bg-muted-foreground" />
      </div>
    </div>
  );
}
