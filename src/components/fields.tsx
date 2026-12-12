import { useId, useState, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Slider } from '@/components/ui/slider';
import { ToggleKey } from '@/components/ui/toggle-key';
import { cn } from '@/lib/utils';

/** A stage of the workflow and the settings sections that belong to it. */
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h2 className="micro mb-1 flex items-center gap-3 tracking-[0.12em] text-primary">
        {title}
        <span aria-hidden className="flex flex-1 items-center text-primary/40">
          <span className="h-px flex-1 bg-current" />
          <svg width="36" height="14" fill="none" stroke="currentColor">
            <path d="M0 7.5h4l4-4h21" />
            <circle cx="32" cy="3.5" r="2.5" />
          </svg>
        </span>
      </h2>
      {children}
    </section>
  );
}

/** Numbered headings label folds in the panel and steps in the plot dialogue. */
export function SectionHeading({ index, title }: { index: number; title: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2.5">
      <span aria-hidden className="readout grid h-5 min-w-6 place-items-center rounded-sm bg-muted text-[11px] font-medium text-muted-foreground group-data-[state=open]:bg-primary group-data-[state=open]:text-primary-foreground">{String(index).padStart(2, '0')}</span>
      <span className="text-[14px] font-semibold tracking-[-0.015em]">{title}</span>
    </span>
  );
}

/**
 * A numbered section that folds away. Folded, it shows a one-line summary of its
 * settings, so the panel still reads as a complete record of the drawing.
 */
export function FoldingSection({ index, title, summary, defaultOpen = false, keepMounted = false, children }: { index: number; title: string; summary?: ReactNode; defaultOpen?: boolean; keepMounted?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const summaryId = useId();
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b last:border-b-0">
      <h3 className="m-0">
        <CollapsibleTrigger aria-label={title} aria-describedby={!open && summary ? summaryId : undefined} className="group -mx-1.5 flex min-h-12 w-[calc(100%+12px)] items-center gap-2 rounded-md px-1.5 text-left outline-none hover:bg-muted/65 focus-visible:ring-3 focus-visible:ring-ring/50">
          <SectionHeading index={index} title={title} />
          <span id={summaryId} className="readout min-w-0 flex-1 truncate text-right text-[11px] text-muted-foreground group-data-[state=open]:invisible">{summary}</span>
          <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent forceMount={keepMounted || undefined} inert={!open} className="pb-5 data-[state=closed]:invisible data-[state=closed]:h-0 data-[state=closed]:overflow-hidden data-[state=closed]:pb-0">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** A fold for related controls within a numbered section. */
export function FieldGroup({ title, summary, defaultOpen = false, children }: { title: string; summary?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const summaryId = useId();
  return (
    <Collapsible defaultOpen={defaultOpen} className="border-t">
      <h4 className="m-0">
        <CollapsibleTrigger aria-label={title} aria-describedby={summary ? summaryId : undefined} className="group flex min-h-10 w-full items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="text-[13px] font-medium">{title}</span>
          <span id={summaryId} className="readout ml-auto min-w-0 truncate text-right text-[11px] text-muted-foreground">{summary}</span>
          <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
      </h4>
      <CollapsibleContent forceMount className="pt-1 pb-2 data-[state=closed]:hidden">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function Hint({ children, className, role, id }: { children?: ReactNode; className?: string; role?: string; id?: string }) {
  return (
    <p id={id} role={role} className={cn('mt-0.5 mb-3 text-xs leading-relaxed text-pretty text-muted-foreground empty:hidden', className)}>
      {children}
    </p>
  );
}

type SliderFieldProps = {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  accessory?: ReactNode;
  ticks?: number;
  hint?: ReactNode;
  onChange: (v: number) => void;
};

/** Label and readout on one line, the dial below, an optional note under it. */
export function SliderField({ label, value, display, min, max, step, ticks, hint, accessory, onChange }: SliderFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="mb-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span id={id} className="text-[13px]">
          {label}
        </span>
        <span className="flex items-center gap-1"><output className="readout font-medium text-primary">{display}</output>{accessory}</span>
      </div>
      <Slider className="mt-0.5" aria-labelledby={id} aria-describedby={hintId} aria-valuetext={display} value={[value]} min={min} max={max} step={step} ticks={ticks} onValueChange={([v]) => onChange(v)} />
      {hint && <Hint id={hintId} className="mt-1">{hint}</Hint>}
    </div>
  );
}

export function KeyGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mt-3 grid grid-cols-2 gap-1.5', className)}>{children}</div>;
}

export function Key({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <ToggleKey pressed={on} onPressedChange={onChange}>
      {label}
    </ToggleKey>
  );
}

/** A small mono caption that names a group of controls inside a section. */
export function Caption({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('micro mb-2', className)}>{children}</div>;
}
