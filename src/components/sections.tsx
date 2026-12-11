import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { CheckIcon, CopyIcon, LockIcon, LockOpenIcon, ShuffleIcon, Undo2Icon, WandSparklesIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { PictureState } from '../app/use-picture';
import type { ArtworkState } from '../app/use-artwork';
import { ArtWell } from './art-well';
import { circuitPreview, FORMAT, isDefault, MONO_INK, num, POUR_ROUND_MAX, type BoolKey } from '../app/model';
import { useSettings } from '../app/settings-context';
import { useNativeChange } from '../app/use-native-change';
import { harmonise, paletteSource, type Locks } from '../harmony';
import { currentPalette } from '../palettes';
import { DEFAULT_SETTINGS, LAYERS, PEN_COUNT, PEN_NAMES, PEN_ROLES, SHEETS, type LayerId, type Settings, type SheetId, type SheetView } from '../settings';
import { BoolSetting, NumberSetting } from './controls';
import { Caption, FoldingSection, Hint, Key, KeyGrid, SliderField } from './fields';
import { EXOTIC_TYPE_IDS, EXOTIC_TYPES, PART_TYPE_IDS, PART_TYPES, validExoticTypes, validPartTypes } from '../part-types';
import { ImageWell } from './image-well';
import { PANEL_GAP_MAX, PANELS_MAX, VIEW_ZOOM, VIEWS_MAX } from '../panels';
import { PalettePicker } from './palette-picker';
import { MaskPanel } from './mask-panel';
import { PinPanel } from './pin-panel';
import { RulePanel } from './rule-panel';
import { isExotic, type ComponentTypeId } from '../part-rules';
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
    <FoldingSection defaultOpen summary={set.imageName || 'No image'} index={1} title="Image">
      <ImageWell picture={picture} rect={rect} fit={set.imageFit} focus={set.imageFocus} onFile={onFile} onFocus={(f) => change('imageFocus', f)} />
      <Segmented
        aria-label="Image fit"
        value={set.imageFit}
        onValueChange={(v) => change('imageFit', v)}
        className="mb-4 flex w-full"
        items={[
          { value: 'fill', label: 'Fill' },
          { value: 'fit', label: 'Fit' },
        ]}
      />
      <Hint className="mt-2 mb-0">The board is laid out so that, seen from a step away, it looks like the image. The image stays in this browser: links carry the settings, but not the image itself.</Hint>
    </FoldingSection>
  );
}

/** How the picture's light and colour are read, and how far the board may bend to them. */
export function ToneSection() {
  const { set } = useSettings();
  return (
    <FoldingSection index={2} title="Image tone" summary={`${FORMAT.likeness(set.likeness)} likeness`}>
      <NumberSetting name="imageLight" label="Brightness" min={-1} max={1} step={0.05} />
      <NumberSetting name="imageContrast" label="Contrast" min={0.5} max={2} step={0.05} />
      <NumberSetting name="imageColour" label="Colour" min={0} max={1} step={0.01} hint="How much the image’s colours count against its light and dark." />
      <NumberSetting name="likeness" label="Likeness" min={0} max={1} step={0.01} hint={circuitPreview() ? "Higher likeness follows smaller image strokes and fits more connected groups into underdrawn areas." : "Closer to the image, or more like an ordinary board: how small the blocks may get, and how hard the ground pour is tuned to the picture."} />
      <NumberSetting name="imageHatching" label="Hatching from image" min={0} max={1} step={0.01} hint="Closer hatch lines on package tops, shaded sides and shadows where the image is dark, wider where it is light." />
      <BoolSetting name="imagePreserveSpace" label="Preserve empty space" />
      {set.imagePreserveSpace && <NumberSetting name="imageHighlight" label="Highlight cutoff" min={0} max={1} step={0.01} hint="Transparent areas stay blank. Lower the cutoff to clear light parts of the picture too." />}
    </FoldingSection>
  );
}

