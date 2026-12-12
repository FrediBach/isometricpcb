import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[min(540px,calc(100vw-32px))] gap-0 overflow-hidden rounded-lg border border-input bg-background p-0 ring-0 sm:max-w-[540px]">
        <DialogHeader className="flex-row items-center gap-3 border-b border-input bg-card px-6 py-4 text-left">
          <img src="/logo.svg" alt="" width={36} height={36} />
          <div>
            <DialogTitle className="text-lg leading-tight font-semibold tracking-[-0.02em]">Floating Input</DialogTitle>
            <DialogDescription className="micro mt-1 text-[10.5px] text-muted-foreground">About this tool</DialogDescription>
          </div>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-6 pt-5 pb-5 text-sm leading-relaxed text-pretty">
          <p className="m-0 text-[15px] leading-normal">
            Floating Input turns any picture into a circuit board drawn in isometric 3D as clean linework for pen plotters. Choose an image, and download an SVG with one layer per pen, ready
            for an AxiDraw, Inkscape or vpype.
          </p>
          <p className="m-0 text-muted-foreground">
            The board doesn't work, but it is laid out by the rules real boards follow: functional blocks, parts on a grid and turned by quarter turns, decoupling capacitors beside
            their chips, connectors on the edges, traces at 45° keeping clear of each other, ground pour round it all, and a silkscreen that names every part. Its blocks, how full they
            are and where the copper runs follow the picture's light, texture and lines, so that from a step away the board looks like it.
          </p>
          <p className="m-0 text-muted-foreground">Hidden lines are removed before you download, so nothing is drawn twice and nothing shows through a part. A seed makes the same settings give the same board.</p>
        </div>
        <div className="border-t px-6 py-3 text-xs text-muted-foreground">
          <p className="readout m-0 text-[11px]">
            © {new Date().getFullYear()}{' '}
            <a className="underline decoration-input underline-offset-2 hover:text-foreground" href="https://fredibach.com" target="_blank" rel="noopener">
              Fredi Bach
            </a>
            . Built from Isometric Town's drawing engine.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
