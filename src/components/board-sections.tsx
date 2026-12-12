import { useState } from 'react';
import { ShuffleIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { circuitPreview, FORMAT } from '../app/model';
import { useSettings } from '../app/settings-context';
import { useNativeChange } from '../app/use-native-change';
import { isExotic, type ComponentTypeId } from '../part-rules';
import { EXOTIC_TYPE_IDS, EXOTIC_TYPES, PART_TYPE_IDS, PART_TYPES, validExoticTypes, validPartTypes } from '../part-types';
import { EDGE_SIDES, MIX_KEYS, type EdgeSide, type MixKey, type Settings } from '../settings';
import { ZONE_INFO, ZONES } from '../board';
import { BOARD_TYPES, boardTypeOf, boardTypeValues, type BoardTypeValues } from '../board-types';
import { BoolSetting, FieldLock, NumberSetting } from './controls';
import { Caption, FieldGroup, FoldingSection, Hint, Key, KeyGrid } from './fields';
import { RulePanel } from './rule-panel';

/** The angle and scale of the board on paper, and the shape of its outline. */
export function BoardViewSection() {
  const { set } = useSettings();
  return (
    <FoldingSection index={3} title="Board view" summary={`${FORMAT.zoom(set.zoom)} · ${set.boardEdge ? 'whole board' : 'edge to edge'}`}>
      <NumberSetting name="zoom" label="Drawing scale" hint="At 1:1, a millimetre on the board takes a millimetre on paper. Lower scales fit a larger board with more parts." />
      <NumberSetting name="bearing" label="Rotation" hint="At 0° the long edge faces you square on." />
      <NumberSetting name="tilt" label="View angle" hint="Raise the angle for a view closer to overhead." />
      <Caption className="mt-4">Board outline</Caption>
      <KeyGrid className="mt-0 mb-2">
        <BoolSetting name="boardEdge" label="Whole board" />
        <BoolSetting name="mountingHoles" label="Mounting holes" />
      </KeyGrid>
      <Hint>{set.boardEdge ? 'The outline follows the image proportions. Turn Whole board off to extend the board beyond the sheet.' : 'The board extends beyond the sheet. Turn Whole board on to see its corners and mounting holes.'}</Hint>
      {set.boardEdge && <NumberSetting name="cornerRadius" label="Corner radius" />}
    </FoldingSection>
  );
}

/** The mix of parts the board receives and the layout variation used to place them. */
export function ComponentsSection({ onSeed, onBoardType, resets }: { onSeed: (seed: number) => void; onBoardType: (values: BoardTypeValues) => void; resets: number }) {
  const { set, change } = useSettings();
  const off = new Set(set.partsOff);
  const exotic = new Set(set.exotics);
  const standard = PART_TYPE_IDS.length - off.size;

  function idle(type: ComponentTypeId) {
    if (isExotic(type)) return exotic.has(type) ? undefined : 'Enable this type under Exotic components for automatic placement.';
    return off.has(type) ? 'Enable this type under Standard components for automatic placement.' : undefined;
  }

  return (
    <FoldingSection index={4} title="Components" summary={`${boardTypeOf(set)?.label ?? 'Custom'} · Seed ${set.seed}`}>
      <BoardTypeMenu onChoose={onBoardType} />
      <NumberSetting name="era" label="Component technology" hint="Move towards through-hole for older packages with legs that pass through the board." />
      <NumberSetting name="density" label="Part density" hint="Adjust how tightly parts are packed across the image." />
      <NumberSetting name="blockSize" label="Block size" hint="Smaller blocks follow finer image detail. Larger blocks group parts into broader areas." />
      <Caption className="mt-4">Layout variation</Caption>
      <SeedControls key={`${resets}-${set.seed}`} onSeed={onSeed} />
      <div className="mt-4">
        <FieldGroup title="Component sizes" summary={`${FORMAT.heightScale(set.heightScale)} height`}>
          <Hint>Adjust the relative chance of each footprint size. Zero excludes that size.</Hint>
          <NumberSetting name="smallParts" label="Small · under 4 mm" />
          <NumberSetting name="mediumParts" label="Medium · 4 to under 9 mm" />
          <NumberSetting name="largeParts" label="Large · 9 mm and over" />
          <NumberSetting name="sizeTone" label="Size follows tone" hint="Use larger, darker-topped packages where the image is dark and smaller ones where it is pale." />
          <NumberSetting name="heightScale" label="Part height" hint="1× draws each part at its usual height." />
        </FieldGroup>
        <BlockMix />
        <FieldGroup title="Layout style" summary={FORMAT.alignment(set.alignment)}>
          <NumberSetting name="alignment" label="Alignment" hint="Move left for one direction per block, then per board. Move right to turn rows along lines in the image." />
          <NumberSetting name="repetition" label="Repetition" hint="Raise the share of logic and passive blocks that repeat one part in a regular array, like memory banks." />
          <NumberSetting name="spacing" label="Spacing" hint="Below 1× packs rows as tightly as a phone board. Above 1× leaves room around every part." />
          <NumberSetting name="techGroups" label="Technology grouping" hint="Gather through-hole parts into whole sections instead of scattering them. Component technology sets how many there are." />
          <NumberSetting name="subCircuits" label="Sub-circuits" hint="Place op-amp channels, rows of LEDs with their resistors and protected input sockets as whole units, wired together. Needs Routing above 0." />
          <NumberSetting name="care" label="Placement care" hint="Weigh several free spots for each part and take the one that best matches the image's tone, lines up with its neighbours, stays close to the part it serves and hides least behind its body. At 0 each part takes the first spot that fits." />
        </FieldGroup>
        <Connectors />
        <FieldGroup title="Standard components" summary={`${standard} of ${PART_TYPE_IDS.length}`}>
          <Hint>Choose which types can appear automatically. Pinned parts keep their place.</Hint>
          <KeyGrid className="mt-0">
            {PART_TYPE_IDS.map((t) => (
              <Key key={t} label={PART_TYPES[t]} on={!off.has(t)} onChange={(on) => change('partsOff', validPartTypes(on ? set.partsOff.filter((x) => x !== t) : [...set.partsOff, t]))} />
            ))}
          </KeyGrid>
        </FieldGroup>
        <FieldGroup title="Exotic components" summary={`${exotic.size} of ${EXOTIC_TYPE_IDS.length}`}>
          <Hint>Enable a type to add it where the image has room. You can pin any of these parts individually.</Hint>
          <KeyGrid className="mt-0">
            {EXOTIC_TYPE_IDS.map((t) => (
              <Key key={t} label={EXOTIC_TYPES[t]} on={exotic.has(t)} onChange={(on) => change('exotics', validExoticTypes(on ? [...set.exotics, t] : set.exotics.filter((x) => x !== t)))} />
            ))}
          </KeyGrid>
        </FieldGroup>
        <FieldGroup title="Component rules" summary={`${set.partRules.length} ${set.partRules.length === 1 ? 'rule' : 'rules'}`}>
          <Hint>Set a type’s frequency, size and orientation. Pinned parts also follow size and orientation rules.</Hint>
          <RulePanel rules={set.partRules} onChange={(rules, fromSlider) => change('partRules', rules, fromSlider)} idle={idle} />
        </FieldGroup>
      </div>
    </FoldingSection>
  );
}

/** Presets for the kind of board: each sets the block mix, technology, Layout style, connectors and rules at once. */
function BoardTypeMenu({ onChoose }: { onChoose: (values: BoardTypeValues) => void }) {
  const { set } = useSettings();
  const type = boardTypeOf(set);
  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px]">
        <span>Board type</span>
        <Select value={type?.id ?? 'custom'} onValueChange={(id) => {
          const t = BOARD_TYPES.find((o) => o.id === id);
          if (t) onChoose(boardTypeValues(t));
        }}>
          <SelectTrigger aria-label="Board type" className="h-8 bg-card"><SelectValue /></SelectTrigger>
          <SelectContent>
            {!type && <SelectItem value="custom" disabled>Custom</SelectItem>}
            {BOARD_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Hint>{type ? `${type.note} Adjust any setting below to make it your own.` : 'Your own mix. Choose a board type to start again from a preset of the block mix, technology, layout style, connectors and component rules.'}</Hint>
    </>
  );
}

