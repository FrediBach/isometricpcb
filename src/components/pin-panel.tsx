import { EyeIcon, EyeOffIcon, Trash2Icon } from 'lucide-react';
import { Segmented } from '@/components/ui/segmented';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useSettings } from '../app/settings-context';
import { isBlock, isEdge, pinName, PIN_GROUPS, PIN_KINDS, PIN_FEATHER_MAX, PIN_RADIUS, PINS_MAX, SWAP_KINDS, type ImagePin, type PinKindId, type PinOutcomes } from '../image-pins';
import { Hint, SliderField } from './fields';
import { PIN_ICONS } from './pin-icons';
import { SeedField } from './seed-field';

const TEXT_BUTTON = 'rounded-sm text-[12px] underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40';
const ICON_BUTTON = 'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';

/** What became of a pin in the drawing on show, in a word. */
function outcome(pin: ImagePin, outcomes: PinOutcomes | undefined): { text: string; missed: boolean } {
  if (pin.off) return { text: 'Hidden', missed: false };
  const made = outcomes?.[pin.id];
  if (made === undefined) return { text: 'Pending', missed: false };
  return made ? { text: 'Placed', missed: false } : { text: 'No room', missed: true };
}

type Props = {
  /** Adds a pin of a kind and selects it; missing while there is no picture or no room for more pins. */
  onAdd?: (kind: PinKindId) => void;
  /** The pin being edited, if any. */
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** What became of each pin in the drawing on show. */
  outcomes?: PinOutcomes;
  /** Whether the board's edge is in view, which edge connectors and mounting holes need. */
  edge: boolean;
};

/**
 * Things pinned to the picture, which the board is laid out round: a list to pick, hide and
 * remove them, a menu to add one of each kind, and the settings of the pin being edited. Pins are
 * dragged over the preview.
 */