type ArtworkSectionProps = {
  artwork: ArtworkState;
  picture: PictureState;
  /** The board, or the drawing area when the board runs past it, mm. */
  rect: [number, number, number, number];
  onFile: (file: File) => void;
  onRemove: () => void;
};

const TEXT_KEY = 'shrink-0 text-[12px] underline underline-offset-4 hover:text-foreground';

/** What the art well says while there is no artwork on hand, with a key to choose one. */
function ArtPrompt({ artwork, onChoose }: { artwork: ArtworkState; onChoose: () => void }) {
  const text = artwork.reading ? 'Reading the SVG…' : artwork.missing ? 'This drawing used an SVG that isn’t stored in this browser.' : 'Drop an SVG, or choose one';
  return (
    <div className="mb-3 grid place-items-center gap-2.5 rounded-md border border-dashed border-input px-4 py-5 text-center">
      <p className="m-0 text-xs leading-relaxed text-pretty text-muted-foreground">{text}</p>
      {!artwork.reading && (
        <button type="button" className="rounded-[4px] border border-input bg-background px-3 py-1.5 text-[13px] font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50" onClick={onChoose}>
          Choose…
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
      <NumberSetting name="artSize" label="Size" min={0.05} max={1.5} step={0.01} />
      <NumberSetting name="artTurn" label="Turn" min={-180} max={180} step={1} />
      <NumberSetting name="artLine" label="Line width" min={0.25} max={4} step={0.05} hint="Stroke widths as a share of the SVG’s own." />
      <KeyGrid className="mt-0 mb-3">
        <BoolSetting name="artFill" label="Solid fills" />
      </KeyGrid>
    </>
  );
}

/** An SVG laid into the copper or silkscreen as graphics, which the board is laid out round. */
export function ArtworkSection({ artwork, picture, rect, onFile, onRemove }: ArtworkSectionProps) {
  const { set, change } = useSettings();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const choose = () => input.current?.click();
  const art = artwork.art;
  function drop(e: DragEvent): void {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  }
  return (
    <FoldingSection index={5} title="Board art" summary={set.art ? `${set.artName || 'Artwork'}${SEP}${set.artLayer === 'silk' ? 'silkscreen' : 'copper'}` : 'None'}>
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
            svg={art.svg}
            picture={picture.picture && picture.url ? { url: picture.url, w: picture.picture.w, h: picture.picture.h } : null}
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
      <Hint className="mb-0">Graphics in the copper or silkscreen, wired to nothing: parts and traces keep clear and the board is laid out round them. Dark shapes lay copper or ink, light shapes painted over them cut it away. Convert text to outlines first. Drag the artwork to move it. Like the image, it stays in this browser.</Hint>
    </FoldingSection>
  );
}

/** The board itself: its size and view, and how it is laid out. */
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
    <FoldingSection index={3} title="Masks" summary={masks.length ? `${shown} of ${masks.length} in the drawing` : 'None'}>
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
    <FoldingSection index={4} title="Pins" summary={pins.length ? `${pins.length} ${pins.length === 1 ? 'pin' : 'pins'}${missed ? `${SEP}${missed} no room` : ''}` : 'None'}>
      <PinPanel selected={selected} onSelect={onSelect} onAdd={onAdd} outcomes={outcomes} edge={set.boardEdge} />
    </FoldingSection>
  );
}

