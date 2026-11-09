/**
 * The loudness the studio's preview measured for the mix of the whole video, as the project file
 * keeps it and an export job carries it: `key` names the mix it was measured for (a hash of the
 * plan the export would mix and of the files the plan plays from), `lufs` is its integrated
 * loudness (null for silence) and `peak` its sample peak. An export of the whole video whose mix
 * has the same key takes the measure from here and does not measure its mix again.
 */

import { firstProblem, number, object, pattern } from '../field-checks.ts';

export interface ExportLoudness {
  readonly key: string;
  readonly lufs: number | null;
  readonly peak: number;
}

/** The loudest and quietest a measured mix can be, LUFS (the gated measure is above -70), and the largest peak. */
const LUFS = { min: -200, max: 100 } as const;
const PEAK = { min: 0, max: 1e6 } as const;

/** Throws what is wrong with `value` as a measured loudness (`path` names it). */
export function checkExportLoudness(value: unknown, path: string): void {
  const fields = object(value, path, ['key', 'lufs', 'peak']);
  pattern(fields.key, `${path}.key`, /^[0-9a-f]{64}$/, '64 hex digits');
  if (fields.lufs !== null) number(fields.lufs, `${path}.lufs`, LUFS.min, LUFS.max);
  number(fields.peak, `${path}.peak`, PEAK.min, PEAK.max);
}

/** `value` as a measured loudness, or null when it is not one (a project file made by hand, or damaged). */
export function readExportLoudness(value: unknown): ExportLoudness | null {
  if (firstProblem(() => checkExportLoudness(value, 'loudness')) !== null) return null;
  return value as ExportLoudness;
}
