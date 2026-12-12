import { useId } from 'react';
import { ArrowDownIcon, ArrowUpIcon, CircleIcon, CopyIcon, FlipHorizontal2Icon, FlipVertical2Icon, EyeIcon, EyeOffIcon, PentagonIcon, RectangleHorizontalIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { Slider } from '@/components/ui/slider';
import { ToggleKey } from '@/components/ui/toggle-key';
import { cn } from '@/lib/utils';
import { FORMAT } from '../app/model';
import { useSettings } from '../app/settings-context';
import { ZONE_INFO, ZONES, type Zone } from '../board';
import type { PictureMap } from '../image-map';
import { duplicateMask, FEATHER_MAX, isSwitch, mainValue, mirrorMask, MASKS_MAX, newMask, NO_SPACE, TINT_MODES, type ImageMask, type MaskKey, type MaskShape, type MaskSwitch, type SourceTint } from '../image-masks';
import { Caption, FieldGroup, Hint, KeyGrid } from './fields';
import { ZONE_COLOURS } from './zone-colours';
import { RulePanel } from './rule-panel';
import { neutralRule, type PartRule } from '../part-rules';
import { SeedField } from './seed-field';
import { SEED_MAX } from '../image-pins';

const SHAPES: { shape: MaskShape; label: string; Icon: typeof CircleIcon }[] = [
  { shape: 'ellipse', label: 'Ellipse', Icon: CircleIcon },
  { shape: 'rect', label: 'Rectangle', Icon: RectangleHorizontalIcon },
  { shape: 'polygon', label: 'Polygon', Icon: PentagonIcon },
];
const SHAPE_NAME: Record<MaskShape, string> = { ellipse: 'Ellipse', rect: 'Rectangle', polygon: 'Polygon' };

type DialKey = Exclude<MaskKey, MaskSwitch>;

/** How each setting a mask can change shows in the panel, in the words of its own control. */
const FIELDS: Record<DialKey, { label: string; min: number; max: number; step: number }> = {
  imageLight: { label: 'Brightness', min: -1, max: 1, step: 0.05 },
  imageContrast: { label: 'Contrast', min: 0.5, max: 2, step: 0.05 },
  likeness: { label: 'Image likeness', min: 0, max: 1, step: 0.01 },
  imageHatching: { label: 'Image-driven hatching', min: 0, max: 1, step: 0.01 },
  // Beyond 100% on this dial is off: nothing is kept blank.
  imageHighlight: { label: 'Preserve empty space', min: 0, max: 1.05, step: 0.01 },
  mixBare: { label: 'Bare board', min: -1, max: 1, step: 0.01 },
  mixPour: { label: 'Ground pour', min: -1, max: 1, step: 0.01 },
  mixTraces: { label: 'Routing', min: -1, max: 1, step: 0.01 },
  mixPassives: { label: 'Passives', min: -1, max: 1, step: 0.01 },
  mixLogic: { label: 'Logic', min: -1, max: 1, step: 0.01 },
  mixCore: { label: 'Processor', min: -1, max: 1, step: 0.01 },
  mixPower: { label: 'Power', min: -1, max: 1, step: 0.01 },
  era: { label: 'Component technology', min: 0, max: 1, step: 0.01 },
  density: { label: 'Part density', min: -1, max: 1, step: 0.01 },
  smallParts: { label: 'Small · under 4 mm', min: 0, max: 2, step: 0.05 },
  mediumParts: { label: 'Medium · 4 to under 9 mm', min: 0, max: 2, step: 0.05 },
  largeParts: { label: 'Large · 9 mm and over', min: 0, max: 2, step: 0.05 },
  routing: { label: 'Routing amount', min: 0, max: 12, step: 0.05 },
  contours: { label: 'Follow image lines', min: 0, max: 1, step: 0.01 },
  buses: { label: 'Bus fan-out', min: 0, max: 1, step: 0.01 },
  heightScale: { label: 'Part height', min: 0.25, max: 3, step: 0.05 },
  humanize: { label: 'Hand-drawn lines', min: 0, max: 1, step: 0.01 },
};

/** The on/off settings a mask can set, in the words of their keys. */
const SWITCHES: Record<MaskSwitch, string> = { pour: 'Ground pour', silkscreen: 'Silkscreen', designators: 'Component labels', heatsinks: 'Heat sinks', leads: 'Leads and pins', topHatch: 'Hatch package tops', shadeWalls: 'Shade sides' };

/** The groups the mask's settings are listed in, as the panel's own sections group them. */
const GROUPS: { caption: string; keys: MaskKey[] }[] = [
  { caption: 'Image adjustments', keys: ['imageLight', 'imageContrast', 'likeness', 'imageHatching', 'imageHighlight'] },
  { caption: 'Block mix', keys: ['mixBare', 'mixPour', 'mixTraces', 'mixPassives', 'mixLogic', 'mixCore', 'mixPower'] },
  { caption: 'Components', keys: ['era', 'density', 'smallParts', 'mediumParts', 'largeParts', 'heightScale'] },
  { caption: 'Traces & copper', keys: ['routing', 'contours', 'buses', 'pour'] },
  { caption: 'Linework & light', keys: ['humanize', 'leads', 'topHatch', 'heatsinks', 'silkscreen', 'designators', 'shadeWalls'] },
];

const showValue = (key: DialKey, v: number) => (key === 'imageHighlight' ? (v > 1 ? 'Off' : FORMAT.imageHighlight(v)) : FORMAT[key](v));

const TEXT_BUTTON = 'rounded-sm text-[12px] underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40';
const ICON_BUTTON = 'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';

type Props = {
  /** Where the picture lies, so a new mask starts on the part that shows; null while there is no picture. */
  map: PictureMap | null;
  /** The mask being edited, if any. */
  selected: string | null;
  onSelect: (id: string | null) => void;
};

/**
 * Masks over parts of the picture, each asking for a block or with its own values for some of
 * the settings: a list to pick, hide and remove them, keys to add one of each shape, and the
 * settings of the mask being edited. Its shape is edited over the preview.
 */
export function MaskPanel({ map, selected, onSelect }: Props) {
  const { set, change } = useSettings();
  const masks = set.imageMasks;
  const mask = masks.find((m) => m.id === selected);
  const update = (m: ImageMask, fromSlider = false) => change('imageMasks', masks.map((o) => (o.id === m.id ? m : o)), fromSlider);

  function add(shape: MaskShape): void {
    if (!map) return;
    const [x0, y0, x1, y1] = map.visible;
    const m = newMask(shape, masks, map.w, map.h, x1 > x0 && y1 > y0 ? map.visible : undefined);
    change('imageMasks', [...masks, m]);
    onSelect(m.id);
  }

  function remove(id: string): void {
    change('imageMasks', masks.filter((m) => m.id !== id));
    if (id === selected) onSelect(null);
  }

  /** A copy just after the original, selected. */
  function duplicate(m: ImageMask): void {
    if (!map || masks.length >= MASKS_MAX) return;
    const copy = duplicateMask(m, masks, map.w, map.h);
    const i = masks.indexOf(m);
    change('imageMasks', [...masks.slice(0, i + 1), copy, ...masks.slice(i + 1)]);
    onSelect(copy.id);
  }

  function shift(id: string, by: number): void {
    const i = masks.findIndex((m) => m.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= masks.length) return;
    const next = masks.slice();
    [next[i], next[j]] = [next[j], next[i]];
    change('imageMasks', next);
  }

  return (
    <div>
      <Hint className="mt-0">Use a shape to change one area of the image. Each mask can choose a block, tint the source or override drawing settings.</Hint>
      {masks.length > 0 && (
        <ul className="m-0 mb-2 list-none border-t p-0">
          {masks.map((m, i) => {
            const changed = Object.keys(m.values).length + Number(!!m.tint) + (m.rules?.length ?? 0) + Number(!!m.seed);
            const summary = [m.zone && ZONE_INFO[m.zone].name, changed > 0 && `${changed} ${changed === 1 ? 'edit' : 'edits'}`].filter(Boolean).join(' · ');
            const on = m.id === selected;
            const name = `${SHAPE_NAME[m.shape]} ${i + 1}`;
            return (
              <li key={m.id} className={cn('flex items-center gap-1 border-b py-1', on && 'bg-muted/60')}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelect(on ? null : m.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm px-1.5 py-1 text-left text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full ring-1', on ? 'bg-signal ring-signal' : 'ring-input')} />
                  <span className={cn('truncate', m.off && 'text-muted-foreground line-through')}>{name}</span>
                  <span className="readout ml-auto shrink-0 text-[11px] text-muted-foreground">{summary || 'No edits'}</span>
                </button>
                <button type="button" className={ICON_BUTTON} aria-label={m.off ? `Show ${name.toLowerCase()}` : `Hide ${name.toLowerCase()}`} title={m.off ? 'Put back in the drawing' : 'Leave out of the drawing'} onClick={() => update({ ...m, off: !m.off })}>
                  {m.off ? <EyeOffIcon /> : <EyeIcon />}
                </button>
                <button type="button" className={ICON_BUTTON} aria-label={`Remove ${name.toLowerCase()}`} title="Remove" onClick={() => remove(m.id)}>
                  <Trash2Icon />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Caption>Add a mask</Caption>
      <div className="grid grid-cols-3 gap-1.5">
        {SHAPES.map(({ shape, label, Icon }) => (
          <button
            key={shape}
            type="button"
            disabled={!map || masks.length >= MASKS_MAX}
            onClick={() => add(shape)}
            className="flex min-h-8 items-center justify-center gap-1 rounded-md border border-input bg-card px-1.5 text-[13px] outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
          >
            <Icon aria-hidden />
            {label}
          </button>
        ))}
      </div>
      {!map && <Hint className="mt-2">Choose a source image to add a mask.</Hint>}
      {map && masks.length >= MASKS_MAX && <Hint className="mt-2">All {MASKS_MAX} masks are in use. Remove one to add another.</Hint>}
      {!mask && masks.length > 0 && <Hint className="mt-2">Select a mask to edit it. Where masks overlap, the ones lower in the list are applied last.</Hint>}
      {mask && <MaskSettings key={mask.id} mask={mask} index={masks.indexOf(mask)} count={masks.length} update={update} shift={(by) => shift(mask.id, by)} onDuplicate={map && masks.length < MASKS_MAX ? () => duplicate(mask) : undefined} onDone={() => onSelect(null)} />}
    </div>
  );
}

type MaskSettingsProps = {
  mask: ImageMask;
  index: number;
  count: number;
  update: (m: ImageMask, fromSlider?: boolean) => void;
  shift: (by: number) => void;
  /** Copies the mask; missing when no more masks fit. */
  onDuplicate?: () => void;
  onDone: () => void;
};

/** The edge, strength, block and settings of the mask being edited. */
function MaskSettings({ mask, index, count, update, shift, onDuplicate, onDone }: MaskSettingsProps) {
  const short = 'min-w-0 flex-1';
  return (
    <div className="mt-3 rounded-md border bg-card/60 px-3 pt-2.5 pb-1">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <span className="text-[13px] font-semibold">
          {SHAPE_NAME[mask.shape]} {index + 1}
        </span>
        <span className="ml-auto flex items-center gap-0.5 text-muted-foreground">
          <button type="button" className={ICON_BUTTON} disabled={index === 0} onClick={() => shift(-1)} aria-label="Move mask up" title="Move up to apply this mask earlier">
            <ArrowUpIcon aria-hidden className="inline size-3.5" />
          </button>
          <button type="button" className={ICON_BUTTON} disabled={index === count - 1} onClick={() => shift(1)} aria-label="Move mask down" title="Move down to apply this mask later">
            <ArrowDownIcon aria-hidden className="inline size-3.5" />
          </button>
          <button type="button" className={ICON_BUTTON} disabled={!onDuplicate} onClick={onDuplicate} aria-label="Duplicate mask" title="Duplicate this mask">
            <CopyIcon aria-hidden className="inline size-3.5" />
          </button>
          <button type="button" className={ICON_BUTTON} onClick={() => update(mirrorMask(mask, 'x'))} aria-label="Mirror left to right" title="Mirror left to right across the picture">
            <FlipHorizontal2Icon aria-hidden className="inline size-3.5" />
          </button>
          <button type="button" className={ICON_BUTTON} onClick={() => update(mirrorMask(mask, 'y'))} aria-label="Mirror top to bottom" title="Mirror top to bottom across the picture">
            <FlipVertical2Icon aria-hidden className="inline size-3.5" />
          </button>
          <button type="button" className={cn(TEXT_BUTTON, 'min-h-7 px-1 text-foreground')} onClick={onDone}>
            Done
          </button>
        </span>
      </div>
      <Hint className="mt-0">
        {mask.shape === 'polygon'
          ? 'Drag the shape on the preview to move it. Drag a corner to reshape it or a midpoint to add a corner. Double-click a corner to remove it.'
          : 'Drag the shape on the preview to move it. Drag a handle to resize it or the stem to rotate it. Hold Shift for 15° steps.'}
      </Hint>
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px]">
        <span>Preferred block</span>
        <Select value={mask.zone ?? 'auto'} onValueChange={(v) => update({ ...mask, zone: v === 'auto' ? undefined : (v as Zone) })}>
          <SelectTrigger aria-label="Preferred block" className="bg-card"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">No preference</SelectItem>
            {ZONES.map((z, i) => (
              <SelectItem key={z} value={z}>
                <span aria-hidden className="size-2.5 rounded-[2px] ring-1 ring-foreground/20" style={{ backgroundColor: ZONE_COLOURS[i] }} />
                {ZONE_INFO[z].name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {mask.zone && <Hint>Turn on Plan in the preview to see where this block fits.</Hint>}
      <Dial label="Edge softness" value={mask.feather} min={0} max={FEATHER_MAX} step={0.005} display={`${Math.round((mask.feather / FEATHER_MAX) * 100)}%`} onChange={(feather) => update({ ...mask, feather }, true)} />
      {mask.shape !== 'polygon' && <Dial label="Rotation" value={mask.angle} min={-180} max={180} step={1} display={`${Math.round(mask.angle)}°`} onChange={(angle) => update({ ...mask, angle }, true)} />}
      {mask.shape !== 'ellipse' && <Dial label="Round corners" value={mask.round} min={0} max={1} step={0.01} display={`${Math.round(mask.round * 100)}%`} onChange={(round) => update({ ...mask, round }, true)} />}
      <Dial label="Mask strength" value={mask.amount} min={0} max={1} step={0.01} display={`${Math.round(mask.amount * 100)}%`} onChange={(amount) => update({ ...mask, amount }, true)} />
      <KeyGrid className="mt-1 mb-3">
        <ToggleKey pressed={mask.invert} onPressedChange={(invert) => update({ ...mask, invert })} className={short}>
          Apply outside
        </ToggleKey>
        <ToggleKey pressed={!mask.off} onPressedChange={(on) => update({ ...mask, off: !on })} className={short}>
          Enable mask
        </ToggleKey>
      </KeyGrid>
      <TintSettings tint={mask.tint} onChange={(tint, sliding) => update({ ...mask, tint }, sliding)} />
      <AreaSeed
        seed={mask.seed}
        onChange={(seed) => {
          const { seed: _old, ...rest } = mask;
          update(seed ? { ...rest, seed } : rest);
        }}
      />
      <Caption className="mt-4">Local settings</Caption>
      <Hint>Each setting follows the drawing until you change it here. Reset a setting to follow the drawing again.</Hint>
      <LocalSettings
        values={mask.values}
        rules={mask.rules ?? []}
        onValues={(values, sliding) => update({ ...mask, values }, sliding)}
        onRules={(rules, fromSlider) => {
          const { rules: _old, ...rest } = mask;
          update(rules.length ? { ...rest, rules } : rest, fromSlider);
        }}
        rulesHint="Choose a component type to set its frequency, size or orientation within the mask. New rules start with the drawing’s values."
      />
    </div>
  );
}

type LocalSettingsProps = {
  values: Partial<Record<MaskKey, number>>;
  rules: PartRule[];
  onValues: (values: Partial<Record<MaskKey, number>>, sliding?: boolean) => void;
  onRules: (rules: PartRule[], fromSlider?: boolean) => void;
  rulesHint: string;
};

/**
 * Settings over the drawing's for one part of it, a mask's or a deck's: each follows the
 * drawing's until set here, grouped as the panel's own sections, then component rules.
 */
export function LocalSettings({ values, rules, onValues, onRules, rulesHint }: LocalSettingsProps) {
  const { set } = useSettings();
  return (
    <>
      {GROUPS.map(({ caption, keys }) => {
        const overrides = keys.filter((key) => values[key] !== undefined).length;
        return (
          <FieldGroup key={caption} title={caption} summary={overrides ? `${overrides} set` : undefined} defaultOpen={overrides > 0}>
            {keys.map((key) => {
              const own = values[key];
              const main = mainValue(set, key);
              const reset = () => {
                const next = { ...values };
                delete next[key];
                onValues(next);
              };
              if (isSwitch(key)) {
                return <Switch key={key} label={SWITCHES[key]} own={own} main={main >= 0.5} onReset={reset} onChange={(on) => onValues({ ...values, [key]: Number(on) })} />;
              }
              const f = FIELDS[key];
              const value = own ?? main;
              return (
                <Dial
                  key={key}
                  label={f.label}
                  value={Math.min(f.max, value)}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  display={showValue(key, value)}
                  inherited={own === undefined}
                  onReset={own === undefined ? undefined : reset}
                  onChange={(v) => onValues({ ...values, [key]: key === 'imageHighlight' && v > 1 ? NO_SPACE : v }, true)}
                />
              );
            })}
          </FieldGroup>
        );
      })}
      <FieldGroup title="Component rules" summary={rules.length ? `${rules.length} set` : undefined} defaultOpen={rules.length > 0}>
        <Hint>{rulesHint}</Hint>
        <RulePanel rules={rules} onChange={onRules} start={(t) => ({ ...(set.partRules.find((r) => r.type === t) ?? neutralRule(t)) })} />
      </FieldGroup>
    </>
  );
}

type SwitchProps = { label: string; own: number | undefined; main: boolean; onReset: () => void; onChange: (on: boolean) => void };

/** An on/off setting inside a mask: following the drawing's, or on or off whatever the drawing has. */
function Switch({ label, own, main, onReset, onChange }: SwitchProps) {
  const value = own === undefined ? 'follow' : own >= 0.5 ? 'on' : 'off';
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <span className={cn('min-w-0 text-[13px]', own === undefined && 'text-muted-foreground')}>{label}</span>
      <Segmented
        aria-label={label}
        value={value}
        onValueChange={(v) => (v === 'follow' ? onReset() : onChange(v === 'on'))}
        className="h-7 shrink-0"
        items={[
          { value: 'follow', label: main ? 'Inherit on' : 'Inherit off' },
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
      />
    </div>
  );
}

/** A solid colour blended into the source picture under this mask. */
function TintSettings({ tint, onChange }: { tint?: SourceTint; onChange: (tint?: SourceTint, sliding?: boolean) => void }) {
  if (!tint) return (
    <button type="button" className={TEXT_BUTTON} onClick={() => onChange({ colour: '#4794c4', mode: 'Colour', amount: 0.5 })}>
      Add source tint
    </button>
  );
  return (
    <div className="mb-3 border-y py-2">
      <div className="mb-2 flex items-center justify-between gap-2">
        <Caption>Source tint</Caption>
        <button type="button" className={TEXT_BUTTON} onClick={() => onChange()}>Remove tint</button>
      </div>
      <label className="mb-2 flex items-center justify-between gap-2 text-[13px]">
        Tint colour
        <input type="color" className="swatch" value={tint.colour} onChange={(e) => onChange({ ...tint, colour: e.currentTarget.value }, true)} />
      </label>
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px]">
        <span>Blend mode</span>
        <Select value={tint.mode} onValueChange={(v) => onChange({ ...tint, mode: v as SourceTint['mode'] })}>
          <SelectTrigger aria-label="Blend mode" className="h-8 bg-card"><SelectValue /></SelectTrigger>
          <SelectContent>{TINT_MODES.map((mode) => <SelectItem key={mode} value={mode}>{mode}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <Dial label="Tint amount" value={tint.amount} min={0} max={1} step={0.01} display={FORMAT.imageColour(tint.amount)} onChange={(amount) => onChange({ ...tint, amount }, true)} />
      <Hint>The tint colours the source before the board is laid out. See it in the image well or with Image on in the preview.</Hint>
    </div>
  );
}

/** A seed of the mask's own, which chooses the parts inside it again while the rest of the board keeps its own. */
function AreaSeed({ seed, onChange }: { seed?: number; onChange: (seed?: number) => void }) {
  if (!seed) return (
    <div className="mt-1">
      <button type="button" className={TEXT_BUTTON} onClick={() => onChange(1 + Math.floor(Math.random() * SEED_MAX))}>
        Re-roll parts here
      </button>
    </div>
  );
  return (
    <div className="mt-3 mb-3 border-y py-2">
      <div className="mb-2 flex items-center justify-between gap-2">
        <Caption>Own seed</Caption>
        <button type="button" className={TEXT_BUTTON} onClick={() => onChange()}>Use the drawing’s seed</button>
      </div>
      <SeedField seed={seed} label="Mask seed" onChange={onChange} />
      <Hint>Parts where the mask applies at least half are chosen again from this seed. The rest of the board keeps its layout.</Hint>
    </div>
  );
}

type DialProps = { label: string; value: number; min: number; max: number; step: number; display: string; inherited?: boolean; onReset?: () => void; onChange: (v: number) => void };

/** A slider as the panel's own, with its readout in grey while it follows the drawing and a key to go back to it. */
export function Dial({ label, value, min, max, step, display, inherited = false, onReset, onChange }: DialProps) {
  const id = useId();
  return (
    <div className="mb-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span id={id} className={cn('min-w-0 text-[13px]', inherited && 'text-muted-foreground')}>
          {label}
        </span>
        <span className="flex shrink-0 items-baseline gap-1.5">
          {onReset && (
            <button type="button" onClick={onReset} className="self-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={`${label}: follow the drawing`} title="Follow the drawing’s own setting">
              <RotateCcwIcon aria-hidden className="size-3" />
            </button>
          )}
          <output className={cn('readout', inherited ? 'text-muted-foreground' : 'text-foreground')}>{display}</output>
        </span>
      </div>
      <Slider className={cn('mt-0.5', inherited && 'opacity-60')} aria-labelledby={id} aria-valuetext={inherited ? `${display}, follows drawing` : display} value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}