export function BoardSection({ onTitleMode, movingTitle, onEditTitle, titleUnavailable }: { onTitleMode: (mode: Settings['titleMode']) => void; movingTitle: boolean; onEditTitle: (active: boolean) => void; titleUnavailable: boolean }) {
  const { set } = useSettings();
  return (
    <FoldingSection index={6} title="Board" summary={[FORMAT.zoom(set.zoom), FORMAT.bearing(set.bearing), FORMAT.tilt(set.tilt), FORMAT.era(set.era)].join(SEP)}>
      <NumberSetting name="zoom" label="Scale" min={0} max={1000} step={1} hint="Sheet millimetres per board millimetre. A smaller scale makes a bigger board with more parts, which follows finer detail in the image." />
      <NumberSetting name="bearing" label="Rotation" min={0} max={359} step={1} hint="Turns the board under the view. At 0° its long edge faces you square on." />
      <NumberSetting name="tilt" label="Tilt" min={20} max={70} step={1} hint="How high you look from. Lower is more dramatic, higher shows more of the picture." />
      <KeyGrid className="mt-0 mb-3">
        <BoolSetting name="boardEdge" label="Whole board" />
      </KeyGrid>
      <Hint>{set.boardEdge ? 'The whole board in view, with its edges, corners and mounting holes. It takes the picture’s proportions.' : 'The board runs past the drawing on every side, and the picture lies flat on the sheet.'}</Hint>
      {set.boardEdge && <NumberSetting name="cornerRadius" label="Corner radius" min={0} max={10} step={0.5} />}
      <Caption className="mt-4">Title and revision</Caption>
      <Segmented aria-label="Title placement" value={set.titleMode} onValueChange={onTitleMode} className="mb-2 flex w-full"
        items={[{ value: 'auto', label: 'Auto' }, { value: 'manual', label: 'Manual' }, { value: 'hidden', label: 'Hidden' }]} />
      {set.titleMode === 'manual' && <>
        <Button type="button" variant="outline" size="sm" className="mb-2" onClick={() => onEditTitle(!movingTitle)}>
          {movingTitle ? 'Done' : 'Move on preview'}
        </Button>
        {movingTitle && <Hint>Drag the title or click a clear spot. Releasing it finishes placement.</Hint>}
        <Hint>X runs from the board’s left edge and Y from its far edge.</Hint>
        <NumberSetting name="titleX" label="Title X" min={0} max={1} step={0.001} />
        <NumberSetting name="titleY" label="Title Y" min={0} max={1} step={0.001} />
        <NumberSetting name="titleHeight" label="Letter height" min={1.6} max={6} step={0.1} />
        {titleUnavailable && <Hint role="status">The title cannot be drawn here. Choose clear, visible silkscreen or adjust the letter height.</Hint>}
      </>}
      <NumberSetting name="era" label="Technology" min={0} max={1} step={0.01} hint="From surface-mount parts to through-hole parts in the manner of older boards: DIP chips, axial resistors, radial capacitors, regulators on heat sinks." />
      <NumberSetting name="density" label="Density" min={-1} max={1} step={0.01} hint="Pack parts more sparsely or more densely than the image alone asks for." />
      <NumberSetting name="blockSize" label="Block size" min={0.5} max={2} step={0.01} hint="Small blocks keep a patchwork of the image; large ones merge it into a few functional areas." />
      <NumberSetting name="routing" label="Routing" min={0} max={12} step={0.01} hint={circuitPreview() ? "Above 400%, reserve long pin-to-pin buses before placing local circuits. Higher values favour longer runs across the board." : "Higher values wire more pins. Above 400%, distant signal pins get first choice of a continuous top-side route."} />
      <NumberSetting name="contours" label="Buses follow image lines" min={0} max={1} step={0.01} hint="Run the buses in routing blocks along the image’s lines rather than the block’s longer side." />
      <NumberSetting name="buses" label="Spreading buses" min={0} max={1} step={0.01} hint="Share of chips and connectors that send a few pins out side by side, the lines then spreading to nearby parts and vias. Routing sets how many lines." />
      <TraceSettings />
    </FoldingSection>
  );
}

