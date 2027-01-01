/**
 * The score out of a million of real replays, against what records it independently: a lazer
 * replay's own header, and the total the osu! website gives a stable score.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { playReplay } from '../../../test-support/replay-verification.ts';
import { standardisedScores } from '../src/hud/standardised-score.ts';
import { parseOsr, replayRulesOptions } from '../src/index.ts';
import { RELEASE_2026_620, lazerRelease } from '../src/rules/lazer/releases.ts';

/** What the replay set's manifest says of a score, as the osu! API reported it. */
interface ManifestEntry {
  readonly replayFile: string;
  readonly beatmapMd5: string;
  readonly totalScore: number;
}

interface Played {
  readonly client: 'stable' | 'lazer';
  /** The judgements and max combo are the replay's own: a difference is not the engine's. */
  readonly reproduced: boolean;
  /** Its release scored with today’s mod multipliers, so its header has them. */
  readonly newest: boolean;
  readonly ours: number;
  readonly header: number;
  readonly site: number;
  /** Without a miss, 100 or 50 that stable counted. */
  readonly allGreat: boolean;
  /** The longest combo the beatmap allows. */
  readonly fullCombo: boolean;
  readonly spinners: boolean;
}

function playSet(): Played[] {
  const manifestPath = localPath(LOCAL_FILES.replaySetManifest);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    replays: (ManifestEntry & { legacyPerfect?: boolean; isPerfectCombo?: boolean })[];
  };
  const maps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
  return manifest.replays.flatMap((entry): Played[] => {
    const map = maps.get(entry.beatmapMd5);
    if (map === undefined) return [];
    const replay = parseOsr(readFileSync(path.join(path.dirname(manifestPath), entry.replayFile)));
    const { rules, beatmap, events, got } = playReplay(replay, readFileSync(map, 'utf8'));
    const { client } = replay;
    const options = replayRulesOptions(replay);
    const recorded: Record<string, number> = replay.lazer
      ? { ...replay.lazer.statistics }
      : {
          n300: replay.counts.n300,
          n100: replay.counts.n100,
          n50: replay.counts.n50,
          miss: replay.counts.miss,
        };
    const { n100, n50, miss } = replay.counts;
    return [
      {
        client,
        reproduced:
          Object.entries(recorded).every(([key, value]) => (got[key] ?? 0) === value) &&
          got.maxCombo === replay.maxCombo,
        ours: standardisedScores({ rules, beatmap, events }).at(-1)?.value ?? 0,
        newest:
          (lazerRelease(options, options.replayVersion) ?? RELEASE_2026_620) >= RELEASE_2026_620,
        header: replay.score,
        site: entry.totalScore,
        allGreat: n100 + n50 + miss === 0,
        fullCombo: (entry.legacyPerfect ?? entry.isPerfectCombo) === true,
        spinners: beatmap.hitObjects.some((object) => object.kind === 'spinner'),
      },
    ];
  });
}

/** How far apart the two are over `plays`: how many, how many equal, the median and the largest. */
function apart(plays: readonly Played[]): string {
  const sorted = plays.map((play) => Math.abs(play.ours - play.site)).sort((a, b) => a - b);
  const equal = sorted.filter((difference) => difference === 0).length;
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return `${sorted.length} plays, ${equal} equal, median ${median}, largest ${sorted.at(-1) ?? 0}`;
}

describeWithLocalData(
  'the score out of a million of real replays',
  [LOCAL_FILES.replaySetManifest, LOCAL_FILES.osuPaths],
  () => {
    let plays: Played[] = [];
    beforeAll(() => {
      plays = playSet().filter((play) => play.reproduced);
    }, 600_000);

    it('is the total in the header of a lazer replay of a release with today’s multipliers', () => {
      const newest = plays.filter((play) => play.client === 'lazer' && play.newest);
      expect(newest.length).toBeGreaterThan(0);
      expect(newest.filter((play) => play.ours !== play.header)).toEqual([]);
    });

    // The website has put its older totals on today's multipliers. Not always to the point: a
    // total it was given without its value before the multiplier can only be divided back out of
    // a rounded one.
    it('is within a few points of the website’s total for every lazer replay', () => {
      const lazer = plays.filter((play) => play.client === 'lazer');
      console.info(`lazer: ${apart(lazer)}`);
      expect(lazer.filter((play) => !play.newest).length).toBeGreaterThan(0);
      expect(Math.max(...lazer.map((play) => Math.abs(play.ours - play.site)))).toBeLessThanOrEqual(
        3,
      );
    });

    it('is the website’s total for a stable SS on a beatmap without a spinner', () => {
      const exact = plays.filter(
        (play) => play.client === 'stable' && play.allGreat && play.fullCombo && !play.spinners,
      );
      expect(exact.length).toBeGreaterThan(0);
      expect(exact.map((play) => play.ours)).toEqual(exact.map((play) => play.site));
    });

    // The website has only the counts and the legacy total of a stable score. From them it
    // estimates the spinner bonus and, of a play that is not an SS, the combo, and its accuracy
    // is of the 300s, 100s, 50s and misses alone, where ours also counts every slider tick and
    // end: its totals are close to ours, not equal.
    it('is near the website’s total for the other stable plays', () => {
      const stable = plays.filter((play) => play.client === 'stable');
      const groups = {
        'SS with a spinner': stable.filter(
          (play) => play.fullCombo && play.allGreat && play.spinners,
        ),
        'full combo with 100s or 50s': stable.filter((play) => play.fullCombo && !play.allGreat),
        'combo broken': stable.filter((play) => !play.fullCombo),
      };
      for (const [name, group] of Object.entries(groups)) console.info(`${name}: ${apart(group)}`);
      const furthest = (group: readonly Played[]): number =>
        Math.max(...group.map((play) => Math.abs(play.ours - play.site)));
      expect(furthest(groups['SS with a spinner'])).toBeLessThan(1_000);
      expect(furthest(groups['full combo with 100s or 50s'])).toBeLessThan(10_000);
      expect(furthest(groups['combo broken'])).toBeLessThan(25_000);
    });
  },
);
