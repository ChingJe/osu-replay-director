import { localDateToken, replayAccuracy } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import { formatReplayDate, playerLabel, shownMods } from '../library/replay-model.ts';
import { formatAccuracyPercent } from './score-parts.ts';

export type NamedReplay = Pick<
  ReplayInfo,
  'playerName' | 'mods' | 'client' | 'counts' | 'accuracy' | 'timestamp'
>;

/** `2026-11-08 21:40`, in this computer's time. */
function playedAt(timestamp: number): string {
  const date = new Date(timestamp);
  const two = (part: number) => String(part).padStart(2, '0');
  return `${localDateToken(timestamp)} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

const same = (texts: readonly string[]): boolean => new Set(texts).size < texts.length;

/**
 * The names that tell the replays of one video apart: `Player · HDHR`; where those are the same,
 * each with its accuracy; where that is the same too, each with when it was played instead.
 */
export function replayNames(replays: readonly NamedReplay[]): string[] {
  const names = replays.map(
    (replay) => `${playerLabel(replay)} · ${shownMods(replay.mods).join('')}`,
  );
  if (!same(names)) return names;
  const accuracies = replays.map((replay) =>
    formatAccuracyPercent(replayAccuracy(replay), replay.client),
  );
  const told = same(accuracies) ? replays.map(({ timestamp }) => playedAt(timestamp)) : accuracies;
  return names.map((name, index) => `${name} · ${told[index]!}`);
}

/** The players of the replays of one video, each as {@link replayNames} has it where two are the same. */
export function playerNames(replays: readonly NamedReplay[]): string[] {
  const names = replays.map(playerLabel);
  return same(names) ? replayNames(replays) : names;
}

/** `The replay of Player (HDHR, 2026-11-08)`, as a message begins that is about one replay. */
export function replayInWords(
  replay: Pick<NamedReplay, 'playerName' | 'mods' | 'timestamp'>,
): string {
  const mods = shownMods(replay.mods).join('');
  return `The replay of ${playerLabel(replay)} (${mods}, ${formatReplayDate(replay.timestamp)})`;
}