/** The labels of the drawing's edges, as seen on the sheet. */
const EDGE_LABELS: Record<EdgeSide, string> = { far: 'Far', right: 'Right', near: 'Near', left: 'Left' };

/** One dial per block, biasing how much of the board the plan gives it. */
function BlockMix() {
  const { set } = useSettings();
  const changed = MIX_KEYS.filter((k) => set[k] !== 0).length;
  return (
    <FieldGroup title="Block mix" summary={changed ? `${changed} changed` : 'From the image'}>
      <Hint>Give a block more or less of the board than the image asks for. At the far left the block is left out, unless a mask or pin asks for it.</Hint>
      {MIX_KEYS.map((k: MixKey, i) => <NumberSetting key={k} name={k} label={ZONE_INFO[ZONES[i]].name} min={-1} max={1} step={0.01} />)}
    </FieldGroup>
  );
}

/** How many connectors the board carries, and on which edges. */
function Connectors() {
  const { set, change } = useSettings();
  const on = new Set(set.connectorEdges);
  return (
    <FieldGroup title="Connectors" summary={FORMAT.connectors(set.connectors)}>
      <NumberSetting name="connectors" label="Connectors" hint="Set how many connectors the board carries. With Whole board off, they stand inside the board as sockets and headers." />
      <Caption>Edges with connectors</Caption>
      <KeyGrid className="mt-0 mb-2">
        {EDGE_SIDES.map((e) => (
          <Key key={e} label={EDGE_LABELS[e]} on={on.has(e)} onChange={(v) => change('connectorEdges', EDGE_SIDES.filter((x) => (x === e ? v : on.has(x))))} />
        ))}
      </KeyGrid>
      <Hint>Edges as they appear in the drawing. The far edge is at the top.</Hint>
    </FieldGroup>
  );
}

