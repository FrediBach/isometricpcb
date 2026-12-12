import { useRef, type ReactNode } from 'react';
import { PanelsTopLeftIcon, SlidersHorizontalIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The settings and preview, with shortcuts between them when they stack on a narrow screen. */
export function Workspace({ full, sidebar, children }: { full: boolean; sidebar: ReactNode; children: ReactNode }) {
  const settingsPanel = useRef<HTMLElement>(null);
  const previewPanel = useRef<HTMLElement>(null);
  const lastSetting = useRef<HTMLElement>(null);

  function jumpTo(panel: 'settings' | 'preview'): void {
    const control = panel === 'settings' && lastSetting.current?.getClientRects().length ? lastSetting.current : null;
    const target = control ?? (panel === 'settings' ? settingsPanel.current : previewPanel.current);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: control ? 'center' : 'start' });
  }

  return (
    <div className={cn('grid h-screen', full ? 'grid-cols-1' : 'grid-cols-[380px_1fr] max-[900px]:h-auto max-[900px]:grid-cols-1')}>
      {!full && (
        <nav aria-label="Jump to workspace area" className="sticky top-0 z-20 hidden h-11 items-stretch justify-center gap-3 border-b border-border bg-card text-[13px] font-medium text-foreground max-[900px]:flex">
          <button type="button" aria-controls="drawing-settings" onClick={() => jumpTo('settings')} className="flex items-center gap-2 rounded-sm px-3 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <SlidersHorizontalIcon aria-hidden className="size-4" /> Settings
          </button>
          <button type="button" aria-controls="drawing-preview" onClick={() => jumpTo('preview')} className="flex items-center gap-2 rounded-sm px-3 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <PanelsTopLeftIcon aria-hidden className="size-4" /> Preview
          </button>
        </nav>
      )}
      <aside ref={settingsPanel} id="drawing-settings" aria-label="Drawing settings" tabIndex={-1} hidden={full}
        onFocusCapture={(e) => {
          if (e.currentTarget !== e.target && e.currentTarget.contains(e.target)) lastSetting.current = e.target;
        }}
        className="relative min-w-0 overflow-y-auto border-r border-stage/25 bg-background px-5 pb-10 outline-none max-[900px]:scroll-mt-11 max-[900px]:overflow-visible max-[900px]:border-r-0 max-[900px]:border-b max-[900px]:px-4 max-[900px]:pb-4 max-[900px]:[&_:focus]:scroll-mt-12">
        {sidebar}
      </aside>
      <main ref={previewPanel} id="drawing-preview" aria-label="Drawing preview" tabIndex={-1} className={cn('@container grid min-h-0 min-w-0 grid-cols-1 bg-stage outline-none', full ? 'grid-rows-[auto_1fr]' : 'grid-rows-[auto_1fr_auto] max-[900px]:scroll-mt-11 max-[900px]:grid-rows-[auto_min(70vh,115vw)_auto] max-[900px]:[&_:focus]:scroll-mt-12')}>
        {children}
      </main>
    </div>
  );
}