/** How the traces are laid: their corners, width, how they gather and how buses are tuned. */
function TraceSettings() {
  const { set, change } = useSettings();
  return (
    <>
      <Caption className="mt-4">Traces</Caption>
      <Segmented
        aria-label="Trace corners"
        value={set.traceCorners}
        onValueChange={(v) => change('traceCorners', v)}
        className="mb-2 flex w-full"
        items={[
          { value: 'angled', label: 'Angled' },
          { value: 'curved', label: 'Curved' },
        ]}
      />
      <Hint>{set.traceCorners === 'angled' ? 'Corners turn by 45°, and square ones are mitred, as layout tools draw them.' : 'Corners turn on arcs, as on hand-taped boards of the 1970s.'}</Hint>
      <NumberSetting name="traceWidth" label="Trace width" min={0.5} max={2} step={0.05} hint="Against the usual 0.2 mm signal and 0.5 mm supply traces. Wider traces keep farther apart and leave fine-pitch pins less often." />
      <NumberSetting name="bundling" label="Bundling" min={0} max={1} step={0.01} hint="How strongly traces run side by side in channels, as hand routing does, rather than each its own shortest way." />
      <NumberSetting name="meanders" label="Length tuning" min={0} max={1} step={0.01} hint="Share of buses between chips whose shorter lines meander to match the longest, where there is room beside them." />
      <KeyGrid className="mt-0">
        <BoolSetting name="teardrops" label="Teardrops" />
      </KeyGrid>
    </>
  );
}

/** How the ground pour's planes are shaped. */
function PourSettings() {
  return (
    <>
      <Caption className="mt-4">Ground pour</Caption>
      <NumberSetting name="pourForm" label="Organic to angular" min={0} max={1} step={0.01} hint="From outlines that follow the image’s own curves to planes with only 45° and 90° edges in broad, simple shapes." />
      <NumberSetting name="pourRound" label="Rounded corners" min={0} max={POUR_ROUND_MAX} step={0.1} hint="Radius on paper that every corner of a plane is rounded to, square ones included." />
      <NumberSetting name="pourLeast" label="Smallest pour" min={0} max={1000} step={1} hint="Planes smaller than this on paper are left out, scraps between traces included." />
      <NumberSetting name="pourMost" label="Largest pour" min={0} max={1000} step={1} hint="Planes larger than this on paper are split across their middle, with a gap between the pieces. Kept at least twice the smallest." />
    </>
  );
}

const LAYER_KEYS: [BoolKey, string][] = [
  ['pour', 'Ground pour'],
  ['silkscreen', 'Silkscreen'],
  ['designators', 'Designators'],
  ['heatsinks', 'Heat sinks'],
  ['mountingHoles', 'Mounting holes'],
  ['leads', 'Leads and pins'],
  ['topHatch', 'Dark package tops'],
];

