import { useId } from 'react';
import { Trash2Icon } from 'lucide-react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { EXOTIC_TYPE_IDS, PART_TYPE_IDS } from '../part-types';
import { CHANCE_MAX, neutralRule, typeName, SIZE_RANGE, type ComponentTypeId, type PartRule } from '../part-rules';
import { Hint } from './fields';

const ICON_BUTTON = 'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5';

const likelihood = (v: number) => (v === 0 ? 'Never' : `${Math.round(v * 100)}%`);
const size = (v: number, end: boolean) => (end ? 'No limit' : `${v.toFixed(1)} mm`);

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

/** One type's rule: how likely its parts are, and the sizes they may be. */
function RuleCard({ rule, note, update, onRemove }: CardProps) {
  const [lo, hi] = SIZE_RANGE[rule.type];
  const name = typeName(rule.type);
  return (
    <div className="mb-2 rounded-md border bg-card/60 px-3 pt-1.5 pb-0.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">{name}</span>
        <button type="button" className={ICON_BUTTON} aria-label={`Remove the rule for ${name.toLowerCase()}`} title="Remove" onClick={onRemove}>
          <Trash2Icon />
        </button>
      </div>
      {note && <Hint className="mt-0 mb-2">{note}</Hint>}
      <Dial label="Likelihood" value={rule.chance} min={0} max={CHANCE_MAX} step={0.05} display={likelihood(rule.chance)} onChange={(chance) => update({ ...rule, chance }, true)} />
      <Dial label="Smallest" value={rule.least} min={lo} max={hi} step={0.5} display={size(rule.least, rule.least <= lo)} onChange={(least) => update({ ...rule, least, most: Math.max(rule.most, least) }, true)} />
      <Dial label="Largest" value={rule.most} min={lo} max={hi} step={0.5} display={size(rule.most, rule.most >= hi)} onChange={(most) => update({ ...rule, most, least: Math.min(rule.least, most) }, true)} />
    </div>
  );
}

type DialProps = { label: string; value: number; min: number; max: number; step: number; display: string; onChange: (v: number) => void };

/** A slider in a rule's card, its readout on the same line. */
function Dial({ label, value, min, max, step, display, onChange }: DialProps) {
  const id = useId();
  return (
    <div className="mb-2">
      <div className="flex items-baseline justify-between gap-2">
        <span id={id} className="text-[13px]">
          {label}
        </span>
        <output className="readout text-foreground">{display}</output>
      </div>
      <Slider className="mt-0.5" aria-labelledby={id} value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}
