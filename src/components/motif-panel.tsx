import { useMemo, useState } from 'react';
import { ToggleGroup } from 'radix-ui';
import { Segmented } from '@/components/ui/segmented';
import { MOTIFS, MOTIF_MESSAGE_MAX, MOTIF_VARIATIONS, makeMotif, motifMessage, type MotifId } from '../art-library';
import { FORMAT } from '../app/model';
import { useSettings } from '../app/settings-context';
import type { PictureMap } from '../image-map';
import type { MotifSettings } from '../settings';
import { ArtPreview, ArtWell } from './art-well';
import { Caption, Hint, SliderField } from './fields';

type Props = {
  picture: { url: string; w: number; h: number } | null;
  rect: [number, number, number, number];
  map: PictureMap | null;
  /** The last automatic choice, null if nothing fitted, undefined while waiting for a drawing. */
  automatic?: MotifSettings | null;
};

const versions = Array.from({ length: MOTIF_VARIATIONS }, (_, i) => ({ value: String(i), label: String(i + 1) }));

/** The library as a tray of the actual icons. The full illustration and caption follow below. */
function MotifPicker({ id, onPick }: { id: MotifId; onPick: (id: MotifId) => void }) {
  return (
    <ToggleGroup.Root type="single" value={id} aria-label="Generated design" className="mb-3 grid grid-cols-4 gap-1.5"
      onValueChange={(value) => {
        const item = MOTIFS.find((m) => m.id === value);
        if (item) onPick(item.id);
      }}>
      {MOTIFS.map((m) => (
        <ToggleGroup.Item key={m.id} value={m.id} aria-label={m.name} title={m.name}
          className="grid h-12 place-items-center rounded-md border bg-card text-foreground outline-none hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
          <svg aria-hidden viewBox="-34 -24 68 48" className="h-10 max-w-full" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
            <path d={m.draw(0).map((p) => 'M' + p.join(' ')).join('')} />
          </svg>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

/** Allow a draft until Enter or blur, so typing a message only lays out the board once. */
function Message({ value, placeholder, onSave }: { value: string; placeholder: string; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState(value);
  const invalid = !!draft.trim() && !motifMessage(draft);
  return (
    <>
      <label className="mb-1 block text-[13px]">
        <span className="flex justify-between">Custom message <span className="readout text-xs text-muted-foreground">{draft.length}/{MOTIF_MESSAGE_MAX}</span></span>
        <input
          aria-label="Custom message"
          className="readout mt-1 h-9 w-full rounded-md border border-input bg-card px-2.5 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive"
          value={draft}
          maxLength={MOTIF_MESSAGE_MAX}
          placeholder={placeholder}
          aria-invalid={invalid}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => {
            const message = motifMessage(e.currentTarget.value);
            if (e.currentTarget.value.trim() && !message) return;
            setDraft(message);
            if (message !== value) onSave(message);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.preventDefault();
              e.currentTarget.value = value;
              setDraft(value);
              e.currentTarget.blur();
            }
          }}
        />
      </label>
      {invalid
        ? <Hint role="alert" className="text-destructive">The plotter can’t spell that message. Use letters, numbers and simple punctuation.</Hint>
        : <Hint>Leave blank for the built-in joke. Shared links include your message.</Hint>}
    </>
  );
}

/** The note at reading size, independent of how small it is on the board. */
function MotifSample({ motif, sample }: { motif: MotifSettings; sample: ReturnType<typeof makeMotif> }) {
  const { id, layer, size, line } = motif;
  return (
    <div className="mb-3 flex items-center gap-3 rounded-md border bg-card p-3">
      <div className="h-24 w-28 shrink-0"><ArtPreview geo={sample.geometry} line={Math.max(1.45, line)} /></div>
      <div className="min-w-0 text-[13px]" aria-live="polite">
        <div className="font-semibold">{MOTIFS.find((m) => m.id === id)?.name}</div>
        <div className="readout my-1 text-[11px] wrap-anywhere">{sample.caption}</div>
        <div className="text-xs text-muted-foreground">{layer === 'silk' ? 'Silkscreen' : 'Copper'} · {FORMAT.artSize(size)}</div>
      </div>
    </div>
  );
}

function ManualMotif({ picture, rect, map }: Omit<Props, 'automatic'>) {
  const { set, change } = useSettings();
  const m = set.motif;
  const { id, variation, message } = m;
  const art = useMemo(() => makeMotif(id, variation, message), [id, variation, message]);
  const update = (patch: Partial<MotifSettings>, slider = false) => change('motif', { ...m, ...patch }, slider);
  const centre = () => {
    const [l, t, r, b] = map?.visible ?? [0, 0, 1, 1];
    update({ x: (l + r) / (2 * (map?.w ?? 1)), y: (t + b) / (2 * (map?.h ?? 1)) });
  };
  return (
    <>
      <MotifPicker id={id} onPick={(id) => update({ id })} />
      <MotifSample motif={m} sample={art} />
      <div className="mb-3 flex items-center justify-between gap-3 text-[13px]">
        Variation
        <Segmented aria-label="Design variation" value={String(variation)} items={versions} className="w-44"
          onValueChange={(v) => update({ variation: Number(v) })} />
      </div>
      <Message key={message} value={message} placeholder={MOTIFS.find((item) => item.id === id)?.captions[variation] ?? ''} onSave={(message) => update({ message })} />
      <div className="mb-2 flex items-center justify-between">
        <Caption className="mb-0">Position</Caption>
        <button type="button" onClick={centre} className="text-xs underline underline-offset-4">Centre</button>
      </div>
      <ArtWell source={art.geometry} picture={picture} rect={rect}
        set={{ imageFit: set.imageFit, imageFocus: set.imageFocus, artX: m.x, artY: m.y, artSize: m.size, artTurn: m.turn, artLine: m.line }}
        onMove={(x, y) => update({ x, y })} />
      <Hint className="-mt-1">Drag the design or use the arrow keys. Hold Shift for larger steps.</Hint>
      <Segmented aria-label="Generated art layer" className="mb-4 flex w-full" value={m.layer}
        items={[{ value: 'copper', label: 'Copper' }, { value: 'silk', label: 'Silkscreen' }]} onValueChange={(layer) => update({ layer })} />
      <SliderField label="Design size" value={m.size} display={FORMAT.artSize(m.size)} min={0.05} max={1.5} step={0.01} onChange={(size) => update({ size }, true)} />
      <SliderField label="Design rotation" value={m.turn} display={FORMAT.artTurn(m.turn)} min={-180} max={180} step={1} onChange={(turn) => update({ turn }, true)} />
      <SliderField label="Design stroke width" value={m.line} display={FORMAT.artLine(m.line)} min={0.25} max={4} step={0.05}
        hint="Fine strokes plot as one pen line. Wider strokes are outlined and hatched." onChange={(line) => update({ line }, true)} />
    </>
  );
}

/** An optional illustrated note, independent of any imported artwork. */
export function MotifPanel({ automatic, ...props }: Props) {
  const { set, change } = useSettings();
  const m = set.motif;
  function select(mode: MotifSettings['mode']) {
    change('motif', mode === 'manual' && m.mode === 'auto' && automatic ? automatic : { ...m, mode });
  }
  return (
    <>
      <Caption>Generative art</Caption>
      <Segmented aria-label="Generative art" value={m.mode} className="mb-3 flex w-full" onValueChange={select}
        items={[{ value: 'off', label: 'Off' }, { value: 'auto', label: 'Auto' }, { value: 'manual', label: 'Manual' }]} />
      {m.mode === 'off' && <Hint>Leave a note for whoever opens the case. Choose from {MOTIFS.length} illustrated jokes or let the board pick one.</Hint>}
      {m.mode === 'auto' && (
        <>
          <Hint>The board’s blocks and seed choose a design. Auto looks for a quiet spot where the lettering will fit.</Hint>
          {automatic && <>
            <MotifSample motif={automatic} sample={makeMotif(automatic.id, automatic.variation)} />
            <Hint>Switch to Manual to edit this design and its position.</Hint>
          </>}
          {!props.picture && <Hint>Choose a source image to see the design.</Hint>}
          {automatic === null && <Hint role="status">No clear space for readable lettering. Try placing a design manually.</Hint>}
        </>
      )}
      {m.mode === 'manual' && <ManualMotif {...props} />}
    </>
  );
}