/** The board's copper connections and the ground planes around them. */
export function CopperSection() {
  const { set, change } = useSettings();
  return (
    <FoldingSection index={6} title="Traces & copper" summary={`${FORMAT.routing(set.routing)} routing`}>
      <NumberSetting name="routing" label="Routing amount" hint={circuitPreview() ? 'Above 400%, long pin-to-pin buses get space before local circuits are placed.' : 'Raise this to connect more pins. Above 400%, long connections get first choice of a route.'} />
      <FieldGroup title="Trace shape" summary={set.traceCorners === 'angled' ? 'Angled' : 'Curved'}>
        <div className="flex items-center justify-between"><Caption>Trace corners</Caption><FieldLock name="traceCorners" label="Trace corners" /></div>
        <Segmented aria-label="Trace corners" value={set.traceCorners} onValueChange={(v) => change('traceCorners', v)} className="mb-2 flex w-full"
          items={[{ value: 'angled', label: 'Angled' }, { value: 'curved', label: 'Curved' }]} />
        <NumberSetting name="traceWidth" label="Trace width" hint="1× gives 0.2 mm signal traces and 0.5 mm supply traces. Wider traces need more clearance." />
        <BoolSetting name="teardrops" label="Teardrop joins" />
        <Hint className="mt-2 mb-0">Widen traces where they meet a pad or via.</Hint>
      </FieldGroup>
      <FieldGroup title="Buses & parallel traces" summary={`Bundling ${FORMAT.bundling(set.bundling)}`}>
        <NumberSetting name="contours" label="Follow image lines" hint="Steer buses and long traces along lines in the picture." />
        <NumberSetting name="buses" label="Bus fan-out" hint="Raise the share of chips and connectors whose traces leave side by side before spreading out." />
        <NumberSetting name="bundling" label="Trace bundling" hint="Encourage traces to share a channel and run side by side." />
        <NumberSetting name="meanders" label="Length tuning" hint="Add bends to shorter traces in a chip-to-chip bus to match the longest one." />
      </FieldGroup>
      <div className="mt-4">
        <BoolSetting name="pour" label="Ground pour" />
        <Hint className="mt-2">Fill open areas with hatched copper, leaving clearance around parts and traces.</Hint>
        {set.pour && <FieldGroup title="Pour shape & size" summary={FORMAT.pourForm(set.pourForm)}>
          <NumberSetting name="pourForm" label="Plane shape" hint="Move from the image’s curves to straight 45° and 90° edges." />
          <NumberSetting name="pourRound" label="Corner radius on paper" />
          <NumberSetting name="pourLeast" label="Smallest plane" hint="Omit copper areas smaller than this on the sheet." />
          <NumberSetting name="pourMost" label="Largest plane" hint="Split larger areas into separate planes. The effective limit is at least twice the smallest plane." />
        </FieldGroup>}
      </div>
    </FoldingSection>
  );
}

