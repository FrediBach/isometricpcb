import { circuitPreview } from './model';
import type { Picture } from '../picture';
import type { Likeness } from '../image-tone';
import { recolor, type PlotStats } from '../plot';
import type { Affine } from '../image-map';
import type { TitleBlock } from '../silk';
import type { Counts } from '../render';
import { layout, type Layout } from '../panels';
import type { Settings } from '../settings';
import type { PinOutcomes } from '../image-pins';
import type { Board } from '../board';
import type { Features, Job, PlanView, Reply } from '../worker';
import { STAGE_LABEL, type StageProgress } from './stages';
import type { StoredArt } from './art-store';

export type RenderStatus = { text: string; state: 'idle' | 'working' | 'error'; progress?: StageProgress };

const working = (p: StageProgress): RenderStatus => ({ text: STAGE_LABEL[p.stage], state: 'working', progress: p });

/** The pens, paper and colour weight through which a likeness score was measured. */
export function scoreLook(set: Settings): string {
  const paper = set.customBackground ? set.background : '#ffffff';
  return set.mono ? `${paper}/mono` : `${paper}/${set.imageColour}/${set.pens.join(',')}`;
}

type DrawingLikeness = Likeness & { look: string };

export type RenderResult = {
  /** The drawing; over a set of sheets, all of them as they hang (see `panelSvg()` for each one's own file). */
  svg: string;
  /** Size of `svg`, mm: the sheet, or the wall a set of sheets makes. */
  sheet: [number, number];
  /** How the drawing is split over sheets. */
  layout: Layout;
  stats: PlotStats;
  counts: Counts;
  /** Strokes and ink per feature. */
  features: Features;
  /** The board's length and width, mm. */
  size: [number, number];
  projection: Affine;
  title?: TitleBlock;
  titleVisible: boolean;
  /** Where the generated artwork landed, ready to edit by hand. */
  motif?: Settings['motif'];
  titleMode: Settings['titleMode'];
  /** The board's plan, for the Plan view. */
  plan: PlanView;
  ms: number;
  /** The settings it was drawn with; pens and paper are restyled after (`recolor()`), so read those from the live settings. */
  drawn: Settings;
  /** Settings at the time the drawing came back, for the stats panel. */
  mono: boolean;
  speed: number;
  /** How like the image the drawing is. */
  likeness?: DrawingLikeness;
  /** What became of each pin. */
  pins?: PinOutcomes;
  /** What became of each deck asked for, and its spec as it stands, for Make editable. */
  stack?: Board['stack'];
  /** The picture with its masks' tints, when any tints it, as a PNG. */
  tinted?: Blob;
};

/** Pictures the worker keeps, as it does: the last two used. */
const PICTURES = 2;

/** Runs drawings on the worker, one at a time, always drawing the latest settings next. */
export class Renderer {
  private worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
  private jobId = 0;
  private submitted: Settings | null = null;
  private busy = false;
  private queued = false;
  private timer = 0;
  private scoreId = 0;
  private scoring = new Map<number, (l: Likeness | null) => void>();
  /** Ids of the pictures the worker has, least recently used first, kept in step with its own list. */
  private sent: string[] = [];
  /** Ids of the artworks the worker has, kept in step with its own list as pictures are. */
  private sentArt: string[] = [];

