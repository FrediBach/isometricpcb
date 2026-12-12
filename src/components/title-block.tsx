import type { KeyboardEvent, ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import { CheckIcon, ChevronDownIcon, PencilIcon } from 'lucide-react';
import { FORMAT, MONO_INK } from '../app/model';
import { useSettings } from '../app/settings-context';
import { currentPalette, PALETTES } from '../palettes';
import { PEN_NAMES, sheetSize, SHEETS, type Settings } from '../settings';

export function PenDot({ color, size = 12, className }: { color: string; size?: number; className?: string }) {
  return <span className={`inline-block shrink-0 rounded-full ring-1 ring-black/20 ring-inset ${className ?? ''}`} style={{ background: color, width: size, height: size }} />;
}

/** One cell of the title block. A `live` cell holds a control, which does its own clipping so its hover and focus marks show. */
function Fact({ label, title, live, children }: { label: string; title?: string; live?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0 px-3.5 py-2.5">
      <dt className="micro">{label}</dt>
      <dd className={`m-0 mt-1 text-sm font-semibold tracking-[-0.01em] ${live ? 'min-w-0' : 'truncate'}`} title={title}>
        {children}
      </dd>
    </div>
  );
}

/**
 * The board's name, edited in place: the image's until given one of its own. It looks like the
 * other facts until it has focus, and commits on Enter or blur.
 */
function BoardName() {
  const { set, change } = useSettings();
  const value = set.boardName || set.imageName;

  function commit(input: HTMLInputElement): void {
    const name = input.value.trim().replace(/\s+/g, ' ');
    if (name !== value) change('boardName', name);
    else input.value = value;
  }

  function key(e: KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') {
      // Keep Escape from also leaving full size.
      e.preventDefault();
      e.currentTarget.value = value;
      e.currentTarget.blur();
    }
  }

  return (
    <label className="-mx-1 flex cursor-text items-center gap-1.5 rounded-[3px] px-1 hover:bg-muted focus-within:bg-muted focus-within:ring-2 focus-within:ring-ring/50">
      <input
        // A new key resets the draft whenever the name changes elsewhere.
        key={value}
        defaultValue={value}
        placeholder="Board"
        aria-label="Board name"
        title="Rename the board, on its silkscreen and in the margin"
        spellCheck={false}
        autoComplete="off"
        maxLength={80}
        onBlur={(e) => commit(e.currentTarget)}
        onKeyDown={key}
        className="min-w-0 flex-1 truncate bg-transparent font-[inherit] tracking-[inherit] text-inherit outline-none focus:text-clip"
      />
      <PencilIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
    </label>
  );
}

/** The pen dots, with a quiet chevron that opens the palettes. */
function PaletteMenu({ pens, mono, onPalette }: { pens: Settings['pens']; mono: boolean; onPalette: (pens: Settings['pens']) => void }) {
  const current = currentPalette(pens);
  const dots = (
    <span className="flex h-5 items-center gap-1">
      {(mono ? [MONO_INK] : pens).map((c, i) => (
        <PenDot key={PEN_NAMES[i]} color={c} size={14} />
      ))}
    </span>
  );
  if (mono) return dots;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`Pen palette: ${current?.name ?? 'Custom'}`}
        className="group/pm -mx-1 flex items-center gap-1 rounded-[3px] px-1 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:bg-muted"
      >
        {dots}
        <ChevronDownIcon
          aria-hidden
          className="size-3.5 text-muted-foreground/70 transition-[color,rotate] group-hover/pm:text-foreground group-data-[state=open]/pm:rotate-180 group-data-[state=open]/pm:text-foreground"
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-52 origin-(--radix-dropdown-menu-content-transform-origin) rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 [animation-duration:100ms] data-[side=bottom]:slide-in-from-top-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <DropdownMenu.Label className="micro px-1.5 pt-1 pb-1.5">Palette</DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={current?.name ?? ''}
            onValueChange={(name) => {
              const p = PALETTES.find((x) => x.name === name);
              if (p) onPalette([...p.pens]);
            }}
          >
            {PALETTES.map((p) => (
              <DropdownMenu.RadioItem
                key={p.name}
                value={p.name}
                title={p.pens.join(' ').toUpperCase()}
                className="relative flex cursor-default items-center gap-3 rounded-md py-1.5 pr-2 pl-7 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[state=checked]:font-medium"
              >
                <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <CheckIcon className="size-3.5" />
                  </DropdownMenu.ItemIndicator>
                </span>
                <span className="flex-1 truncate">{p.name}</span>
                <span aria-hidden className="flex items-center gap-1">
                  {p.pens.map((c, i) => (
                    <PenDot key={PEN_NAMES[i]} color={c} size={12} />
                  ))}
                </span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          {!current && <p className="m-0 mt-1 border-t border-border px-1.5 pt-1.5 pb-1 text-xs text-muted-foreground">The pens are a custom set. Picking a palette replaces all five.</p>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The drawing's title block, as in the corner of a technical drawing: what is on the sheet. */
export function TitleBlock({ onPalette }: { onPalette: (pens: Settings['pens']) => void }) {
  const { set } = useSettings();
  const [w, h] = sheetSize(set);
  const views = set.panelMode === 'views';
  const several = views ? set.views.length > 1 : set.panelCols * set.panelRows > 1;
  const count = views ? `${set.views.length} views` : `${set.panelCols} × ${set.panelRows}`;
  return (
    <header>
      <div className="dark -mx-5 mb-4 flex min-h-17 items-center gap-3 overflow-hidden bg-background pl-5 text-foreground max-[900px]:-mx-4 max-[900px]:pl-4">
        <img src="/logo.svg" alt="" width={44} height={44} className="flex-none" />
        <div className="shrink-0">
          <h1 className="m-0 text-[21px] leading-tight font-semibold tracking-[-0.035em]">Floating <span className="text-contact">Input</span></h1>
          <p className="m-0 mt-0.5 text-xs text-muted-foreground">Circuit board art for pen plotters</p>
        </div>
        <svg aria-hidden className="ml-auto min-w-0 text-live" width="104" height="60" viewBox="0 0 104 60" preserveAspectRatio="xMaxYMid meet" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path opacity=".4" d="M104 10H67L53 24H35m69-6H71L53 36H13m91-10H75L53 48H31"/>
          <g className="stroke-contact">
            <circle cx="32" cy="24" r="3" />
            <circle cx="10" cy="36" r="3" />
            <circle cx="28" cy="48" r="3" />
          </g>
        </svg>
      </div>
      <dl className="m-0 grid grid-cols-[1.2fr_1fr] rounded-lg border bg-card [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(odd)]:border-r">
        <Fact label="Board" live>
          <BoardName />
        </Fact>
        <Fact label={several ? 'Sheets' : 'Sheet'} title={several ? `${views ? `${set.views.length} views on sheets` : `${set.panelCols} × ${set.panelRows} sheets`} of ${w} × ${h} mm, ${set.landscape ? 'landscape' : 'portrait'}` : `${w} × ${h} mm`}>
          {several && <span className="readout text-sm font-medium">{count} </span>}
          {SHEETS[set.sheet].label} {!several && <span className="font-normal text-muted-foreground">{set.landscape ? 'landscape' : 'portrait'}</span>}
        </Fact>
        <Fact label="Scale">
          <span className="readout text-sm font-medium">{FORMAT.zoom(set.zoom)}</span>
        </Fact>
        <Fact label="Pens" live>
          <PaletteMenu pens={set.pens} mono={set.mono} onPalette={onPalette} />
        </Fact>
      </dl>
    </header>
  );
}
