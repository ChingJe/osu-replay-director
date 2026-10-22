/**
 * Digests of the events the engine produces for real replays: a safety net for refactoring the
 * rules without changing what they do. Each replay of a set is played on its beatmap by the
 * rules of its client (`playReplay`), and its events are hashed with every number written
 * exactly and the keys of every object sorted, so the digest changes with any change of
 * behaviour but not with the order fields happen to be written in.
 *
 * The digests depend on the replays, so they are kept with them in the local data folder (see
 * `LOCAL_FILES.judgementDigests`), never in this repository. They are grouped by replay set and
 * by client, so another client's replays can be added without touching the others.
 */

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseOsr, unsupportedMods } from '../packages/core/src/index.ts';
import type { GameEvent, RulesClient } from '../packages/core/src/index.ts';
import { playReplay } from './replay-verification.ts';

/** Raised when the way digests are computed changes, which makes stored ones useless. */
export const JUDGEMENT_DIGEST_FORMAT = 2;

/** The events that judge: results, slider points and ends, combo breaks, failing, the end. */
const JUDGING_EVENTS: ReadonlySet<GameEvent['type']> = new Set([
  'judgement',
  'sliderPoint',
  'sliderEnd',
  'comboBreak',
  'failed',
  'completed',
]);

/** One replay's digests. */
export interface ReplayDigest {
  /** How many events the engine produced. */
  readonly events: number;
  /** SHA-256 of the judging events (see `JUDGING_EVENTS`) and the final values. */
  readonly judgements: string;
  /** SHA-256 of every event (tracking, shakes and spins included) and the final values. */
  readonly all: string;
}

/** The digests of one replay set for one client, by the replay's path in the set. */
export type SetDigests = Record<string, ReplayDigest>;

/** The file of stored digests: `sets.<set>.<client>`. */
export interface JudgementDigestFile {
  readonly format: number;
  readonly sets: Record<string, Partial<Record<RulesClient, SetDigests>>>;
}

/**
 * JSON with the keys of every object sorted, and every number written so that it reads back as
 * the same number: as JavaScript writes it, which round-trips, with -0, NaN and the infinities
 * (which JSON cannot hold) written as such.
 */
function canonical(value: unknown): string {
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function hashLines(lines: readonly string[]): string {
  const hash = createHash('sha256');
  for (const line of lines) hash.update(`${line}\n`);
  return hash.digest('hex');
}

/** The `.osr` files under `dir` (recursively), as paths relative to it, sorted. */
function replayFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        (entry.isFile() || entry.isSymbolicLink()) && entry.name.toLowerCase().endsWith('.osr'),
    )
    .map((entry) =>
      // With `/` on every system, so the stored keys are the same on Windows.
      path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .sort();
}

/**
 * The digests of every replay under `replayDir` that `client` recorded, whose mods its rules
 * support and whose beatmap `beatmaps` has (by MD5).
 */
export function digestReplaySet(
  replayDir: string,
  beatmaps: ReadonlyMap<string, string>,
  client: RulesClient,
): SetDigests {
  const digests: SetDigests = {};
  for (const file of replayFiles(replayDir)) {
    const replay = parseOsr(readFileSync(path.join(replayDir, ...file.split('/'))));
    if (replay.client !== client || unsupportedMods(replay.mods, client).length > 0) continue;
    const beatmapPath = replay.beatmapMd5 ? beatmaps.get(replay.beatmapMd5) : undefined;
    if (!beatmapPath) continue;
    const played = playReplay(replay, readFileSync(beatmapPath, 'utf8'));
    const lines = played.events.map(canonical);
    const judging = played.events.filter((event) => JUDGING_EVENTS.has(event.type)).map(canonical);
    const totals = canonical({ failed: played.failed, ...played.got });
    digests[file] = {
      events: played.events.length,
      judgements: hashLines([...judging, totals]),
      all: hashLines([...lines, totals]),
    };
  }
  return digests;
}

/** What differs between stored and current digests, for a readable failure. */
export interface DigestDifferences {
  /** Replays digested now but not stored, and the other way round. */
  readonly added: string[];
  readonly removed: string[];
  /** Replays whose judging events (and so all events) changed. */
  readonly judgementsChanged: string[];
  /** Replays whose judging events are the same but other events changed. */
  readonly otherEventsChanged: string[];
}

export function compareDigests(stored: SetDigests, current: SetDigests): DigestDifferences {
  const differences: DigestDifferences = {
    added: [],
    removed: [],
    judgementsChanged: [],
    otherEventsChanged: [],
  };
  for (const file of Object.keys(current)) {
    const before = stored[file];
    const now = current[file]!;
    if (!before) differences.added.push(file);
    else if (before.judgements !== now.judgements) differences.judgementsChanged.push(file);
    else if (before.all !== now.all || before.events !== now.events) {
      differences.otherEventsChanged.push(file);
    }
  }
  for (const file of Object.keys(stored)) {
    if (!(file in current)) differences.removed.push(file);
  }
  return differences;
}