/** What is drawn on and above the board. */
export function PartsSection() {
  const { set, change } = useSettings();
  const off = new Set(set.partsOff);
  const exotic = new Set(set.exotics);
  const layers = `${LAYER_KEYS.filter(([k]) => set[k]).length} of ${LAYER_KEYS.length} layers`;
  const summary = [layers, off.size ? `${PART_TYPE_IDS.length - off.size} of ${PART_TYPE_IDS.length} components` : '', exotic.size ? `${exotic.size} exotic` : '', set.partRules.length ? `${set.partRules.length} ${set.partRules.length === 1 ? 'rule' : 'rules'}` : ''].filter(Boolean).join(SEP);
  const idle = (t: ComponentTypeId) => (isExotic(t) ? (exotic.has(t) ? undefined : 'Switched off under Exotic components: switch it on for this rule to apply.') : off.has(t) ? 'Switched off under Components: switch it on for this rule to apply.' : undefined);
  return (
    <FoldingSection index={7} title="Parts and copper" summary={summary}>
      <Caption>Component mix</Caption>
      <NumberSetting name="smallParts" label="Small parts" min={0} max={2} step={0.05} />
      <NumberSetting name="mediumParts" label="Medium parts" min={0} max={2} step={0.05} />
      <NumberSetting name="largeParts" label="Large parts" min={0} max={2} step={0.05} />
      <Hint>Relative weights for footprints under 4 mm, 4 to under 9 mm, and 9 mm or more. Zero excludes a size. Plan shows the counts that fit.</Hint>
      <NumberSetting name="heightScale" label="Part height" min={0.25} max={3} step={0.05} hint="How tall parts stand, against their real height." />
      <Caption className="mt-4">Layers</Caption>
      <KeyGrid className="mt-0">
        {LAYER_KEYS.map(([k, label]) => (
          <BoolSetting key={k} name={k} label={label} />
        ))}
      </KeyGrid>
      {set.pour && <PourSettings />}
      <Caption className="mt-4">Components</Caption>
      <KeyGrid className="mt-0">
        {PART_TYPE_IDS.map((t) => (
          <Key key={t} label={PART_TYPES[t]} on={!off.has(t)} onChange={(on) => change('partsOff', validPartTypes(on ? set.partsOff.filter((x) => x !== t) : [...set.partsOff, t]))} />
        ))}
      </KeyGrid>
      <Hint className="mt-2 mb-0">Switched-off types are left out and other parts take their room. Pinned parts stay.</Hint>
      <Caption className="mt-4">Exotic components</Caption>
      <KeyGrid className="mt-0">
        {EXOTIC_TYPE_IDS.map((t) => (
          <Key key={t} label={EXOTIC_TYPES[t]} on={exotic.has(t)} onChange={(on) => change('exotics', validExoticTypes(on ? [...set.exotics, t] : set.exotics.filter((x) => x !== t)))} />
        ))}
      </KeyGrid>
      <Hint className="mt-2 mb-0">Off until switched on. Each type switched on puts a few of its parts where the picture suits them. Pins place them either way.</Hint>
      <Caption className="mt-4">Component rules</Caption>
      <RulePanel rules={set.partRules} onChange={(rules, fromSlider) => change('partRules', rules, fromSlider)} idle={idle} />
      <Hint className="mt-2 mb-0">Pick a type of component to make it more or less likely and to set the smallest and largest of its parts, measured along the longer side with the pads. Parts outside the sizes are swapped for the nearest size that is allowed. Orientation lays the type’s parts across the sheet or up it, or mixes the two. Masks can set rules of their own. Pins follow a rule’s sizes and orientation, but always put their part down.</Hint>
    </FoldingSection>
  );
}

/** How finely the drawing is made, and how loose its hand. */
export function DrawingSection() {
  const { set } = useSettings();
  return (
    <FoldingSection index={8} title="Drawing detail" summary={`${FORMAT.detail(set.detail)} detail${set.humanize ? SEP + FORMAT.humanize(set.humanize) + ' humanized' : ''}`}>
      <NumberSetting name="detail" label="Detail" min={0.25} max={2} step={0.05} hint="How close the hatching and textures are, and how small a thing can be before it is left out." />
      <NumberSetting name="humanize" label="Humanize" min={0} max={1} step={0.01} hint="From precise linework to a loose hand sketch, with wobbly lines and imperfect starts and stops." />
    </FoldingSection>
  );
}

