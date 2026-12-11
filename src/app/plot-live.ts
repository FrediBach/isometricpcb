import { useSyncExternalStore } from 'react';
import type { PlotterSetup } from '../gcode';
import type { Job } from './use-plotter';

/**
 * A pen plotting right now, for the rehearsal layer to follow on the sheet: the job, which of
 * its pens is running and which are done, each stroke's first line in the stream, how many
 * lines GRBL has taken, and where the pen is (work mm, as GRBL reports it). The plot dialog
 * writes it; it is null while no pen is plotting.
 */
export type PlotLive = {
  job: Job;
  active: number;
  plotted: boolean[];
  starts: number[];
  taken: number;
  pos: [number, number, number] | null;
  setup: PlotterSetup;
  /** Drawing speed, mm/s. */
  speed: number;
};

let live: PlotLive | null = null;
const listeners = new Set<() => void>();

export function setPlotLive(next: PlotLive | null): void {
  if (next === live) return;
  live = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const usePlotLive = () => useSyncExternalStore(subscribe, () => live);
