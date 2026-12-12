import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { CheckIcon, CopyIcon, LockIcon, LockOpenIcon, Undo2Icon, WandSparklesIcon } from 'lucide-react';
import { Segmented } from '@/components/ui/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { PictureState } from '../app/use-picture';
import type { ArtworkState } from '../app/use-artwork';
import { ArtWell } from './art-well';
import { MotifPanel } from './motif-panel';
import { MOTIFS } from '../art-library';
import { circuitPreview, FORMAT, isDefault, MONO_INK, num } from '../app/model';
import { useSettings } from '../app/settings-context';
import { useNativeChange } from '../app/use-native-change';
import { harmonise, paletteSource, type Locks } from '../harmony';
import { currentPalette } from '../palettes';
import { DEFAULT_SETTINGS, LAYERS, PEN_COUNT, PEN_NAMES, PEN_ROLES, SHEETS, type LayerId, type Settings, type SheetId, type SheetView } from '../settings';
import { BoolSetting, NumberSetting } from './controls';
import { Caption, FoldingSection, Hint, KeyGrid, SliderField } from './fields';
import { ImageWell } from './image-well';
import { PANEL_GAP_MAX, PANELS_MAX, VIEW_ZOOM, VIEWS_MAX } from '../panels';
import { PalettePicker } from './palette-picker';
import { MaskPanel } from './mask-panel';
import { PinPanel } from './pin-panel';
import type { PictureMap } from '../image-map';
import type { PinKindId, PinOutcomes } from '../image-pins';
import { PenDot } from './title-block';

const SEP = ' · ';

type ImageSectionProps = {
  picture: PictureState;
  onFile: (file: File) => void;
  /** The board, or the drawing area when the board runs past it, mm: what the picture lies on. */
  rect: [number, number, number, number];
};

/** The picture the board is laid out after, and how it lies on the board. */
export function ImageSection({ picture, onFile, rect }: ImageSectionProps) {
  const { set, change } = useSettings();
  return (
    <FoldingSection defaultOpen summary={set.imageName || 'Choose an image'} index={1} title="Source image">
      <ImageWell picture={picture} rect={rect} fit={set.imageFit} focus={set.imageFocus} onFile={onFile} onFocus={(f) => change('imageFocus', f)} />
      <Segmented
        aria-label="Image fit"
        value={set.imageFit}
        onValueChange={(v) => change('imageFit', v)}
        className="flex w-full"
        items={[
          { value: 'fill', label: 'Fill area' },
          { value: 'fit', label: 'Fit whole image' },
        ]}
      />
      <Hint className="mt-2 mb-0">{set.imageFit === 'fill' ? 'Fill crops the image when the proportions differ.' : 'Fit keeps the whole image in view, with space around it when the proportions differ.'} Shared links carry the settings. Your image stays in this browser.</Hint>
    </FoldingSection>
  );
}

/** How the picture's light and colour are read, and how far the board may bend to them. */
export function ToneSection() {
  const { set } = useSettings();
  return (
    <FoldingSection index={2} title="Image adjustments" summary={`${FORMAT.likeness(set.likeness)} influence`}>
      <Caption>Source tone</Caption>
      <NumberSetting name="imageLight" label="Brightness" />
      <NumberSetting name="imageContrast" label="Contrast" />
      <Caption className="mt-4">How the board follows the image</Caption>
      <NumberSetting name="imageColour" label="Colour matching" hint={set.mono ? 'One black pen matches light and dark alone.' : 'At 0% the board follows light and dark alone. Increase to give the image’s colours more weight.'} />
      <NumberSetting name="likeness" label="Image likeness" hint={circuitPreview() ? 'Increase to follow finer strokes and fit more circuitry into areas with too little ink.' : 'Increase to follow finer image detail with smaller blocks and closer matching of the copper fill.'} />
      <NumberSetting name="imageHatching" label="Image-driven hatching" hint="Increase to pack hatch lines closer in dark areas and spread them out in light areas." />
      <BoolSetting name="imagePreserveSpace" label="Preserve empty space" />
      {set.imagePreserveSpace && (
        <div className="mt-2">
          <NumberSetting name="imageHighlight" label="Highlight cutoff" hint="Transparent areas stay blank. Lower the cutoff to leave light parts of the image clear too." />
        </div>
      )}
    </FoldingSection>
  );
}

