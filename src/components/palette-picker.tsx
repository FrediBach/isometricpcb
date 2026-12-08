import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import { currentPalette, PALETTES } from '../palettes';
import type { Settings } from '../settings';

/**
 * A small test plot of a chip on a board, drawn with each pen doing its own job:
 * shadow hatching, copper traces, the silkscreen outline, the dark package top and the linework.
 */
function Vignette({ pens: [shade, copper, silk, top, line] }: { pens: Settings['pens'] }) {
  return (
    <svg aria-hidden viewBox="0 0 48 30" fill="none" strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" className="block h-auto w-full">
      <path stroke={shade} d="M28.5 22.5 31 20M30.5 24 34 20.5M33 25 36 22" />
      <path stroke={copper} d="M2 26h6l3-3M2 22.5h5l2-2M38 9h4l4-4M37 13h9" />
      <path stroke={silk} d="M5 15.5 19.5 8.3 41.5 18 27 25.3Z" />
      <path stroke={top} d="M14 13l5-2.5M16.5 14.2l7-3.5M19 15.4l8-4M21.5 16.6l8-4M24 17.8l7-3.5M26.5 19l5-2.5" />
      <path stroke={line} d="M11 15v3.5l13 6 14-7v-3.5M24 21v3.5M11 15l13 6 14-7-13-6zM14 19v2M18 21v2M28 22v-2M33 19.5v-2" />
    </svg>
  );
}

/** Pen sets as a row of test plots. Picking one sets all five pens; editing a pen makes the set custom. */
export function PalettePicker({ pens, onPick, disabled }: { pens: Settings['pens']; onPick: (pens: Settings['pens']) => void; disabled?: boolean }) {
  const current = currentPalette(pens);
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-label="Pen palette"
      value={current?.name ?? ''}
      disabled={disabled}
      onValueChange={(name) => {
        const p = PALETTES.find((x) => x.name === name);
        if (p) onPick([...p.pens]);
      }}
      className={cn('grid grid-cols-4 gap-1.5 transition-opacity', disabled && 'opacity-45')}
    >
      {PALETTES.map((p) => (
        <ToggleGroupPrimitive.Item
          key={p.name}
          value={p.name}
          title={`${p.name}: ${p.pens.join(' ').toUpperCase()}`}
          className="group/pal flex min-w-0 flex-col overflow-hidden rounded-md border bg-card text-left transition-[border-color,box-shadow] outline-none hover:border-input focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none data-[state=on]:border-foreground data-[state=on]:shadow-[0_0_0_1px_var(--foreground)]"
        >
          <span className="block bg-paper px-1.5 pt-1.5 pb-1">
            <Vignette pens={p.pens} />
          </span>
          <span aria-hidden className="flex h-[3px]">
            {p.pens.map((c, i) => (
              <span key={i} className="flex-1" style={{ background: c }} />
            ))}
          </span>
          <span className="flex items-center gap-1.5 px-1.5 py-1">
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-full ring-1 ring-input transition-colors group-data-[state=on]/pal:bg-foreground group-data-[state=on]/pal:ring-foreground"
            />
            <span className="truncate text-[11px] leading-tight text-muted-foreground group-hover/pal:text-foreground group-data-[state=on]/pal:font-medium group-data-[state=on]/pal:text-foreground">
              {p.name}
            </span>
          </span>
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
