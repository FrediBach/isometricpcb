/** The steps a drawing goes through, in order, as reported by the worker. */
export const STAGES = ['layout', 'board', 'parts', 'light', 'lines', 'plan'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  layout: 'Laying out the board',
  board: 'Etching the copper',
  parts: 'Placing parts',
  light: 'Working out light and shade',
  lines: 'Inking the lines',
  plan: 'Planning the pen path',
};

/** Progress inside a step: a count, and an optional note on what is happening. */
export type StageProgress = { stage: Stage; done?: number; total?: number; note?: string };