type ArtworkSectionProps = {
  artwork: ArtworkState;
  picture: PictureState;
  map: PictureMap | null;
  automatic?: Settings['motif'] | null;
  /** The board, or the drawing area when the board runs past it, mm. */
  rect: [number, number, number, number];
  onFile: (file: File) => void;
  onRemove: () => void;
};

const TEXT_KEY = 'shrink-0 text-[12px] underline underline-offset-4 hover:text-foreground';

/** What the art well says while there is no artwork on hand, with a key to choose one. */
function ArtPrompt({ artwork, onChoose }: { artwork: ArtworkState; onChoose: () => void }) {
  const text = artwork.reading ? 'Reading the SVG…' : artwork.missing ? 'Choose the SVG used for this drawing to restore it here.' : 'Drop an SVG here';
  return (
    <div className="mb-3 grid place-items-center gap-2.5 rounded-md border border-dashed border-input px-4 py-5 text-center">
      <p className="m-0 text-xs leading-relaxed text-pretty text-muted-foreground">{text}</p>
      {!artwork.reading && (
        <button type="button" className="rounded-[4px] border border-input bg-background px-3 py-1.5 text-[13px] font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50" onClick={onChoose}>
          Choose SVG…
        </button>
      )}
    </div>
  );
}

/** The artwork's name, its layer, size, turn and line width. */
function ArtSettings({ onChoose, onRemove }: { onChoose: () => void; onRemove: () => void }) {
  const { set, change } = useSettings();
  return (
    <>
      <p className="-mt-1.5 mb-3 flex items-baseline justify-between gap-3">
        <span className="readout min-w-0 flex-1 truncate text-[11px] text-muted-foreground" title={set.artName}>{set.artName || 'Artwork'}</span>
        <button type="button" className={TEXT_KEY} onClick={onChoose}>Choose another</button>
        <button type="button" className={TEXT_KEY} onClick={onRemove}>Remove</button>
      </p>
      <Caption>Artwork layer</Caption>
      <Segmented
        aria-label="Art layer"
        value={set.artLayer}
        onValueChange={(v) => change('artLayer', v)}
        className="mb-4 flex w-full"
        items={[
          { value: 'copper', label: 'Copper' },
          { value: 'silk', label: 'Silkscreen' },
        ]}
      />
      <NumberSetting name="artSize" label="Artwork size" min={0.05} max={1.5} step={0.01} hint="At 100%, the artwork’s longest side spans the shorter side of the visible image." />
      <NumberSetting name="artTurn" label="Artwork rotation" min={-180} max={180} step={1} />
      <NumberSetting name="artLine" label="Stroke width" min={0.25} max={4} step={0.05} hint="1× uses the stroke widths in the SVG." />
      <KeyGrid className="mt-0 mb-3">
        <BoolSetting name="artFill" label="Hatch filled shapes" />
      </KeyGrid>
    </>
  );
}

/** An illustrated message and an imported SVG may each have their own place and layer. */
export function ArtworkSection({ artwork, picture, rect, map, automatic, onFile, onRemove }: ArtworkSectionProps) {
  const { set, change } = useSettings();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const choose = () => input.current?.click();
  const art = artwork.art;
  const image = picture.picture && picture.url ? { url: picture.url, w: picture.picture.w, h: picture.picture.h } : null;
  const design = set.motif.mode === 'auto' ? automatic : set.motif;
  const name = set.motif.mode !== 'off' && (MOTIFS.find((m) => m.id === design?.id)?.name ?? 'Auto');
  const summary = [name, set.art && (set.artName || 'Artwork')].filter(Boolean).join(SEP);
  function drop(e: DragEvent): void {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  }
  return (
    <FoldingSection index={9} title="Board artwork" summary={summary || 'Generate or add SVG'}>
      <MotifPanel automatic={automatic} picture={image} rect={rect} map={map} />
      <Caption className="mt-4 border-t pt-4">SVG artwork</Caption>
      <Hint>Place an SVG logo or drawing on the copper or silkscreen. Parts and traces leave room around it.</Hint>
      <input
        ref={input}
        type="file"
        accept=".svg,image/svg+xml"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) onFile(file);
        }}
      />
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop} className={cn('rounded-md', over && 'bg-muted')}>
        {set.art && art ? (
          <ArtWell
            source={art.svg}
            picture={image}
            rect={rect}
            set={set}
            onMove={(x, y) => {
              change('artX', x);
              change('artY', y);
            }}
          />
        ) : (
          <ArtPrompt artwork={artwork} onChoose={choose} />
        )}
      </div>
      {artwork.error && (
        <p role="alert" className="-mt-1.5 mb-3 text-xs leading-relaxed text-destructive">
          {artwork.error}
        </p>
      )}
      {set.art && <ArtSettings onChoose={choose} onRemove={onRemove} />}
      <Hint className="mb-0">{art && 'Drag the artwork or use the arrow keys to position it. '}Dark shapes add copper or ink. Light shapes cut it away. Convert text to outlines before importing. The SVG stays in this browser.</Hint>
    </FoldingSection>
  );
}

