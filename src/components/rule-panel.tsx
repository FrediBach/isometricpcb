import { useId } from 'react';
import { RotateCcwIcon, Trash2Icon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { EXOTIC_TYPE_IDS, PART_TYPE_IDS } from '../part-types';
import { CHANCE_MAX, neutralRule, typeName, SIZE_RANGE, type ComponentTypeId, type PartRule } from '../part-rules';
import { Hint } from './fields';

const ICON_BUTTON = 'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5';

const likelihood = (v: number) => (v === 0 ? 'Never' : v === 1 ? '100% · usual' : `${Math.round(v * 100)}%`);
const size = (v: number, end: boolean) => (end ? 'No limit' : `${v.toFixed(1)} mm`);
const orientation = (v: number | undefined) => (v === undefined ? 'As laid out' : v === 0 ? 'All vertical' : v === 1 ? 'All horizontal' : `${Math.round(v * 100)}% horizontal`);

type Props = {
  rules: readonly PartRule[];
  onChange: (rules: PartRule[], fromSlider?: boolean) => void;
  /** Where a new rule starts: the drawing's for a mask's, so it changes nothing until moved. */
  start?: (t: ComponentTypeId) => PartRule;
  /** A note for a type that is switched off or not switched on, which its rule then can't change. */
  idle?: (t: ComponentTypeId) => string | undefined;
};

/**
 * Rules for types of component: a menu to add one for a type, and a card for each with its
 * likelihood and the smallest and largest size its parts may be.
 */
export function RulePanel({ rules, onChange, start = neutralRule, idle }: Props) {
  const named = new Set(rules.map((r) => r.type));
  const update = (r: PartRule, fromSlider = false) => onChange(rules.map((o) => (o.type === r.type ? r : o)), fromSlider);
  const groups: [string, readonly ComponentTypeId[]][] = [
    ['Components', PART_TYPE_IDS.filter((t) => !named.has(t))],
    ['Exotic components', EXOTIC_TYPE_IDS.filter((t) => !named.has(t))],
  ];
  return (
    <div>
      {rules.map((r) => (
        <RuleCard key={r.type} rule={r} note={idle?.(r.type)} update={update} onRemove={() => onChange(rules.filter((o) => o.type !== r.type))} />
      ))}
      <Select value="" onValueChange={(v) => onChange([...rules, start(v as ComponentTypeId)])} disabled={groups.every(([, ts]) => !ts.length)}>
        <SelectTrigger aria-label="Add a rule for a type of component" className="h-8 w-full bg-card">
          <SelectValue placeholder="Add a component rule…" />
        </SelectTrigger>
        <SelectContent>
          {groups.filter(([, ts]) => ts.length).map(([caption, ts]) => (
            <SelectGroup key={caption}>
              <SelectLabel>{caption}</SelectLabel>
              {ts.map((t) => (
                <SelectItem key={t} value={t}>
                  {typeName(t)}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type CardProps = { rule: PartRule; note?: string; update: (r: PartRule, fromSlider?: boolean) => void; onRemove: () => void };

/** One type's rule: how likely its parts are, the sizes they may be and which way they lie. */
function RuleCard({ rule, note, update, onRemove }: CardProps) {
  const [lo, hi] = SIZE_RANGE[rule.type];
  const name = typeName(rule.type);
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="mb-2 rounded-md border bg-card/60 px-3 pt-1.5 pb-0.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span id={id} className="text-[13px] font-semibold">{name}</span>
        <button type="button" className={ICON_BUTTON} aria-label={`Remove the rule for ${name.toLowerCase()}`} title="Remove" onClick={onRemove}>
          <Trash2Icon />
        </button>
      </div>
      {note && <Hint className="mt-0 mb-2">{note}</Hint>}
      <Dial label="Relative frequency" value={rule.chance} min={0} max={CHANCE_MAX} step={0.05} display={likelihood(rule.chance)} onChange={(chance) => update({ ...rule, chance }, true)} />
      <Dial label="Minimum part size" value={rule.least} min={lo} max={hi} step={0.5} display={size(rule.least, rule.least <= lo)} onChange={(least) => update({ ...rule, least, most: Math.max(rule.most, least) }, true)} />
      <Dial label="Maximum part size" value={rule.most} min={lo} max={hi} step={0.5} display={size(rule.most, rule.most >= hi)} onChange={(most) => update({ ...rule, most, least: Math.min(rule.least, most) }, true)} />
      <Hint>Size is the footprint’s longest side, including pads.</Hint>
      <Dial
        label="Orientation"
        value={rule.turn ?? 0.5}
        min={0}
        max={1}
        step={0.05}
        display={orientation(rule.turn)}
        inherited={rule.turn === undefined}
        onReset={
          rule.turn === undefined
            ? undefined
            : () => {
                const { turn: _turn, ...rest } = rule;
                update(rest);
              }
        }
        onChange={(turn) => update({ ...rule, turn }, true)}
      />
    </div>
  );
}

type DialProps = { label: string; value: number; min: number; max: number; step: number; display: string; inherited?: boolean; onReset?: () => void; onChange: (v: number) => void };

/** A slider in a rule's card, its readout on the same line; grey while it leaves the layout be, with a key to go back to that. */
function Dial({ label, value, min, max, step, display, inherited = false, onReset, onChange }: DialProps) {
  const id = useId();
  return (
    <div className="mb-2">
      <div className="flex items-baseline justify-between gap-2">
        <span id={id} className={cn('text-[13px]', inherited && 'text-muted-foreground')}>
          {label}
        </span>
        <span className="flex shrink-0 items-baseline gap-1.5">
          {onReset && (
            <button type="button" onClick={onReset} className="self-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50" aria-label="Reset to layout orientation" title="Reset to layout orientation">
              <RotateCcwIcon aria-hidden className="size-3" />
            </button>
          )}
          <output className={cn('readout', inherited ? 'text-muted-foreground' : 'text-foreground')}>{display}</output>
        </span>
      </div>
      <Slider className={cn('mt-0.5', inherited && 'opacity-60')} aria-labelledby={id} aria-valuetext={display} value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}
