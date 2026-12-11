import { LockIcon, LockOpenIcon } from 'lucide-react';
import { drawingDials, randomFields, type RandomField } from '../app/randomize';
import { FORMAT, fromSlider, toSlider, type BoolKey, type NumberKey } from '../app/model';
import { useSettings } from '../app/settings-context';
import { Key, SliderField } from './fields';

type NumberSettingProps = { label: string; hint?: string } & (
  { name: keyof typeof drawingDials } |
  { name: Exclude<NumberKey, keyof typeof drawingDials>; min: number; max: number; step: number }
);

/** Keep this field's value when rolling a new drawing. */
export function FieldLock({ name, label }: { name: RandomField; label: string }) {
  const { locks, toggleLock } = useSettings();
  const locked = locks.has(name);
  const Icon = locked ? LockIcon : LockOpenIcon;
  return <button type="button" aria-label={`Lock ${label} for randomization`} aria-pressed={locked}
    title={`${locked ? 'Unlock' : 'Lock'} ${label} for randomization`} onClick={() => toggleLock(name)}
    className="inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:text-foreground">
    <Icon className="size-3.5" />
  </button>;
}

/** A slider bound to one numeric setting. Zoom and the pour's areas run on a log dial: give them 0 to 1000. */
export function NumberSetting(props: NumberSettingProps) {
  const { name, label, hint } = props;
  const { min, max, step } = 'min' in props ? props : drawingDials[props.name];
  const { set, change } = useSettings();
  return (
    <SliderField
      label={label}
      accessory={'min' in props ? undefined : <FieldLock name={props.name} label={label} />}
      min={min}
      max={max}
      step={step}
      hint={hint}
      value={toSlider(name, set[name])}
      display={FORMAT[name](set[name])}
      onChange={(v) => change(name, fromSlider(name, v), true)}
    />
  );
}

/** A toggle key bound to one on/off setting. */
export function BoolSetting({ name, label }: { name: BoolKey; label: string }) {
  const { set, change } = useSettings();
  const key = <Key label={label} on={set[name]} onChange={(v) => change(name, v)} />;
  const field = randomFields.find((f) => f === name);
  return field ? <div className="flex items-center">{key}<FieldLock name={field} label={label} /></div> : key;
}