export function LightSection() {
  const { set } = useSettings();
  return (
    <FoldingSection index={9} title="Light" summary={set.shadows ? `Sun ${FORMAT.sunAngle(set.sunAngle)} at ${FORMAT.sunHeight(set.sunHeight)}` : 'No shadows'}>
      <KeyGrid className="mt-0 mb-4">
        <BoolSetting name="shadows" label="Shadows" />
        <BoolSetting name="shadeWalls" label="Shade sides" />
      </KeyGrid>
      <NumberSetting name="sunAngle" label="Sun direction" min={0} max={359} step={1} hint="Clockwise from the top of the view." />
      <NumberSetting name="sunHeight" label="Sun height" min={12} max={75} step={1} hint="A low sun casts long shadows." />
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
    <FoldingSection index={10} title="Sheet" summary={[sheetsSummary(set), set.landscape ? 'landscape' : 'portrait', FORMAT.margin(set.margin)].join(SEP)}>
      <div className="mb-4 flex gap-2">
        <Select value={set.sheet} onValueChange={(v) => change('sheet', v as SheetId)}>
          <SelectTrigger aria-label="Sheet size" className="h-9 min-w-0 flex-1 rounded-md bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-md">
            {Object.entries(SHEETS).map(([id, s]) => (
              <SelectItem key={id} value={id} className="rounded-[4px]">
                {s.label}
                <span className="readout text-[11px] text-muted-foreground">
                  {s.size[0]} × {s.size[1]}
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
      <div className="mb-3">
        <div className="mb-1 text-[13px]">Several sheets</div>
        <Segmented
          aria-label="Several sheets"
          value={set.panelMode}
          onValueChange={(v) => change('panelMode', v)}
          className="h-8 w-full"
          items={[
            { value: 'tiles', label: 'Tiles', title: 'One drawing split over several sheets' },
            { value: 'views', label: 'Views', title: 'The board drawn on each sheet, each at its own place and zoom' },
          ]}
        />
      </div>
      {views ? <ViewSettings /> : (
        <div className="mb-3 grid grid-cols-2 gap-3">
          {(['panelCols', 'panelRows'] as const).map((key) => (
            <div key={key}>
              <div className="mb-1 text-[13px]">{key === 'panelCols' ? 'Sheets across' : 'Sheets down'}</div>
              <Segmented aria-label={key === 'panelCols' ? 'Sheets across' : 'Sheets down'} value={String(set[key])} onValueChange={(v) => change(key, Number(v))} className="h-8 w-full" items={PANEL_CHOICES} />
            </div>
          ))}
        </div>
      )}
      {several && <NumberSetting name="panelGap" label="Gap between sheets" min={0} max={PANEL_GAP_MAX} step={1} />}
      <Hint>
        {views
          ? 'Each sheet draws the same board, centred on its own point of the 1× drawing and as many times closer as its zoom: closer views show finer detail. The board is laid out once, so every view shows the same parts and traces. Masks, pins and the title are edited on the first sheet.'
          : several
            ? `The drawing is split over ${set.panelCols * set.panelRows} sheets, each printed and downloaded on its own. Hung with the gap between their edges, frames included, they make the whole again: what would fall in the margins and gaps is left out.`
            : 'Split the drawing over several sheets to print each on its own and hang them side by side.'}
      </Hint>
      <KeyGrid className="mb-3">
        <BoolSetting name="customBackground" label="Custom background" />
      </KeyGrid>
      {set.customBackground && (
        <label className="mb-3 flex items-center gap-3 text-[13px]">
          <input type="color" className="swatch" aria-label="Background colour" value={set.background} onChange={(e) => change('background', e.currentTarget.value)} />
          Background <span className="readout text-muted-foreground uppercase">{set.background}</span>
        </label>
      )}
      <Hint>Background colour is saved as SVG presentation, with no filled shape for the plotter. Off keeps the SVG transparent.</Hint>
      <NumberSetting name="margin" label="Margin" min={5} max={60} step={1} />
      <KeyGrid>
        <BoolSetting name="frame" label="Frame line" />
        <BoolSetting name="marginalia" label="Margin notes" />
      </KeyGrid>
      {set.marginalia && (
        <div className="mt-3 grid gap-2">
          <label className="grid gap-1 text-sm">
            Creator credit
            <input key={set.imageCreator} className="rounded-md border border-input bg-card px-2 py-1" maxLength={60}
              defaultValue={set.imageCreator} onBlur={(e) => change('imageCreator', e.currentTarget.value.trim())}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </label>
        </div>
      )}
      <Hint className="mt-2 mb-0">Margin notes letter the margin like an engineering drawing's title strip: the board's name (left out when the silkscreen already carries it), size and view, a scale bar and the imprint. The strip below the drawing is kept with them off, so the drawing never moves. A wider margin gives them more room.</Hint>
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
        <div className="mb-1 text-[13px]">Views</div>
        <Segmented aria-label="Views" value={String(set.views.length)} onValueChange={(v) => count(Number(v))} className="h-8 w-full" items={VIEW_CHOICES} />
      </div>
      {/* A view is its place in the row, so its number is its key. */}
      {VIEW_CHOICES.slice(0, set.views.length).map(({ value }, i) => {
        const v = set.views[i];
        return (
          <div key={value} className="mb-3">
            <Caption>View {value}</Caption>
            <SliderField label="Zoom" min={0} max={1000} step={1} value={viewDial(v.zoom)} display={`${num(v.zoom)}× · ${ratio(set.zoom * v.zoom)}`} onChange={(d) => edit(i, { zoom: fromViewDial(d) })} />
            <SliderField label="Across" min={0} max={1} step={0.01} value={v.x} display={FORMAT.titleX(v.x)} onChange={(x) => edit(i, { x })} />
            <SliderField label="Down" min={0} max={1} step={0.01} value={v.y} display={FORMAT.titleY(v.y)} onChange={(y) => edit(i, { y })} />
          </div>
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
      index={11}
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
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <Caption className="mb-0">Palette</Caption>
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
      <Caption className="mt-4">Pens</Caption>
      <div className={cn('mb-4 transition-opacity', set.mono && 'pointer-events-none opacity-45')}>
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
      </div>
      <Hint className="-mt-2 mb-4">Lock the pens you like; Harmonise matches the rest to them. A colour you pick yourself is locked for you.</Hint>
      <LayerPens />
      <NumberSetting name="penWidth" label="Pen width" min={0.1} max={1} step={0.05} hint="A broader pen spaces hatching wider and leaves out small detail sooner, so lines don't run together." />
      <NumberSetting name="speed" label="Plot speed" min={10} max={120} step={5} />
      <KeyGrid>
        <BoolSetting name="mono" label="One black pen" />
      </KeyGrid>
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

/** The seed field keeps its own draft so typing doesn't redraw until the edit is committed. */
type SeedProps = { onSeed: (seed: number) => void };

export function SeedSection(props: SeedProps) {
  const { set } = useSettings();
  return (
    <FoldingSection index={12} title="Seed" summary={String(set.seed)}>
      <SeedControls {...props} />
    </FoldingSection>
  );
}

function SeedControls({ onSeed }: SeedProps) {
  const { set } = useSettings();
  const [draft, setDraft] = useState(String(set.seed));

  function apply(seed: number): void {
    setDraft(String(seed));
    onSeed(seed);
  }

  const input = useNativeChange<HTMLInputElement>((el) => {
    const v = Math.round(Number(el.value));
    apply(Number.isFinite(v) && v > 0 ? v : 1);
  });

  return (
    <>
      <div className="flex h-10 items-stretch overflow-hidden rounded-md border border-input bg-card focus-within:border-foreground/40 focus-within:ring-3 focus-within:ring-ring/30">
        <span className="micro self-center pl-3">No.</span>
        <input
          ref={input}
          type="number"
          min={1}
          max={99999}
          step={1}
          aria-label="Seed"
          className="readout min-w-0 flex-1 bg-transparent px-2 text-[14px] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <button
          type="button"
          onClick={() => apply(1 + Math.floor(Math.random() * 99999))}
          className="m-1 flex items-center gap-1.5 rounded-[4px] border border-input bg-background px-3 text-[13px] font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 active:shadow-[inset_0_1px_2px_rgb(0_0_0/0.1)]"
        >
          <ShuffleIcon className="size-3.5" />
          Shuffle
        </button>
      </div>
      <Hint className="mt-2 mb-0">Picks which parts go where, which way blocks turn, the part numbers on the chips and the board's revision. The same seed and settings always give the same board.</Hint>
    </>
  );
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
          <span className="text-muted-foreground">Reset every setting? The image and board art stay.</span>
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
    <div className="mb-4">
      <KeyGrid>
        <BoolSetting name="customLayerPens" label="Custom layer pens" />
      </KeyGrid>
      {set.customLayerPens && (
        <>
          <Hint>Choose a pen for each feature, or keep its default mix. Assignments redraw the scene. One black pen overrides all assignments.</Hint>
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
