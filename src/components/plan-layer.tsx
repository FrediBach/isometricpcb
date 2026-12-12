import { useId, useMemo } from 'react';
import { ZONE_INFO, ZONES } from '../board';
import type { BoardPlan, PlanView } from '../worker';
import { ZONE_COLOURS } from './zone-colours';

/** The plan as a picture, one pixel a cell, top row the board's far edge. */
function planImage(plan: BoardPlan): string {
  const canvas = document.createElement('canvas');
  canvas.width = plan.W;
  canvas.height = plan.H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(plan.W, plan.H);
  const rgb = ZONE_COLOURS.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  for (let j = 0; j < plan.H; j++)
    for (let i = 0; i < plan.W; i++) {
      const c = rgb[plan.zone[j * plan.W + i]];
      const o = ((plan.H - 1 - j) * plan.W + i) * 4;
      img.data.set([c[0], c[1], c[2], 255], o);
    }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

/** The SVG matrix that lays a unit square on a plan's corners on the sheet. */
function cornerMatrix({ corners: [a, b, , d] }: BoardPlan): string {
  return [b[0] - a[0], b[1] - a[1], d[0] - a[0], d[1] - a[1], a[0], a[1]].map((v) => Number(v.toFixed(3))).join(' ');
}

/** One board's plan as an image on the sheet. */
function PlanImage({ plan }: { plan: BoardPlan }) {
  const url = useMemo(() => planImage(plan), [plan]);
  return <image href={url} width={1} height={1} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} transform={`matrix(${cornerMatrix(plan)})`} />;
}

/** A deck's plan at its height, clipped to its outline, over what it covers. */
function DeckPlan({ plan }: { plan: BoardPlan & { outline: string } }) {
  // React's ids carry characters a url(#…) reference can trip on.
  const id = `deck-plan-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <>
      <clipPath id={id} clipPathUnits="userSpaceOnUse">
        <path d={plan.outline} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <PlanImage plan={plan} />
      </g>
      <path d={plan.outline} fill="none" stroke="currentColor" strokeWidth={0.35} />
    </>
  );
}

/** The board's blocks multiplied into the drawing, so the ink still shows through; each deck's over the ground it covers. */
export function PlanLayer({ plan, sheet }: { plan: PlanView; sheet: [number, number] }) {
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full mix-blend-multiply" viewBox={`0 0 ${sheet[0]} ${sheet[1]}`}>
      <PlanImage plan={plan} />
      {plan.circuits && <path d={plan.circuits.paths} fill="none" stroke="currentColor" strokeWidth={0.55} />}
      {plan.decks?.map((d, i) => <DeckPlan key={i} plan={d} />)}
    </svg>
  );
}

/** A dark card at the stage's lower left: each block's colour, name and share of the board. */
export function PlanLegend({ plan }: { plan: PlanView }) {
  return (
    <div className="dark absolute bottom-4 left-4 w-[232px] rounded-md border border-black/40 bg-background/95 px-3.5 py-3 text-foreground shadow-lg">
      <div className="micro mb-2">Blocks</div>
      <ul className="m-0 list-none p-0">
        {ZONES.map((z, i) => (
          <li key={z} className="flex items-center gap-2 py-[3px] text-[12.5px]" title={ZONE_INFO[z].holds}>
            <span aria-hidden className="size-2.5 shrink-0 rounded-[1px]" style={{ background: ZONE_COLOURS[i] }} />
            <span className="flex-1">{ZONE_INFO[z].name}</span>
            <span className="readout text-[11px] text-muted-foreground">{Math.round(plan.shares[z] * 100)}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t pt-2 text-xs">Parts · {plan.sizes[0]} small · {plan.sizes[1]} medium · {plan.sizes[2]} large</p>
      <p className="mt-1 text-xs">Visible trace ink · {(plan.traceMm / 1000).toFixed(2)} m</p>
      <p className="mt-1 text-xs">Longest top-side run · {Math.round(plan.longestTraceMm)} mm on board</p>
      {plan.circuits && <p className="mt-2 border-t pt-2 text-xs">{plan.circuits.groups} connected groups · {plan.circuits.connections} pad connections · {plan.circuits.changes} via pairs</p>}
    </div>
  );
}