type MasksSectionProps = {
  /** Where the picture lies; null while there is none. */
  map: PictureMap | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
};

/** Shapes on the picture that ask for a block, change settings inside them, or tint the picture. */
export function MasksSection({ map, selected, onSelect }: MasksSectionProps) {
  const { set } = useSettings();
  const masks = set.imageMasks;
  const shown = masks.filter((m) => !m.off).length;
  return (
    <FoldingSection index={7} title="Image masks" summary={masks.length ? `${shown} of ${masks.length} enabled` : 'Adjust an area'}>
      <MaskPanel map={map} selected={selected} onSelect={onSelect} />
    </FoldingSection>
  );
}

type PinsSectionProps = {
  selected: string | null;
  onSelect: (id: string | null) => void;
  onAdd?: (kind: PinKindId) => void;
  outcomes?: PinOutcomes;
};

/** Parts, connectors and blocks pinned to the picture, which the board is laid out round. */
export function PinsSection({ selected, onSelect, onAdd, outcomes }: PinsSectionProps) {
  const { set } = useSettings();
  const pins = set.imagePins;
  const missed = pins.filter((p) => !p.off && outcomes?.[p.id] === false).length;
  return (
    <FoldingSection index={8} title="Placement pins" summary={pins.length ? `${pins.length} ${pins.length === 1 ? 'pin' : 'pins'}${missed ? `${SEP}${missed} no room` : ''}` : 'Place parts or blocks'}>
      <PinPanel selected={selected} onSelect={onSelect} onAdd={onAdd} outcomes={outcomes} edge={set.boardEdge} />
    </FoldingSection>
  );
}

const PANEL_CHOICES = Array.from({ length: PANELS_MAX }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
const VIEW_CHOICES = Array.from({ length: VIEWS_MAX }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));

/** A view's zoom on a logarithmic dial, 0 to 1000, rounded to a twentieth. */
const viewDial = (z: number) => Math.round((Math.log(z / VIEW_ZOOM[0]) / Math.log(VIEW_ZOOM[1] / VIEW_ZOOM[0])) * 1000);
const fromViewDial = (v: number) => Math.round(VIEW_ZOOM[0] * (VIEW_ZOOM[1] / VIEW_ZOOM[0]) ** (v / 1000) * 20) / 20;

/** A scale as the margin notes letter it: 3:1, 1:2. */
const ratio = (z: number) => (z >= 1 ? `${Math.round(z * 100) / 100}:1` : `1:${Math.round(100 / z) / 100}`);

/** How the sheets of a set are summed up: tiles across and down, or views. */
function sheetsSummary(set: Settings): string {
  const label = SHEETS[set.sheet].label;
  if (set.panelMode === 'views') return set.views.length > 1 ? `${set.views.length} views on ${label}` : label;
  return set.panelCols * set.panelRows > 1 ? `${set.panelCols} × ${set.panelRows} ${label}` : label;
}

