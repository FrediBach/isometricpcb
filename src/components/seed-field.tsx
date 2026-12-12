import { useState } from 'react';
import { ShuffleIcon } from 'lucide-react';
import { useNativeChange } from '../app/use-native-change';
import { SEED_MAX } from '../image-pins';

/** A seed of a pin's or a mask's own, typed in or shuffled. Typing changes it only when the edit is committed. */
export function SeedField({ seed, label, onChange }: { seed: number; label: string; onChange: (seed: number) => void }) {
  const [draft, setDraft] = useState(String(seed));
  const apply = (v: number) => {
    setDraft(String(v));
    onChange(v);
  };
  const input = useNativeChange<HTMLInputElement>((el) => {
    const v = Math.round(Number(el.value));
    apply(Number.isFinite(v) && v > 0 ? Math.min(SEED_MAX, v) : 1);
  });
  return (
    <div className="mb-2.5 flex h-9 items-stretch overflow-hidden rounded-md border border-input bg-card focus-within:border-foreground/40 focus-within:ring-3 focus-within:ring-ring/30">
      <span className="micro self-center pl-3">No.</span>
      <input
        ref={input}
        type="number"
        min={1}
        max={SEED_MAX}
        step={1}
        aria-label={label}
        className="readout min-w-0 flex-1 bg-transparent px-2 text-[14px] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <button
        type="button"
        onClick={() => apply(1 + Math.floor(Math.random() * SEED_MAX))}
        className="m-1 flex items-center gap-1.5 rounded-[4px] border border-input bg-background px-2.5 text-[13px] font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ShuffleIcon className="size-3.5" />
        Shuffle
      </button>
    </div>
  );
}