export function PinPanel({ selected, onSelect, onAdd, outcomes, edge }: Props) {
  const { set, change } = useSettings();
  const pins = set.imagePins;
  const pin = pins.find((p) => p.id === selected);
  const update = (p: ImagePin, fromSlider = false) => change('imagePins', pins.map((o) => (o.id === p.id ? p : o)), fromSlider);

  function remove(id: string): void {
    change('imagePins', pins.filter((p) => p.id !== id));
    if (id === selected) onSelect(null);
  }

  return (
    <div>
      <Hint className="mt-0">Pin a part or block to a spot on the image. You can also pin a mounting hole, or remove, turn, swap or reseed the part under a pin.</Hint>
      {pins.length > 0 && (
        <ul className="m-0 mb-2 list-none border-t p-0">
          {pins.map((p) => {
            const on = p.id === selected;
            const Icon = PIN_ICONS[p.kind];
            const name = pinName(p, pins);
            const o = outcome(p, outcomes);
            return (
              <li key={p.id} className={cn('flex items-center gap-1 border-b py-1', on && 'bg-muted/60')}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelect(on ? null : p.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm px-1.5 py-1 text-left text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Icon aria-hidden className={cn('size-3.5 shrink-0', on ? 'text-signal' : 'text-muted-foreground')} />
                  <span className={cn('min-w-0', p.off && 'text-muted-foreground line-through')}>{name}</span>
                  <span className={cn('readout ml-auto shrink-0 text-[11px]', o.missed ? 'text-destructive' : 'text-muted-foreground')}>{o.text}</span>
                </button>
                <button type="button" className={ICON_BUTTON} aria-label={p.off ? `Show ${name}` : `Hide ${name}`} title={p.off ? 'Put back in the drawing' : 'Leave out of the drawing'} onClick={() => update({ ...p, off: !p.off })}>
                  {p.off ? <EyeOffIcon /> : <EyeIcon />}
                </button>
                <button type="button" className={ICON_BUTTON} aria-label={`Remove ${name}`} title="Remove" onClick={() => remove(p.id)}>
                  <Trash2Icon />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Select value="" onValueChange={(v) => onAdd?.(v as PinKindId)} disabled={!onAdd}>
        <SelectTrigger aria-label="Add a pin" className="h-8 w-full bg-card">
          <SelectValue placeholder="Add a pin…" />
        </SelectTrigger>
        <SelectContent>
          {PIN_GROUPS.map((g) => (
            <SelectGroup key={g.caption}>
              <SelectLabel>{g.caption}</SelectLabel>
              {g.kinds.map((k) => {
                const Icon = PIN_ICONS[k];
                return (
                  <SelectItem key={k} value={k}>
                    <Icon aria-hidden />
                    {PIN_KINDS[k].label}
                  </SelectItem>
                );
              })}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {!onAdd && <Hint className="mt-2">{pins.length >= PINS_MAX ? `All ${PINS_MAX} pins are in use. Remove one to add another.` : 'Choose a source image to add a pin.'}</Hint>}
      {!pin && onAdd && pins.length > 0 && <Hint className="mt-2">Select a pin to move it on the preview or edit its settings.</Hint>}
      {pin && <PinSettings key={pin.id} pin={pin} name={pinName(pin, pins)} made={pin.off ? undefined : outcomes?.[pin.id]} edge={edge} update={update} onDone={() => onSelect(null)} />}
    </div>
  );
}

type PinSettingsProps = { pin: ImagePin; name: string; made: boolean | undefined; edge: boolean; update: (p: ImagePin, fromSlider?: boolean) => void; onDone: () => void };

/** What the pin being edited makes, whether the board could make it, and the size of a block pin's circle. */
function PinSettings({ pin, name, made, edge, update, onDone }: PinSettingsProps) {
  const kind = PIN_KINDS[pin.kind];
  const needsEdge = isEdge(pin.kind) || kind.stage === 'hole';
  return (
    <div className="mt-3 rounded-md border bg-card/60 px-3 pt-2.5 pb-1">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold">{name}</span>
        <button type="button" className={cn(TEXT_BUTTON, 'text-foreground')} onClick={onDone}>
          Done
        </button>
      </div>
      <Hint className="mt-0">{kind.note}</Hint>
      {made === false && (
        <Hint className="text-destructive" role="status">
          {needsEdge && !edge ? 'Turn on Whole board in Board view to give this pin a board edge.' : kind.hint}
        </Hint>
      )}
      {isBlock(pin.kind) && (
        <>
          <SliderField label="Block radius" value={pin.r} min={PIN_RADIUS[0]} max={PIN_RADIUS[1]} step={0.005} display={`${Math.round(pin.r * 100)}%`} hint="Measured as a share of the image’s shorter side." onChange={(r) => update({ ...pin, r }, true)} />
          <SliderField label="Edge softness" value={pin.feather} min={0} max={PIN_FEATHER_MAX} step={0.005} display={`${Math.round((pin.feather / PIN_FEATHER_MAX) * 100)}%`} hint="Increase to blend the block into its surroundings." onChange={(feather) => update({ ...pin, feather }, true)} />
        </>
      )}
      {pin.kind === 'seed' && <SeedField seed={pin.seed ?? 1} label="Pin seed" onChange={(seed) => update({ ...pin, seed })} />}
      {pin.kind === 'turnPart' && (
        <Segmented aria-label="Turn by" value={String(pin.turn ?? 1)} onValueChange={(v) => update({ ...pin, turn: Number(v) })} className="mb-2.5 flex w-full"
          items={[{ value: '1', label: '90°' }, { value: '2', label: '180°' }, { value: '3', label: '270°' }]} />
      )}
      {pin.kind === 'swapPart' && <SwapField kind={pin.swap ?? 'logicChip'} onChange={(swap) => update({ ...pin, swap })} />}
      <Hint className="mt-0">Click the drawing or drag the symbol to move the pin. The arrow keys nudge it. Press Done to finish.</Hint>
    </div>
  );
}

/** The part a swap pin puts in place of the one under it, from the kinds of part pin. */
function SwapField({ kind, onChange }: { kind: PinKindId; onChange: (kind: PinKindId) => void }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2 text-[13px]">
      <span>Put in its place</span>
      <Select value={kind} onValueChange={(v) => onChange(v as PinKindId)}>
        <SelectTrigger aria-label="Put in its place" className="h-8 bg-card"><SelectValue /></SelectTrigger>
        <SelectContent>
          {PIN_GROUPS.map((g) => {
            const kinds = g.kinds.filter((k) => SWAP_KINDS.includes(k));
            if (!kinds.length) return null;
            return (
              <SelectGroup key={g.caption}>
                <SelectLabel>{g.caption}</SelectLabel>
                {kinds.map((k) => {
                  const Icon = PIN_ICONS[k];
                  return (
                    <SelectItem key={k} value={k}>
                      <Icon aria-hidden />
                      {PIN_KINDS[k].label}
                    </SelectItem>
                  );
                })}
              </SelectGroup>
            );
          })}
        </SelectContent>
      </Select>
    </div>
  );
}