type TitleProps = {
  onTitleMode: (mode: Settings['titleMode']) => void;
  movingTitle: boolean;
  onEditTitle: (active: boolean) => void;
  titleUnavailable: boolean;
};

/** Printed markings, line quality and the light falling on the board. */
export function LineworkSection(props: TitleProps) {
  const { set } = useSettings();
  return (
    <FoldingSection index={10} title="Linework & light" summary={`${FORMAT.detail(set.detail)} detail`}>
      <NumberSetting name="detail" label="Drawing detail" hint="Higher detail draws finer textures, closer hatching and smaller features." />
      <NumberSetting name="humanize" label="Hand-drawn lines" hint="Increase the wobble in strokes and vary where the pen starts and stops." />
      <Caption className="mt-4">Package details</Caption>
      <KeyGrid className="mt-0 mb-3">
        <BoolSetting name="leads" label="Leads and pins" />
        <BoolSetting name="heatsinks" label="Heat sinks" />
        <BoolSetting name="topHatch" label="Hatch package tops" />
      </KeyGrid>
      <Caption className="mt-4">Board markings</Caption>
      <KeyGrid className="mt-0 mb-2">
        <BoolSetting name="silkscreen" label="Silkscreen" />
        <BoolSetting name="designators" label="Component labels" />
      </KeyGrid>
      <Hint>Silkscreen draws outlines and lettering. Component labels identify parts with references such as R12 and C3.</Hint>
      <FieldGroup title="Title and revision" summary={{ auto: 'Auto', manual: 'Manual', hidden: 'Hidden' }[set.titleMode]}>
        <TitleSettings {...props} />
      </FieldGroup>
      <Caption className="mt-4">Lighting</Caption>
      <KeyGrid className="mt-0 mb-3">
        <BoolSetting name="shadows" label="Cast shadows" />
        <BoolSetting name="shadeWalls" label="Shade sides" />
      </KeyGrid>
      <NumberSetting name="sunAngle" label="Sun direction" hint="Clockwise from the top of the view." />
      <NumberSetting name="sunHeight" label="Sun height" hint="A lower sun casts longer shadows." />
    </FoldingSection>
  );
}

function TitleSettings({ onTitleMode, movingTitle, onEditTitle, titleUnavailable }: TitleProps) {
  const { set } = useSettings();
  return (
    <>
      <Hint>Rename the board at the top of the sidebar. Hidden also removes its name from the margin notes.</Hint>
      <Segmented aria-label="Title placement" value={set.titleMode} onValueChange={onTitleMode} className="mb-2 flex w-full"
        items={[{ value: 'auto', label: 'Auto' }, { value: 'manual', label: 'Manual' }, { value: 'hidden', label: 'Hidden' }]} />
      {set.titleMode === 'manual' && <>
        <Button type="button" variant="outline" size="sm" className="mb-2" onClick={() => onEditTitle(!movingTitle)}>
          {movingTitle ? 'Done' : 'Move on preview'}
        </Button>
        {movingTitle && <Hint>Drag the title or click a clear spot in the preview to place it.</Hint>}
        <NumberSetting name="titleX" label="Centre from left edge" min={0} max={1} step={0.001} />
        <NumberSetting name="titleY" label="Centre from far edge" min={0} max={1} step={0.001} />
        <NumberSetting name="titleHeight" label="Letter height" min={1.6} max={6} step={0.1} />
        {titleUnavailable && <Hint role="status">The title cannot be drawn here. Choose clear, visible silkscreen or adjust the letter height.</Hint>}
      </>}
    </>
  );
}

/** Typing a seed redraws only when the edit is committed. */
function SeedControls({ onSeed }: { onSeed: (seed: number) => void }) {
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
        <span className="micro self-center pl-3">Seed</span>
        <span className="self-center"><FieldLock name="seed" label="Seed" /></span>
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
      <Hint className="mt-2 mb-0">Shuffle to try another layout. The same image, settings and seed reproduce the same board, down to its revision and chip markings.</Hint>
    </>
  );
}
