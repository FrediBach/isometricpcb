import type { ReactNode } from 'react';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleKey } from '@/components/ui/toggle-key';
import { cn } from '@/lib/utils';
import { useSettings } from '../app/settings-context';
import type { Board } from '../board';
import { PART_TYPE_IDS, PART_TYPES, validPartTypes } from '../part-types';
import { SEED_MAX } from '../image-pins';
import { DECK_ROLES, DECK_SHAPES, DECKS_MAX, GAP_MAX, LINK_KINDS, LINK_GAP, newDeck, ROLES, TOWER_MAX, validDecks, type DeckReport, type DeckRole, type DeckShape, type DeckSpec, type LinkKind } from '../stack';
import { NumberSetting } from './controls';
import { Caption, FieldGroup, FoldingSection, Hint, Key, KeyGrid } from './fields';
import { Dial, LocalSettings } from './mask-panel';
import { SeedField } from './seed-field';

const TEXT_BUTTON = 'rounded-sm text-[12px] underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40';
const ICON_BUTTON = 'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';

/** How the panel names each link and shape. */
const LINK_NAMES: Record<LinkKind, string> = { headers: 'Pin headers', stacking: 'Stacking headers', mezzanine: 'Mezzanine', castellated: 'Castellated', card: 'Edge card' };
const SHAPE_NAMES: Record<DeckShape, string> = { rect: 'Rectangle', chamfer: 'Chamfered', round: 'Round', card: 'Card', notched: 'Notched' };
/** Places a deck may take on its parent, as shares from its left and far edges. */
const PLACES: { id: string; label: string; at: [number, number] | null }[] = [
  { id: 'auto', label: 'Auto', at: null },
  { id: 'middle', label: 'Middle', at: [0.5, 0.5] },
  { id: 'far', label: 'Far edge', at: [0.5, 0] },
  { id: 'near', label: 'Near edge', at: [0.5, 1] },
  { id: 'left', label: 'Left edge', at: [0, 0.5] },
  { id: 'right', label: 'Right edge', at: [1, 0.5] },
  { id: 'far-left', label: 'Far left corner', at: [0, 0] },
  { id: 'far-right', label: 'Far right corner', at: [1, 0] },
  { id: 'near-left', label: 'Near left corner', at: [0, 1] },
  { id: 'near-right', label: 'Near right corner', at: [1, 1] },
];
const placeOf = (at: [number, number] | null) => (at ? PLACES.find((p) => p.at && p.at[0] === at[0] && p.at[1] === at[1])?.id ?? 'custom' : 'auto');

/** What became of a deck, in a few words; empty when it stands as asked. */
function reportText(r?: DeckReport): string {
  if (!r) return '';
  if (r.missing) return 'No room found: left out. Try a smaller size, another place or another parent.';
  const out: string[] = [];
  if (r.clamped) out.push('Made smaller or moved to stay on the board under it.');
  if (r.refused?.length) out.push(`Kept off the ground under it: ${r.refused.length} ${r.refused.length === 1 ? 'kind' : 'kinds'} of part too tall, hot or meant to be reached.`);
  if (r.blocks) out.push('A block a mask or pin asked for under it gave way.');
  return out.join(' ');
}

type Props = {
  /** What became of each deck in the last drawing. */
  stack?: Board['stack'];
  /** Switch to Custom with these decks, in one step. */
  onEditable: (decks: DeckSpec[]) => void;
};