export function SheetSection() {
  const { set, change } = useSettings();
  const views = set.panelMode === 'views';
  const several = views ? set.views.length > 1 : set.panelCols * set.panelRows > 1;
  return (
    <FoldingSection index={11} title="Sheet layout" summary={[sheetsSummary(set), set.landscape ? 'landscape' : 'portrait'].join(SEP)}>
      <Caption>Paper size and orientation</Caption>
      <div className="mb-3 flex gap-2">
        <Select value={set.sheet} onValueChange={(v) => change('sheet', v as SheetId)}>
          <SelectTrigger aria-label="Sheet size" className="h-9 min-w-0 flex-1 rounded-md bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-md">
            {Object.entries(SHEETS).map(([id, s]) => (
              <SelectItem key={id} value={id} className="rounded-[4px]">
                {s.label}
                <span className="readout text-[11px] text-muted-foreground">
                  {set.landscape ? s.size[0] : s.size[1]} × {set.landscape ? s.size[1] : s.size[0]} mm
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Segmented
          aria-label="Orientation"
          value={String(set.landscape)}
          onValueChange={(v) => change('landscape', v === 'true')}
          items={[
            { value: 'true', title: 'Landscape', label: <OrientationIcon landscape /> },
            { value: 'false', title: 'Portrait', label: <OrientationIcon /> },
          ]}
        />
      </div>
      <NumberSetting name="margin" label="Margin" min={5} max={60} step={1} />
      <KeyGrid className="mt-0">
        <BoolSetting name="frame" label="Frame line" />
        <BoolSetting name="marginalia" label="Margin notes" />
      </KeyGrid>
      {set.marginalia && (
        <div className="mt-2">
          <Hint>The margin holds the board details, scale bar and credit. Widen it if the notes need more room.</Hint>
          <label className="grid gap-1 text-[13px]">
            Creator credit
            <input key={set.imageCreator} className="rounded-md border border-input bg-card px-2 py-1" maxLength={60}
              defaultValue={set.imageCreator} onBlur={(e) => change('imageCreator', e.currentTarget.value.trim())}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </label>
        </div>
      )}
      <KeyGrid className="mb-2">
        <BoolSetting name="customBackground" label="SVG background" />
      </KeyGrid>
      {set.customBackground && (
        <label className="mb-2 flex items-center gap-3 text-[13px]">
          <input type="color" className="swatch" aria-label="Background colour" value={set.background} onChange={(e) => change('background', e.currentTarget.value)} />
          Background colour <span className="readout text-muted-foreground uppercase">{set.background}</span>
        </label>
      )}
      <Hint>{set.customBackground ? 'The preview and SVG use this colour. The plotter leaves the paper bare.' : 'The SVG has a transparent background. Switch this on to choose a paper colour.'}</Hint>
      <Caption className="mt-4">Sheet arrangement</Caption>
      <div className="mb-3">
        <Segmented
          aria-label="Sheet arrangement"
          value={set.panelMode}
          onValueChange={(v) => change('panelMode', v)}
          className="h-8 w-full"
          items={[
            { value: 'tiles', label: 'Tile one drawing' },
            { value: 'views', label: 'Separate views' },
          ]}
        />
      </div>
      <Hint>{views
        ? 'Each sheet shows the same board at its own centre and zoom. Edit masks, pins and the title on the first view.'
        : 'Choose 1 × 1 for a single sheet, or spread one drawing across a grid. The margins and gaps cut through the drawing.'}</Hint>
      {views ? <ViewSettings /> : (
        <div className="mb-3 grid grid-cols-2 gap-3">
          {(['panelCols', 'panelRows'] as const).map((key) => (
            <div key={key}>
              <div className="mb-1 text-[13px]">{key === 'panelCols' ? 'Sheets across' : 'Sheets down'}</div>
              <Segmented aria-label={key === 'panelCols' ? 'Sheets across' : 'Sheets down'} value={String(set[key])} onValueChange={(v) => change(key, Number(v))} className="h-8 w-full [&_button]:px-1" items={PANEL_CHOICES} />
            </div>
          ))}
        </div>
      )}
      {several && <NumberSetting name="panelGap" label="Gap between sheets" min={0} max={PANEL_GAP_MAX} step={1} hint="Measure between paper edges as hung, including the frames. Download gives you one SVG per sheet in a ZIP." />}
    </FoldingSection>
  );
}

/** How many views, and each one's centre and zoom. */
function ViewSettings() {
  const { set, change } = useSettings();
  const setViews = (views: SheetView[], fromSlider = false) => change('views', views, fromSlider);
  const count = (n: number) => {
    const next = set.views.slice(0, n);
    while (next.length < n) next.push({ ...(DEFAULT_SETTINGS.views[next.length] ?? next[next.length - 1]) });
    setViews(next);
  };
  const edit = (i: number, v: Partial<SheetView>) => setViews(set.views.map((o, j) => (j === i ? { ...o, ...v } : o)), true);
  return (
    <>
      <div className="mb-3">
        <div className="mb-1 text-[13px]">Number of views</div>
        <Segmented aria-label="Number of views" value={String(set.views.length)} onValueChange={(v) => count(Number(v))} className="h-8 w-full" items={VIEW_CHOICES} />
      </div>
      {/* A view is its place in the row, so its number is its key. */}
      {VIEW_CHOICES.slice(0, set.views.length).map(({ value }, i) => {
        const v = set.views[i];
        return (
          <fieldset key={value} className="mb-3 min-w-0">
            <legend className="micro mb-2">View {value}</legend>
            <SliderField label="Zoom" min={0} max={1000} step={1} value={viewDial(v.zoom)} display={`${num(v.zoom)}× · ${ratio(set.zoom * v.zoom)}`} onChange={(d) => edit(i, { zoom: fromViewDial(d) })} />
            <SliderField label="Centre from left" min={0} max={1} step={0.01} value={v.x} display={FORMAT.titleX(v.x)} onChange={(x) => edit(i, { x })} />
            <SliderField label="Centre from top" min={0} max={1} step={0.01} value={v.y} display={FORMAT.titleY(v.y)} onChange={(y) => edit(i, { y })} />
          </fieldset>
        );
      })}
    </>
  );
}

function OrientationIcon({ landscape = false }: { landscape?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      {landscape ? <rect x="1.5" y="4" width="13" height="8.5" rx="1" /> : <rect x="3.75" y="1.5" width="8.5" height="13" rx="1" />}
    </svg>
  );
}

type PensSectionProps = {
  /** Replace every pen at once. */
  onPalette: (pens: Settings['pens']) => void;
  /** Live-update one pen while its picker is open. */
  onPen: (index: number, color: string) => void;
  /** A pen edit was committed. */
  onPenCommit: () => void;
};

const UNLOCKED: Locks = Array<boolean>(PEN_COUNT).fill(false);
const HISTORY = 30;

export function PensSection({ onPalette, onPen, onPenCommit }: PensSectionProps) {
  const { set } = useSettings();
  const [locks, setLocks] = useState<Locks>(UNLOCKED);
  const [history, setHistory] = useState<Settings['pens'][]>([]);
  /** Which wheel the last harmonised set was built on, while the pens are still that set. */
  const [made, setMade] = useState<{ pens: Settings['pens']; scheme: string } | null>(null);
  /** Counts how often each pen was harmonised, so a new colour replays its entrance. */
  const [rounds, setRounds] = useState(() => Array<number>(PEN_COUNT).fill(0));
  const scheme = made && made.pens.every((c, i) => c === set.pens[i]) ? made.scheme : null;
  const paletteName = currentPalette(set.pens)?.name ?? (scheme ? `Custom · ${scheme}` : 'Custom');
  const allLocked = locks.every(Boolean);

  function replace(pens: Settings['pens']): void {
    setHistory((h) => [...h.slice(-(HISTORY - 1)), set.pens]);
    onPalette(pens);
  }

  function harmoniseUnlocked(): void {
    const next = harmonise(set.pens, locks);
    setMade(next);
    setRounds((r) => r.map((n, i) => (locks[i] ? n : n + 1)));
    replace(next.pens);
  }

  function undo(): void {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    onPalette(prev);
  }

  function toggleLock(i: number, on = !locks[i]): void {
    setLocks((l) => l.map((v, j) => (j === i ? on : v)));
  }

  return (
    <FoldingSection
      index={12}
      title="Pens"
      summary={
        <span className="inline-flex items-center gap-2">
          {[set.mono ? 'One pen' : paletteName, FORMAT.penWidth(set.penWidth)].join(SEP)}
          <span className="inline-flex gap-0.5">
            {(set.mono ? [MONO_INK] : set.pens).map((c, i) => (
              <PenDot key={PEN_NAMES[i]} color={c} size={9} />
            ))}
          </span>
        </span>
      }
    >
      <Caption>Plot setup</Caption>
      <KeyGrid className="mt-0 mb-3">
        <BoolSetting name="mono" label="One black pen" />
      </KeyGrid>
      {set.mono && <Hint>The whole drawing uses black. Switch this off to use your palette and layer assignments again.</Hint>}
      <NumberSetting name="penWidth" label="Pen width" min={0.1} max={1} step={0.05} hint="A wider nib spaces hatch lines farther apart and leaves out details too small to plot." />
      <NumberSetting name="speed" label="Plot speed" min={10} max={120} step={5} hint="Pen-down speed for USB plotting, G-code files and the estimated plot time." />
      <div className="mt-4 mb-2 flex items-baseline justify-between gap-2">
        <Caption className="mb-0">Palette presets</Caption>
        <span className="readout truncate text-[11px] text-muted-foreground">{paletteName}</span>
      </div>
      <PalettePicker
        pens={set.pens}
        disabled={set.mono}
        onPick={(pens) => {
          setLocks(UNLOCKED);
          replace(pens);
        }}
      />
      <fieldset disabled={set.mono} className="mt-4 mb-4 min-w-0 transition-opacity disabled:opacity-45">
        <legend className="micro mb-2">Individual pen colours</legend>
        <ol className="m-0 list-none overflow-hidden rounded-t-md border border-input bg-card p-0">
          {set.pens.map((color, i) => (
            <li key={PEN_NAMES[i]} className="flex items-center border-b last:border-b-0 hover:bg-muted/60">
              <label title={PEN_ROLES[i]} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pl-3">
                <span className="readout w-3 text-[11px] text-muted-foreground">{i + 1}</span>
                <span key={rounds[i]} className={cn('flex', rounds[i] > 0 && 'pen-in')} style={{ '--d': `${i * 45}ms` } as CSSProperties}>
                  <PenSwatch
                    color={color}
                    label={`${PEN_NAMES[i]} pen colour`}
                    onInput={(c) => {
                      // A colour set by hand is one to keep.
                      toggleLock(i, true);
                      onPen(i, c);
                    }}
                    onCommit={onPenCommit}
                  />
                </span>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="text-[13px] font-medium">{PEN_NAMES[i]}</span>
                  <span className="readout text-[11px] text-muted-foreground uppercase">{color}</span>
                </span>
              </label>
              <LockKey locked={locks[i]} pen={PEN_NAMES[i]} onToggle={() => toggleLock(i)} />
            </li>
          ))}
        </ol>
        <div className="flex h-10 items-stretch gap-1 rounded-b-md border border-t-0 border-input bg-muted/40 p-1">
          <button
            type="button"
            onClick={harmoniseUnlocked}
            disabled={allLocked}
            title={allLocked ? 'Every pen is locked' : 'New colours for the unlocked pens, matched to the locked ones'}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-[4px] border border-input bg-background px-3 text-[13px] font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 active:shadow-[inset_0_1px_2px_rgb(0_0_0/0.1)] disabled:opacity-45"
          >
            <WandSparklesIcon className="size-3.5" />
            Harmonise
          </button>
          <IconKey label="Undo palette change" disabled={!history.length} onClick={undo}>
            <Undo2Icon className="size-3.5" />
          </IconKey>
          <CopyKey pens={set.pens} name={currentPalette(set.pens)?.name} />
        </div>
      </fieldset>
      <Hint className="-mt-2 mb-4">Pick a colour to lock that pen. Harmonise gives the unlocked pens new colours that work with the locked ones.</Hint>
      <LayerPens />
    </FoldingSection>
  );
}

function IconKey({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid w-8 place-items-center rounded-[4px] border border-input bg-background text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:shadow-[inset_0_1px_2px_rgb(0_0_0/0.1)] disabled:opacity-45 disabled:hover:bg-background"
    >
      {children}
    </button>
  );
}

function LockKey({ locked, pen, onToggle }: { locked: boolean; pen: string; onToggle: () => void }) {
  const Icon = locked ? LockIcon : LockOpenIcon;
  return (
    <button
      type="button"
      aria-pressed={locked}
      aria-label={`Lock ${pen} pen`}
      title={locked ? `${pen} is kept when harmonising` : `Keep ${pen} when harmonising`}
      onClick={onToggle}
      className={cn(
        'mr-1.5 grid size-8 place-items-center rounded-[4px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        locked ? 'text-foreground' : 'text-muted-foreground/60 hover:text-foreground'
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

/** Copies the pens as a line for PALETTES, so a good find can become a default. */
function CopyKey({ pens, name }: { pens: Settings['pens']; name?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <IconKey
      label={copied ? 'Copied' : 'Copy palette as code'}
      onClick={() => {
        navigator.clipboard.writeText(paletteSource(pens, name)).then(
          () => setCopied(true),
          () => setCopied(false)
        );
      }}
    >
      {copied ? <CheckIcon className="size-3.5 text-foreground" /> : <CopyIcon className="size-3.5" />}
    </IconKey>
  );
}

function PenSwatch({ color, label, onInput, onCommit }: { color: string; label: string; onInput: (c: string) => void; onCommit: () => void }) {
  const ref = useNativeChange<HTMLInputElement>(onCommit);
  return <input ref={ref} type="color" className="swatch" value={color} aria-label={label} onChange={(e) => onInput(e.currentTarget.value)} />;
}

/** Puts every setting back to its default, keeping the image, after asking once. */
export function ResetSettings({ onReset }: { onReset: () => void }) {
  const { set } = useSettings();
  const [asking, setAsking] = useState(false);
  const clean = isDefault(set);
  return (
    <p className="mt-0 mb-0 flex min-h-12 items-center justify-between gap-3 border-t text-[12px]">
      {asking && !clean ? (
        <>
          <span className="text-muted-foreground">Reset every setting? The image and imported SVG stay.</span>
          <span className="flex gap-3">
            <button type="button" className="underline underline-offset-4" onClick={() => setAsking(false)}>Cancel</button>
            <button
              type="button"
              className="font-medium text-destructive underline underline-offset-4"
              onClick={() => {
                setAsking(false);
                onReset();
              }}
            >
              Reset
            </button>
          </span>
        </>
      ) : (
        <>
          <span className="text-muted-foreground">{clean ? 'All settings are at their defaults.' : 'Some settings differ from the defaults.'}</span>
          <button type="button" disabled={clean} className="underline underline-offset-4 disabled:no-underline disabled:opacity-40" onClick={() => setAsking(true)}>
            Reset to defaults
          </button>
        </>
      )}
    </p>
  );
}

/** Optional assignments keep the five physical pens and their plot order. */
function LayerPens() {
  const { set, change } = useSettings();
  return (
    <div>
      <BoolSetting name="customLayerPens" label="Assign pens by feature" />
      {set.customLayerPens && (
        <>
          <Hint className="mt-2">{set.mono
            ? 'Switch off One black pen to edit these assignments.'
            : 'Default uses the usual pens for that feature. Choose a numbered pen to draw the whole feature with it. Switching assignments off keeps your choices.'}</Hint>
          <fieldset disabled={set.mono} className="space-y-2 disabled:opacity-45">
            <legend className="sr-only">Layer pen assignments</legend>
            {(Object.entries(LAYERS) as [LayerId, string][]).map(([layer, label]) => (
              <div key={layer} className="grid grid-cols-[1fr_150px] items-center gap-2">
                <span className="text-[12px]">{label}</span>
                <Select disabled={set.mono} value={String(set.layerPens[layer] ?? 'default')} onValueChange={(value) => {
                  const next = { ...set.layerPens };
                  if (value === 'default') delete next[layer];
                  else next[layer] = Number(value);
                  change('layerPens', next);
                }}>
                  <SelectTrigger aria-label={`${label} pen`} className="h-8 w-full bg-card"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Default</SelectItem>
                    {PEN_NAMES.map((name, i) => (
                      <SelectItem key={name} value={String(i)}><PenDot color={set.pens[i]} size={9} />{i + 1} {name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
            <button type="button" className="text-[12px] underline underline-offset-4" onClick={() => change('layerPens', {})}>Reset assignments</button>
          </fieldset>
        </>
      )}
    </div>
  );
}
