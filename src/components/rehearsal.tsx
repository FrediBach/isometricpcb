import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { PauseIcon, PlayIcon, SkipBackIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { ToggleKey } from '@/components/ui/toggle-key';
import { cn } from '@/lib/utils';
import { MONO_INK, num } from '../app/model';
import { usePlotLive, type PlotLive } from '../app/plot-live';
import type { RenderResult } from '../app/renderer';
import { fromMachine, layersOf } from '../gcode';
import { panelCount, panelOrigin, panelSvg } from '../panels';
import { along, follow, moment, timeAt, timeline, type Cursor, type Timeline } from '../rehearsal';

/** How much faster than the plotter the rehearsal plays. */
const RATES = ['10', '60', '300', '1500'] as const;
type Rate = (typeof RATES)[number];

/** The slowest rate that plays the whole plot in about a minute. */
const autoRate = (seconds: number): Rate => RATES.find((r) => seconds / Number(r) <= 60) ?? '1500';

/** Seconds as a clock: 4:05, or 1:04:05 past the hour. */
function clock(seconds: number): string {
  const v = Math.max(0, Math.round(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(v / 3600);
  const m = Math.floor((v % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(v % 60)}` : `${m}:${pad(v % 60)}`;
}

type RehearsalProps = {
  result: RenderResult;
  /** Only this pen, or every pen. */
  solo: number | null;
  pens: string[];
  mono: boolean;
  /** Nib width, mm. */
  penWidth: number;
  /** Where the transport bar goes, below the stage. */
  dock: HTMLElement | null;
};

/**
 * The plot played on the sheet before it starts, stroke by stroke in plot order, with a
 * scrubber in estimated time; while a pen plots over USB, the same layer follows it.
 * It lies over the paper, in the wall's sheet mm.
 */
export function Rehearsal({ result, solo, pens, mono, penWidth, dock }: RehearsalProps) {
  const live = usePlotLive();
  const { svg, layout, speed } = result;
  const planned = useMemo(() => {
    const sheets = Array.from({ length: panelCount(layout) }, (_, i) => ({
      panel: i,
      at: panelOrigin(layout, i),
      layers: layersOf(panelSvg(svg, layout, i)).filter((l) => solo === null || l.pen === solo),
    }));
    return timeline(sheets, speed);
  }, [svg, layout, speed, solo]);
  const job = live?.job;
  const liveSpeed = live?.speed;
  const followed = useMemo(() => {
    if (!job || !liveSpeed) return null;
    // A job from a drawing with other sheets lies at the wall's corner.
    const same = job.sheet[0] === layout.sheet[0] && job.sheet[1] === layout.sheet[1] && job.panel < panelCount(layout);
    return timeline([{ panel: job.panel, at: same ? panelOrigin(layout, job.panel) : [0, 0], layers: job.layers }], liveSpeed);
  }, [job, liveSpeed, layout]);

  const play = usePlayback(planned.seconds);
  const [travel, setTravel] = useState(true);
  const tl = live && followed ? followed : planned;
  const cursor = useMemo(() => (live && followed ? liveCursor(live) : moment(planned, play.t)), [live, followed, planned, play.t]);
  const t = live && followed ? timeAt(followed, cursor) : play.t;

  return (
    <>
      <RehearsalLayer tl={tl} cursor={cursor} sheet={result.sheet} pens={pens} mono={mono} penWidth={penWidth} travel={travel} />
      {dock &&
        createPortal(
          <Transport tl={tl} cursor={cursor} t={t} following={!!(live && followed)} play={play} travel={travel} onTravel={setTravel} several={panelCount(layout) > 1} mono={mono} pens={pens} />,
          dock,
        )}
    </>
  );
}

/** Where a running pen is: the stroke its position picks out, with the pens already plotted drawn whole. */
function liveCursor(live: PlotLive): Cursor {
  const { job, active, setup, pos } = live;
  const lines = job.layers[active]?.lines ?? [];
  const at = pos ? fromMachine(job.sheet, setup)(pos[0], pos[1]) : null;
  const mid = (setup.penUp + setup.penDown) / 2;
  const down = !!pos && (setup.penDown > setup.penUp ? pos[2] > mid : pos[2] < mid);
  const f = follow(lines, live.starts, live.taken, at, down);
  const stroke = Math.min(f.stroke, lines.length);
  const from: [number, number] = stroke ? [lines[stroke - 1].at(-2)!, lines[stroke - 1].at(-1)!] : [0, 0];
  return { run: active, stroke, part: f.part, pos: at, from: down ? null : from, full: live.plotted.map((p, i) => p && i !== active) };
}

/** The rehearsal's clock: where it is, whether it plays, and how fast. */
function usePlayback(total: number) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [chosen, setRate] = useState<Rate | null>(null);
  const rate = chosen ?? autoRate(total);
  const shown = Math.min(t, total);
  // The time on show, and a time jumped to while playing, for the frame loop to pick up.
  const now = useRef(shown);
  const jump = useRef<number | null>(null);
  useEffect(() => {
    now.current = shown;
  }, [shown]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let cur = now.current;
    let id = requestAnimationFrame(function step(at) {
      if (jump.current !== null) cur = jump.current;
      jump.current = null;
      cur = Math.min(total, cur + ((at - last) / 1000) * Number(rate));
      last = at;
      setT(cur);
      if (cur >= total) setPlaying(false);
      else id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, rate, total]);

  const seek = (v: number) => {
    const to = Math.max(0, Math.min(total, v));
    jump.current = to;
    now.current = to;
    setT(to);
  };
  return {
    t: shown,
    total,
    playing,
    rate,
    setRate,
    seek,
    toggle: () => {
      // Playing from the end starts again.
      if (!playing && shown >= total) seek(0);
      setPlaying(!playing);
    },
    restart: () => seek(0),
  };
}

type Playback = ReturnType<typeof usePlayback>;

type LayerProps = { tl: Timeline; cursor: Cursor; sheet: [number, number]; pens: string[]; mono: boolean; penWidth: number; travel: boolean };

/** Most pixels a rehearsal canvas holds; past it, it is drawn coarser and scaled up. */
const MAX_SIDE = 8192;
const MAX_AREA = 16e6;

/**
 * Three canvases over the paper: pen-up travel under the ink, the ink drawn so far, and on
 * top the stroke being drawn, the way the pen is travelling and the pen itself. The two
 * lower ones grow stroke by stroke; going back in time draws them again from the start.
 */
function RehearsalLayer({ tl, cursor, sheet, pens, mono, penWidth, travel }: LayerProps) {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  // What the lower canvases hold: how many strokes of each run, drawn with which inputs.
  const held = useRef<{ inputs: unknown[]; counts: Int32Array } | null>(null);

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setSize([el.clientWidth, el.clientHeight]);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const [w, h] = size;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    const fit = Math.min(dpr, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_AREA / (w * h)));
    const cw = Math.round(w * fit);
    const ch = Math.round(h * fit);
    const k = cw / sheet[0];
    const signal = getComputedStyle(document.documentElement).getPropertyValue('--fb-accent').trim() || '#c74728';
    const colour = (pen: number) => (mono ? MONO_INK : (pens[pen] ?? MONO_INK));
    const canvases = [back.current!, ink.current!, top.current!];

    const inputs = [tl, cw, ch, k, pens.join(), mono, penWidth, travel];
    let state = held.current;
    if (!state || state.inputs.length !== inputs.length || state.inputs.some((v, i) => v !== inputs[i])) {
      for (const c of canvases) {
        c.width = cw;
        c.height = ch;
      }
      state = held.current = { inputs, counts: new Int32Array(tl.runs.length) };
    }
    const want = tl.runs.map((run, r) => {
      const n = run.lines.length;
      if (cursor.full?.[r]) return n;
      if (r === cursor.run) return Math.min(cursor.stroke, n);
      return !cursor.full && r < cursor.run ? n : 0;
    });
    const bctx = canvases[0].getContext('2d')!;
    const ictx = canvases[1].getContext('2d')!;
    const tctx = canvases[2].getContext('2d')!;
    if (want.some((v, r) => v < state.counts[r])) {
      bctx.clearRect(0, 0, cw, ch);
      ictx.clearRect(0, 0, cw, ch);
      state.counts.fill(0);
    }
    for (const ctx of [bctx, ictx, tctx]) {
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
    ictx.lineWidth = Math.max(penWidth, 0.8 / k);
    bctx.lineWidth = Math.max(0.12, 0.6 / k);
    bctx.strokeStyle = signal;
    bctx.globalAlpha = 0.35;

    tl.runs.forEach((run, r) => {
      const from = state.counts[r];
      const to = want[r];
      if (to <= from) return;
      const [ox, oy] = run.at;
      ictx.strokeStyle = colour(run.pen);
      ictx.beginPath();
      if (travel) bctx.beginPath();
      for (let s = from; s < to; s++) {
        const l = run.lines[s];
        ictx.moveTo(ox + l[0], oy + l[1]);
        for (let i = 2; i < l.length; i += 2) ictx.lineTo(ox + l[i], oy + l[i + 1]);
        if (travel) {
          const p = s ? run.lines[s - 1] : null;
          bctx.moveTo(ox + (p ? p[p.length - 2] : 0), oy + (p ? p[p.length - 1] : 0));
          bctx.lineTo(ox + l[0], oy + l[1]);
        }
      }
      ictx.stroke();
      if (travel) bctx.stroke();
      state.counts[r] = to;
    });

    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.clearRect(0, 0, cw, ch);
    tctx.setTransform(k, 0, 0, k, 0, 0);
    const run = tl.runs[cursor.run];
    if (!run) return;
    const [ox, oy] = run.at;
    if (cursor.part > 0 && cursor.stroke < run.lines.length) {
      const l = along(run.lines[cursor.stroke], cursor.part).line;
      tctx.strokeStyle = colour(run.pen);
      tctx.lineWidth = ictx.lineWidth;
      tctx.beginPath();
      tctx.moveTo(ox + l[0], oy + l[1]);
      for (let i = 2; i < l.length; i += 2) tctx.lineTo(ox + l[i], oy + l[i + 1]);
      tctx.stroke();
    }
    if (!cursor.pos) return;
    const [px, py] = [ox + cursor.pos[0], oy + cursor.pos[1]];
    tctx.strokeStyle = signal;
    tctx.fillStyle = signal;
    if (cursor.from) {
      tctx.lineWidth = Math.max(0.2, 1.2 / k);
      tctx.setLineDash([1.5 / k + 0.4, 1.5 / k + 0.4]);
      tctx.beginPath();
      tctx.moveTo(ox + cursor.from[0], oy + cursor.from[1]);
      tctx.lineTo(px, py);
      tctx.stroke();
      tctx.setLineDash([]);
    }
    // The pen: a ring round its tip, filled while it is down.
    tctx.lineWidth = 1.5 / k;
    tctx.beginPath();
    tctx.arc(px, py, Math.max(1.2, 6 / k), 0, Math.PI * 2);
    tctx.stroke();
    tctx.beginPath();
    tctx.arc(px, py, (cursor.from ? 1.5 : 3) / k, 0, Math.PI * 2);
    tctx.fill();
  }, [tl, cursor, size, sheet, pens, mono, penWidth, travel]);

  const fill = 'absolute inset-0 size-full';
  return (
    <div ref={box} aria-hidden className={cn('pointer-events-none', fill)}>
      <canvas ref={back} className={fill} />
      <canvas ref={ink} className={fill} />
      <canvas ref={top} className={fill} />
    </div>
  );
}

type TransportProps = {
  tl: Timeline;
  cursor: Cursor;
  t: number;
  following: boolean;
  play: Playback;
  travel: boolean;
  onTravel: (on: boolean) => void;
  several: boolean;
  mono: boolean;
  pens: string[];
};

/** Where the plot stands, in words: the sheet, the pen and the stroke. */
function whereAt(tl: Timeline, cursor: Cursor, several: boolean, mono: boolean): string {
  const run = tl.runs[cursor.run];
  if (!tl.runs.length) return 'Nothing to plot';
  if (!run) return 'Done';
  const n = run.lines.length;
  const pen = mono ? 'Black' : `Pen ${run.pen + 1}, ${run.label}`;
  const sheet = several ? `Sheet ${run.panel + 1} · ` : '';
  return `${sheet}${pen} · ${cursor.stroke >= n ? 'back to the origin' : `stroke ${num(cursor.stroke + 1)} of ${num(n)}`}`;
}

/** The bar under the stage: play and pause, where the plot is, the scrubber, the rate and the travel key. */
function Transport({ tl, cursor, t, following, play, travel, onTravel, several, mono, pens }: TransportProps) {
  const where = whereAt(tl, cursor, several, mono);
  return (
    <div className="flex items-center gap-4 border-t bg-background px-[22px] py-2.5 text-foreground @max-[680px]:flex-wrap @max-[680px]:gap-3 @max-[680px]:px-4">
      {following ? (
        <span className="micro flex shrink-0 items-center gap-2">
          <span aria-hidden className="size-1.5 rounded-full bg-signal shadow-[0_0_6px_var(--signal)]" />
          Following the plotter
        </span>
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Back to the start" title="Back to the start" onClick={play.restart}>
            <SkipBackIcon />
          </Button>
          <Button variant="outline" size="icon" aria-label={play.playing ? 'Pause' : 'Play'} title={play.playing ? 'Pause' : 'Play the plot'} onClick={play.toggle} disabled={!tl.runs.length}>
            {play.playing ? <PauseIcon /> : <PlayIcon />}
          </Button>
        </div>
      )}
      <div className="min-w-[240px] flex-1">
        <div className="readout flex justify-between gap-3 text-[11px] text-muted-foreground">
          <span className="truncate" aria-live="off">{where}</span>
          <span className="shrink-0">
            <span className="text-foreground">{clock(t)}</span> / {clock(tl.seconds)}
          </span>
        </div>
        <Scrubber tl={tl} t={t} colour={(pen) => (mono ? MONO_INK : (pens[pen] ?? MONO_INK))} disabled={following} onSeek={play.seek} />
      </div>
      {!following && (
        <Segmented
          aria-label="Playback speed"
          value={play.rate}
          onValueChange={play.setRate}
          className="h-8 shrink-0"
          items={RATES.map((r) => ({ value: r, label: `×${num(Number(r))}`, title: `${num(Number(r))} times as fast as the plotter` }))}
        />
      )}
      <ToggleKey pressed={travel} onPressedChange={onTravel} className="w-auto shrink-0" title="Show the moves the pen makes in the air between strokes">
        Travel
      </ToggleKey>
    </div>
  );
}

/** Tick spacings for the scrubber's scale, s. */
const TICKS = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

/**
 * The plot's time as a dial: a strip coloured by pen in plot order, gaps at each pen change
 * and a taller mark where a new sheet starts, a scale in minutes, and the needle.
 */
function Scrubber({ tl, t, colour, disabled, onSeek }: { tl: Timeline; t: number; colour: (pen: number) => string; disabled: boolean; onSeek: (t: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const total = tl.seconds || 1;
  const step = TICKS.find((s) => total / s <= 10) ?? TICKS[TICKS.length - 1];
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
  const at = (s: number) => `${(s / total) * 100}%`;

  const seekTo = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    onSeek(((e.clientX - r.left) / r.width) * total);
  };
  const key = (e: KeyboardEvent) => {
    const small = total / 100;
    const moves: Record<string, number> = { ArrowLeft: -small, ArrowDown: -small, ArrowRight: small, ArrowUp: small, PageDown: -small * 10, PageUp: small * 10 };
    if (e.key in moves) onSeek(t + moves[e.key] * (e.shiftKey ? 10 : 1));
    else if (e.key === 'Home') onSeek(0);
    else if (e.key === 'End') onSeek(total);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={track}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Plot time"
      aria-valuemin={0}
      aria-valuemax={Math.round(tl.seconds)}
      aria-valuenow={Math.round(t)}
      aria-valuetext={`${clock(t)} of ${clock(tl.seconds)}`}
      aria-disabled={disabled}
      onKeyDown={disabled ? undefined : key}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        seekTo(e);
      }}
      onPointerMove={(e) => dragging && seekTo(e)}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      className={cn('group/scrub relative mt-1.5 h-7 touch-none rounded-sm outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50', !disabled && 'cursor-pointer')}
    >
      <div className="absolute inset-x-0 top-[5px] h-[3px]">
        {tl.runs.map((run, i) => (
          <span
            key={i}
            className="absolute inset-y-0 border-r border-background"
            style={{ left: at(run.start), width: at(run.end - run.start), background: colour(run.pen) }}
          />
        ))}
        <span className="absolute inset-y-0 right-0 bg-background/65" style={{ left: at(t) }} />
        {tl.runs.map((run, i) =>
          i > 0 && run.panel !== tl.runs[i - 1].panel ? <span key={`s${i}`} className="absolute -top-1 h-[11px] w-px bg-foreground/70" style={{ left: at(run.start) }} /> : null,
        )}
      </div>
      <div aria-hidden className="absolute inset-x-0 top-[12px]">
        {ticks.map((s, i) => (
          <span key={s} className="absolute flex -translate-x-px flex-col items-start" style={{ left: at(s) }}>
            <span className="h-[4px] w-px bg-input" />
            <span className={cn('readout text-[9.5px] leading-3 text-muted-foreground', s / total > 0.94 && 'invisible')}>
              {step < 60 ? `${s}s` : `${s / 60}${i === 0 ? ' min' : ''}`}
            </span>
          </span>
        ))}
      </div>
      <span
        aria-hidden
        className={cn('absolute top-0 h-[14px] w-1 -translate-x-1/2 rounded-[1px] bg-foreground transition-colors', (dragging || undefined) && 'bg-signal', !disabled && 'group-focus-visible/scrub:bg-signal')}
        style={{ left: at(t) }}
      />
    </div>
  );
}