/** Smaller boards standing on the main board: none, as many as the picture suggests, or exactly the decks listed. */
export function StackSection({ stack, onEditable }: Props) {
  const { set, change } = useSettings();
  const standing = stack?.filter((d) => !d.report.missing).length ?? 0;
  const summary = set.stacking === 'off' ? 'Off' : set.stacking === 'auto' ? `Auto · up to ${set.stackMost}` : `${set.decks.length} ${set.decks.length === 1 ? 'deck' : 'decks'}`;
  return (
    <FoldingSection index={5} title="Stacked boards" summary={summary}>
      <Hint className="mt-0">Smaller boards, called decks, standing on the main board or on each other. Each deck’s function decides what it carries and how it is joined to the board under it.</Hint>
      <Segmented aria-label="Stacking" value={set.stacking} onValueChange={(v) => change('stacking', v)} className="mb-3 flex w-full"
        items={[{ value: 'off', label: 'Off' }, { value: 'auto', label: 'Auto' }, { value: 'custom', label: 'Custom' }]} />
      {set.stacking === 'auto' && (
        <>
          <NumberSetting name="stackMost" label="Most decks" min={1} max={DECKS_MAX} step={1} hint="Pictures with little room get fewer." />
          <Caption className="mt-3">Arrangement</Caption>
          <Segmented aria-label="Arrangement" value={set.stackArrange} onValueChange={(v) => change('stackArrange', v)} className="mb-3 flex w-full"
            items={[{ value: 'tower', label: 'Tower' }, { value: 'side', label: 'Side by side' }, { value: 'either', label: 'Either' }]} />
          <NumberSetting name="stackSize" label="Deck size" min={0.2} max={1} step={0.05} hint="Moves each deck through the sizes its function comes in." />
          <FieldGroup title="Functions" summary={`${set.stackRoles.length} of ${DECK_ROLES.length}`}>
            <KeyGrid className="mt-0">
              {DECK_ROLES.map((r) => (
                <Key key={r} label={ROLES[r].label} on={set.stackRoles.includes(r)} onChange={(on) => change('stackRoles', DECK_ROLES.filter((x) => (x === r ? on : set.stackRoles.includes(x))))} />
              ))}
            </KeyGrid>
          </FieldGroup>
          <LinkSelect value={set.stackLink} onChange={(v) => change('stackLink', v)} />
          <NumberSetting name="stackGap" label="Gap" min={0} max={GAP_MAX} step={0.5} hint="The clear height under each deck. Usual takes each link’s own." />
          {stack && <Hint>{standing ? `${standing} of ${stack.length} ${stack.length === 1 ? 'deck stands' : 'decks stand'}: ${stack.filter((d) => !d.report.missing).map((d) => ROLES[d.spec.role === 'auto' ? 'general' : d.spec.role].label).join(', ')}.` : 'The picture leaves no room for a deck.'}</Hint>}
          <Button variant="outline" size="sm" disabled={!standing} onClick={() => stack && onEditable(validDecks(stack.filter((d) => !d.report.missing).map((d) => d.spec)))}>
            Make editable
          </Button>
          <Hint className="mt-1">Copies these decks to Custom, so one can be changed while the others stay.</Hint>
        </>
      )}
      {set.stacking === 'custom' && <DeckList stack={stack} />}
    </FoldingSection>
  );
}

