/**
 * The measuring mode of an export (the environment variable `ORD_EXPORT_PROFILE=1`): the render
 * window and the main process each record how long every step of every frame took, and the main
 * process writes a summary and a per-frame table when the export is done. Only plain numbers
 * are kept here; the formatting is pure so that it is tested without an export.
 */

/** Most frames one side of a profile may hold (the render window's report is checked against it). */
export const MAX_PROFILE_FRAMES = 2_000_000;
/** Most steps (series) and counters one side may hold. */
export const MAX_PROFILE_ENTRIES = 32;

/**
 * What one side of the export recorded: the time of each step in milliseconds, by frame (index
 * 0 is the video's first frame; a step that did not run for a frame is 0),
 * and counters that are exact (frames, bytes, the most frames on their way at once, …).
 */
export interface ProfileSide {
  series: Readonly<Record<string, readonly number[]>>;
  counters: Readonly<Record<string, number>>;
}

export interface StepSummary {
  count: number;
  mean: number;
  p50: number;
  p95: number;
  max: number;
}

/** The value below which `share` (0..1) of the sorted values lie (nearest rank). */
function percentile(sorted: readonly number[], share: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil(share * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))] ?? 0;
}

/** Count, mean, median, 95th percentile and maximum of `values`. */
export function summarizeSteps(values: readonly number[]): StepSummary {
  if (values.length === 0) return { count: 0, mean: 0, p50: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  let sum = 0;
  for (const value of values) sum += value;
  return {
    count: values.length,
    mean: sum / values.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

const fixed = (value: number, digits = 2): string => value.toFixed(digits);

function sideLines(title: string, side: ProfileSide): string[] {
  const lines = [title];
  const names = Object.keys(side.series);
  const width = Math.max(8, ...names.map((name) => name.length));
  lines.push(
    `  ${'step'.padEnd(width)}  ${['mean', 'p50', 'p95', 'max'].map((h) => h.padStart(9)).join('')}  (ms per frame)`,
  );
  for (const name of names) {
    const summary = summarizeSteps(side.series[name] ?? []);
    lines.push(
      `  ${name.padEnd(width)}  ${[summary.mean, summary.p50, summary.p95, summary.max]
        .map((value) => fixed(value, 3).padStart(9))
        .join('')}`,
    );
  }
  for (const [name, value] of Object.entries(side.counters)) {
    lines.push(`  ${name}: ${Number.isInteger(value) ? value : fixed(value, 3)}`);
  }
  return lines;
}

/** The summary of a profile as text: a table per side, then the counters. */
export function profileSummaryText(sides: {
  render: ProfileSide | null;
  main: ProfileSide | null;
}): string {
  const lines = ['Export profile'];
  if (sides.render) lines.push(...sideLines('Render window', sides.render));
  else lines.push('Render window: no report.');
  if (sides.main) {
    lines.push(...sideLines('Main process (one entry per write call, not per frame)', sides.main));
  } else lines.push('Main process: no report.');
  return `${lines.join('\n')}\n`;
}

/**
 * The per-frame table as CSV: a row per frame, a column per series (`render.<step>` then
 * `main.<step>_by_call`, whose rows are write calls); a frame a series has no value for is left empty.
 */
export function profileCsv(sides: {
  render: ProfileSide | null;
  main: ProfileSide | null;
}): string {
  const columns: Array<[string, readonly number[]]> = [];
  for (const [prefix, side] of [
    ['render', sides.render],
    ['main', sides.main],
  ] as const) {
    if (!side) continue;
    for (const [name, values] of Object.entries(side.series)) {
      // The main process's series have an entry per write call; a call carries one frame, but
      // the name says what the index is.
      columns.push([prefix === 'main' ? `main.${name}_by_call` : `${prefix}.${name}`, values]);
    }
  }
  const rows = Math.max(0, ...columns.map(([, values]) => values.length));
  const lines = [['frame', ...columns.map(([name]) => name)].join(',')];
  for (let frame = 0; frame < rows; frame++) {
    const cells = columns.map(([, values]) => {
      const value = values[frame];
      return value === undefined ? '' : fixed(value, 3);
    });
    lines.push([String(frame), ...cells].join(','));
  }
  return `${lines.join('\n')}\n`;
}
