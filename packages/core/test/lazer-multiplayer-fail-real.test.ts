/**
 * Failed osu!lazer plays: the multiplayer ones went on to the end of the beatmap (their header
 * counts every judgement, and the engine must judge them all, marked failed); the single-player
 * ones stopped (their header holds what was judged by then, and the engine stops where it
 * failed). The replays, beatmaps and what their headers say are local data
 * (`multiplayer-fail/manifest.json`).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createRules, parseOsr, replayRulesOptions } from '../src/index.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { playReplay } from '../../../test-support/replay-verification.ts';

interface FailedPlay {
  readonly replayFile: string;
  readonly beatmapFile: string;
  readonly statistics: Readonly<Record<'great' | 'ok' | 'meh' | 'miss', number>>;
  readonly judged: number;
  readonly judgeable: number;
  readonly continued: boolean;
}

/** Plays every failed play of the manifest. */
function load() {
  const manifestFile = localPath(LOCAL_FILES.multiplayerFailManifest);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as { replays: FailedPlay[] };
  const folder = path.dirname(manifestFile);
  return manifest.replays.map((entry, index) => {
    const replay = parseOsr(readFileSync(path.join(folder, entry.replayFile)));
    const text = readFileSync(path.join(folder, entry.beatmapFile), 'utf8');
    return { entry, index, replay, outcome: playReplay(replay, text) };
  });
}

describeWithLocalData(
  'failed lazer plays (local data)',
  [LOCAL_FILES.multiplayerFailManifest],
  () => {
    // Read when a test first needs them: a skipped suite is still collected.
    let cached: ReturnType<typeof load> | null = null;
    const played = () => (cached ??= load());

    it('has both kinds of failed plays', () => {
      expect(played().filter(({ entry }) => entry.continued).length).toBeGreaterThan(3);
      expect(played().filter(({ entry }) => !entry.continued).length).toBeGreaterThan(1);
    });

    it('goes on after failing when the header counts every judgement', () => {
      for (const { entry, index, replay, outcome } of played().filter(
        ({ entry }) => entry.continued,
      )) {
        // Problems name the entry by its index: the files hold player names.
        const name = `play ${index}`;
        expect(entry.judged, name).toBe(entry.judgeable);
        const rules = createRules(replayRulesOptions(replay));
        expect(rules.failEndsPlay, name).toBe(false);
        const types = outcome.events.map((event) => event.type);
        expect(
          types.filter((type) => type === 'markedFailed'),
          name,
        ).toHaveLength(1);
        expect(types, name).not.toContain('failed');
        expect(types, name).toContain('completed');
        expect(outcome.failed, name).toBe(false);
        // Every object is judged, and the misses are the header's (hits near a hit window's
        // edge can go either way: the replay's times are rounded to the millisecond).
        const { got } = outcome;
        const total = (got.great ?? 0) + (got.ok ?? 0) + (got.meh ?? 0) + (got.miss ?? 0);
        expect(total, name).toBe(entry.judged);
        expect(got.miss ?? 0, name).toBe(entry.statistics.miss);
      }
    });

    it('stops where it failed when the header counts what was judged by then', () => {
      for (const { entry, index, replay, outcome } of played().filter(
        ({ entry }) => !entry.continued,
      )) {
        const name = `play ${index}`;
        expect(entry.judged, name).toBeLessThan(entry.judgeable);
        expect(createRules(replayRulesOptions(replay)).failEndsPlay, name).toBe(true);
        const types = outcome.events.map((event) => event.type);
        expect(types, name).toContain('failed');
        expect(types, name).not.toContain('markedFailed');
        expect(outcome.failed, name).toBe(true);
      }
    });
  },
);