/** How decks are joined: each function's usual, or one link for all. */
function LinkSelect({ value, onChange }: { value: LinkKind | 'auto'; onChange: (v: LinkKind | 'auto') => void }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2 text-[13px]">
      <span>Link</span>
      <Select value={value} onValueChange={(v) => onChange(v as LinkKind | 'auto')}>
        <SelectTrigger aria-label="Link" className="bg-card"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">The function’s usual</SelectItem>
          {LINK_KINDS.map((l) => <SelectItem key={l} value={l}>{LINK_NAMES[l]}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The decks in Custom mode, lowest first, each with its card. */
function DeckList({ stack }: { stack?: Board['stack'] }) {
  const { set, change } = useSettings();
  const decks = set.decks;
  const update = (d: DeckSpec, sliding = false) => change('decks', validDecks(decks.map((o) => (o.id === d.id ? d : o))), sliding);
  const remove = (id: string) => {
    const i = decks.findIndex((d) => d.id === id);
    // The decks above it stand on the main board instead; the rest keep their parents.
    change('decks', validDecks(decks.filter((d) => d.id !== id).map((d) => ({ ...d, on: d.on === i ? -1 : d.on > i ? d.on - 1 : d.on }))));
  };
  return (
    <div>
      {decks.length === 0 && <Hint>Add a deck to stand a board on the main board.</Hint>}
      {decks.map((d, i) => (
        <DeckCard key={d.id} deck={d} index={i} decks={decks} report={stack?.find((s) => s.id === d.id)?.report} update={update} remove={() => remove(d.id)} />
      ))}
      <Button variant="outline" size="sm" className="mt-1" disabled={decks.length >= DECKS_MAX} onClick={() => change('decks', validDecks([...decks, newDeck(decks)]))}>
        <PlusIcon aria-hidden /> Add deck
      </Button>
      {decks.length >= DECKS_MAX && <Hint className="mt-1">A drawing holds at most {DECKS_MAX} decks, so the stack stays on the sheet.</Hint>}
    </div>
  );
}

type CardProps = { deck: DeckSpec; index: number; decks: DeckSpec[]; report?: DeckReport; update: (d: DeckSpec, sliding?: boolean) => void; remove: () => void };

/** One deck's settings: what it is for, where it stands, how it is joined, and what it carries. */
function DeckCard({ deck: d, index, decks, report, update, remove }: CardProps) {
  const label = `${index + 1}. ${d.role === 'auto' ? 'Auto' : ROLES[d.role].label}`;
  const text = reportText(report);
  return (
    <div className={cn('mb-2 rounded-md border bg-card/60 px-3 pt-2.5 pb-1', d.off && 'opacity-70')}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium">{label}</span>
        <span className="flex items-center gap-1">
          <ToggleKey pressed={!d.off} onPressedChange={(on) => update({ ...d, off: !on })} className="h-7 px-2 text-[12px]">On</ToggleKey>
          <button type="button" className={ICON_BUTTON} onClick={remove} aria-label={`Delete deck ${index + 1}`} title="Delete this deck">
            <Trash2Icon aria-hidden />
          </button>
        </span>
      </div>
      {text && <Hint role="status" className={cn(report?.missing && 'text-destructive')}>{text}</Hint>}
      <DeckFunction deck={d} index={index} decks={decks} update={update} />
      <DeckPlace deck={d} update={update} />
      <DeckJoint deck={d} update={update} />
      <DeckContents deck={d} update={update} />
    </div>
  );
}

type PartProps = { deck: DeckSpec; update: (d: DeckSpec, sliding?: boolean) => void };

/** What a deck is for and what it stands on: the main board or an earlier deck that may carry others, no more than three high. */
function DeckFunction({ deck: d, index, decks, update }: PartProps & { index: number; decks: DeckSpec[] }) {
  const height = (i: number): number => (decks[i].on < 0 ? 1 : 1 + height(decks[i].on));
  const parents = decks.slice(0, index).map((p, i) => ({ p, i })).filter(({ p, i }) => (p.role === 'auto' || ROLES[p.role].carries) && height(i) < TOWER_MAX);
  return (
    <>
      <Row label="Function">
        <Select value={d.role} onValueChange={(v) => update({ ...d, role: v as DeckRole | 'auto' })}>
          <SelectTrigger aria-label="Function" className="bg-card"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Auto</SelectItem>
            {DECK_ROLES.map((r) => <SelectItem key={r} value={r}>{ROLES[r].label}</SelectItem>)}
          </SelectContent>
        </Select>
      </Row>
      <Row label="Stands on">
        <Select value={String(d.on)} onValueChange={(v) => update({ ...d, on: Number(v) })}>
          <SelectTrigger aria-label="Stands on" className="bg-card"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="-1">The main board</SelectItem>
            {parents.map(({ p, i }) => <SelectItem key={p.id} value={String(i)}>{`Deck ${i + 1}, ${p.role === 'auto' ? 'Auto' : ROLES[p.role].label}`}</SelectItem>)}
          </SelectContent>
        </Select>
      </Row>
    </>
  );
}

/** A deck's shape, size and place on the board under it. */
function DeckPlace({ deck: d, update }: PartProps) {
  const place = placeOf(d.at);
  const size = d.size;
  const at = d.at;
  return (
    <>
      <Row label="Shape">
        <Select value={d.shape} onValueChange={(v) => update({ ...d, shape: v as DeckShape })}>
          <SelectTrigger aria-label="Shape" className="bg-card"><SelectValue /></SelectTrigger>
          <SelectContent>{DECK_SHAPES.map((s) => <SelectItem key={s} value={s}>{SHAPE_NAMES[s]}</SelectItem>)}</SelectContent>
        </Select>
      </Row>
      {(d.shape === 'rect' || d.shape === 'chamfer' || d.shape === 'card') && (
        <Dial label={d.shape === 'chamfer' ? 'Chamfer' : 'Corner radius'} value={d.corner} min={0} max={10} step={0.5} display={`${d.corner} mm`} onChange={(corner) => update({ ...d, corner }, true)} />
      )}
      <AutoOr label="Size" auto={!size} onAuto={(auto) => update({ ...d, size: auto ? null : [0.5, 0.5] })}>
        {size !== null && (
          <>
            <Dial label="Length" value={size[0]} min={0.1} max={1} step={0.01} display={`${Math.round(size[0] * 100)}%`} onChange={(v) => update({ ...d, size: [v, size[1]] }, true)} />
            <Dial label="Width" value={size[1]} min={0.1} max={1} step={0.01} display={`${Math.round(size[1] * 100)}%`} onChange={(v) => update({ ...d, size: [size[0], v] }, true)} />
          </>
        )}
      </AutoOr>
      <Row label="Place">
        <Select value={place} onValueChange={(v) => update({ ...d, at: v === 'custom' ? (at ?? [0.5, 0.5]) : PLACES.find((p) => p.id === v)?.at ?? null })}>
          <SelectTrigger aria-label="Place" className="bg-card"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PLACES.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
            <SelectItem value="custom">Custom</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      {place === 'custom' && at && (
        <>
          <Dial label="Across" value={at[0]} min={0} max={1} step={0.01} display={`${Math.round(at[0] * 100)}%`} onChange={(v) => update({ ...d, at: [v, at[1]] }, true)} />
          <Dial label="From the far edge" value={at[1]} min={0} max={1} step={0.01} display={`${Math.round(at[1] * 100)}%`} onChange={(v) => update({ ...d, at: [at[0], v] }, true)} />
        </>
      )}
    </>
  );
}

/** How a deck is joined to the board under it: its link, gap, posts and board thickness. */
function DeckJoint({ deck: d, update }: PartProps) {
  const usual = d.link === 'auto' ? ROLES[d.role === 'auto' ? 'general' : d.role].link : d.link;
  return (
    <>
      <LinkSelect value={d.link} onChange={(link) => update({ ...d, link })} />
      <AutoOr label="Gap" auto={d.gap === null} onAuto={(auto) => update({ ...d, gap: auto ? null : LINK_GAP[usual] })}>
        {d.gap !== null && <Dial label="Gap" value={d.gap} min={0} max={GAP_MAX} step={0.5} display={`${d.gap} mm`} onChange={(gap) => update({ ...d, gap }, true)} />}
      </AutoOr>
      <Caption className="mt-3">Posts</Caption>
      <Segmented aria-label="Posts" value={d.posts} onValueChange={(posts) => update({ ...d, posts })} className="mb-3 flex w-full"
        items={[{ value: 'auto', label: 'Auto' }, { value: 'corners', label: 'Corners' }, { value: 'none', label: 'None' }]} />
      <Caption>Thickness</Caption>
      <Segmented aria-label="Thickness" value={String(d.thickness)} onValueChange={(v) => update({ ...d, thickness: Number(v) })} className="mb-3 flex w-full"
        items={[{ value: '1.6', label: '1.6 mm' }, { value: '1', label: '1.0 mm' }, { value: '0.8', label: '0.8 mm' }]} />
    </>
  );
}

/** What a deck carries: its types of component, settings over the drawing's, and its own seed. */
function DeckContents({ deck: d, update }: PartProps) {
  const parts = d.parts ?? (d.role === 'auto' ? null : ROLES[d.role].parts) ?? PART_TYPE_IDS;
  const set = Object.keys(d.values).length + (d.rules?.length ?? 0);
  return (
    <>
      <FieldGroup title="Components on this deck" summary={d.parts ? `${parts.length} of ${PART_TYPE_IDS.length}` : 'Its function’s'}>
        <Hint>Its function chooses these until you change one.{d.parts && ' '}{d.parts && <button type="button" className={TEXT_BUTTON} onClick={() => update({ ...d, parts: null })}>Follow its function</button>}</Hint>
        <KeyGrid className="mt-0">
          {PART_TYPE_IDS.map((t) => (
            <Key key={t} label={PART_TYPES[t]} on={parts.includes(t)} onChange={(on) => update({ ...d, parts: validPartTypes(on ? [...parts, t] : parts.filter((x) => x !== t)) })} />
          ))}
        </KeyGrid>
      </FieldGroup>
      <FieldGroup title="Settings on this deck" summary={set ? `${set} set` : undefined}>
        <Hint>Each setting follows the drawing’s and the deck’s function until you change it here.</Hint>
        <LocalSettings
          values={d.values}
          rules={d.rules ?? []}
          onValues={(values, sliding) => update({ ...d, values }, sliding)}
          onRules={(rules, sliding) => {
            const { rules: _old, ...rest } = d;
            update(rules.length ? { ...rest, rules } : rest, sliding);
          }}
          rulesHint="Choose a component type to set its frequency, size or orientation on this deck."
        />
      </FieldGroup>
      <div className="mt-2 mb-2">
        {d.seed ? (
          <>
            <div className="mb-2 flex items-center justify-between gap-2">
              <Caption>Own seed</Caption>
              <button type="button" className={TEXT_BUTTON} onClick={() => { const { seed: _s, ...rest } = d; update(rest); }}>Use the drawing’s</button>
            </div>
            <SeedField seed={d.seed} label="Deck seed" onChange={(seed) => update({ ...d, seed })} />
          </>
        ) : (
          <button type="button" className={TEXT_BUTTON} onClick={() => update({ ...d, seed: 1 + Math.floor(Math.random() * SEED_MAX) })}>Re-roll this deck’s parts</button>
        )}
      </div>
    </>
  );
}

/** A label and its control on one line. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2 text-[13px]">
      <span>{label}</span>
      {children}
    </div>
  );
}

/** A value the layout chooses, or one set here. */
function AutoOr({ label, auto, onAuto, children }: { label: string; auto: boolean; onAuto: (auto: boolean) => void; children: ReactNode }) {
  return (
    <>
      <Row label={label}>
        <Segmented aria-label={label} value={auto ? 'auto' : 'set'} onValueChange={(v) => onAuto(v === 'auto')} className="h-7 shrink-0"
          items={[{ value: 'auto', label: 'Auto' }, { value: 'set', label: 'Set' }]} />
      </Row>
      {children}
    </>
  );
}