  constructor(
    private settings: () => Settings,
    /** The picture to draw from, once it is loaded. */
    private picture: () => Picture | null,
    /** The board art to lay out round, once it is loaded. */
    private artwork: () => StoredArt | null,
    private onStatus: (s: RenderStatus) => void,
    private onResult: (r: RenderResult) => void,
  ) {
    this.worker.onmessage = (e: MessageEvent<Reply>) => {
      const r = e.data;
      if (r.kind === 'scored') {
        this.scoring.get(r.id)?.(r.likeness);
        this.scoring.delete(r.id);
        return;
      }
      const drawn = this.submitted;
      if (!drawn || r.id !== this.jobId) return;
      const set = this.settings();
      const current = drawn.image === set.image;
      if (r.kind === 'progress') {
        if (current) this.onStatus(working(r));
        return;
      }
      this.busy = false;
      if (!current) {
        this.dispatch();
        return;
      }
      if (r.kind === 'error' && r.missing !== undefined && this.picture()?.id === r.missing) {
        // The worker lost track of the picture; send it again with the next drawing.
        this.sent = this.sent.filter((id) => id !== r.missing);
        this.queued = true;
      } else if (r.kind === 'error') {
        this.onStatus({ text: r.text, state: 'error' });
      } else {
        this.onStatus({ text: '', state: 'idle' });
        // Pens may have changed while this drawing was on the worker; colour costs no redraw.
        const likeness = r.likeness && { ...r.likeness, look: scoreLook(drawn) };
        this.onResult(recolor({ svg: r.svg, sheet: layout(drawn).wall, layout: layout(drawn), stats: r.stats, counts: r.counts, features: r.features, size: r.size, projection: r.projection, title: r.title, titleVisible: r.titleVisible, motif: r.motif, titleMode: drawn.titleMode, plan: r.plan, ms: r.ms, drawn, mono: drawn.mono, speed: drawn.speed, likeness, pins: r.pins, stack: r.stack, tinted: r.tinted }, { ...set, mono: drawn.mono }));
      }
      this.dispatch();
    };
    this.worker.onerror = () => {
      this.busy = false;
      this.cancelQueries();
      this.sent = [];
      this.sentArt = [];
      this.onStatus({ text: 'The drawing failed. Try another image or setting.', state: 'error' });
    };
  }

  schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.queued = true;
      this.dispatch();
    }, delay);
  }

  private dispatch(): void {
    if (this.busy || !this.queued) return;
    const set = structuredClone(this.settings());
    const pic = this.picture();
    if (pic?.id !== set.image) {
      // Nothing to draw until there is an image; the image well says so.
      this.queued = false;
      this.onStatus({ text: set.image ? '' : 'Choose an image to draw from', state: 'idle' });
      return;
    }
    this.queued = false;
    this.busy = true;
    this.submitted = set;
    this.onStatus(working({ stage: 'layout' }));
    const job: Job = { kind: 'draw', id: ++this.jobId, set, circuits: circuitPreview() };
    const transfer: Transferable[] = [];
    if (!this.sent.includes(pic.id)) {
      // A copy, so the picture stays usable here once its pixels have moved to the worker.
      job.picture = { ...pic, rgba: pic.rgba.slice() };
      transfer.push(job.picture.rgba.buffer);
    }
    this.sent = [...this.sent.filter((id) => id !== pic.id), pic.id].slice(-PICTURES);
    // The artwork goes as its SVG, read on the worker; until it has loaded here, the board is laid out without it.
    const art = this.artwork();
    if (set.art && art?.id === set.art) {
      if (!this.sentArt.includes(art.id)) job.art = { id: art.id, svg: art.svg };
      this.sentArt = [...this.sentArt.filter((id) => id !== art.id), art.id].slice(-PICTURES);
    }
    this.worker.postMessage(job, transfer);
  }

  /** How like its image the drawing on show is through the pens of `set`, without drawing it again. */
  score(set: Settings): Promise<DrawingLikeness | null> {
    const drawn = this.submitted;
    if (!drawn || drawn.image !== set.image || drawn.mono !== set.mono || drawn.imageColour !== set.imageColour) return Promise.resolve(null);
    const id = ++this.scoreId;
    const look = scoreLook(set);
    return new Promise((resolve) => {
      this.scoring.set(id, (l) => resolve(l && drawn === this.submitted && look === scoreLook(this.settings()) ? { ...l, look } : null));
      this.worker.postMessage({ kind: 'score', id, set: structuredClone(set) } satisfies Job);
    });
  }

  private cancelQueries(): void {
    for (const resolve of this.scoring.values()) resolve(null);
    this.scoring.clear();
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
    this.cancelQueries();
  }
}
