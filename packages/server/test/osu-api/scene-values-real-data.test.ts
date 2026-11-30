/**
 * The values of a scene's pack read from a real profile and a real list of best scores of the
 * website (the recorded answers in `api-fixtures/`, mapped as the client maps them), laid in a
 * made-up play. Every expectation is read from the recorded JSON by this test, not from the
 * functions it checks. No name or id of a player is written here: the answers are picked by the
 * step the manifest gives them.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeMods, sceneValues } from '@ord/core';
import type { Item, OsuScore, OsuUser, SceneData } from '@ord/core';
import { beforeAll, expect, it } from 'vitest';
import {
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
} from '../../../../test-support/local-data.ts';
import { sampleSceneData } from '../../../../test-support/scene-data.ts';
import { mapScore, mapUser } from '../../src/osu-api/mapping.ts';

interface Manifest {
  requests: { file: string; step: string }[];
}

/** The parts of a recorded profile this test reads. */
interface RawUser {
  country_code: string;
  badges: unknown[];
  monthly_playcounts: { start_date: string; count: number }[];
  statistics: {
    global_rank: number;
    country_rank: number;
    pp: number;
    play_count: number;
    play_time: number;
    hit_accuracy: number;
  };
}

/** The parts of a recorded best score this test reads. */
interface RawScore {
  pp: number | null;
  max_combo: number;
  rank: string;
  accuracy: number;
  mods: { acronym: string }[];
}

describeWithLocalData(
  'the values of a scene read from a recorded profile and best scores',
  [LOCAL_FILES.apiFixturesManifest],
  () => {
    let rawUser: RawUser;
    let rawBest: RawScore[];
    let user: OsuUser;
    let best: OsuScore[];
    let data: SceneData;
    let values: Map<string, unknown>;

    beforeAll(() => {
      const manifestFile = localPath(LOCAL_FILES.apiFixturesManifest);
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
      const read = (step: string): unknown => {
        const entry = manifest.requests.find((request) => request.step === step);
        if (entry === undefined) throw new Error(`The recording has no ${step}`);
        return JSON.parse(readFileSync(path.join(path.dirname(manifestFile), entry.file), 'utf8'));
      };
      rawUser = read('userByName') as RawUser;
      rawBest = read('userBest') as RawScore[];
      user = mapUser(rawUser, 0);
      best = rawBest.map((score) => mapScore(score));
      data = sampleSceneData({ online: true, failed: false });
      data.player.online = user;
      data.online = {
        ...data.online!,
        topPlays: best,
        // This play takes the place its pp gives it among the real scores.
        topPlayIndex: best.filter((score) => (score.pp ?? 0) > data.play.pp!).length,
      };
      values = sceneValues(data);
    });

    const list = (name: string): readonly Item[] => values.get(name) as readonly Item[];

    it('gives the plays per month of the profile, month by month', () => {
      const raw = rawUser.monthly_playcounts;
      const months = list('player.monthlyPlays');
      expect(months).toHaveLength(raw.length);
      const counts = [...raw]
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
        .map((month) => month.count);
      expect(months.map((month) => month.count)).toEqual(counts);
      const peak = Math.max(...counts);
      const peaks = months.filter((month) => month.peak === true);
      expect(peaks).toHaveLength(1);
      expect(peaks[0]!.count).toBe(peak);
      // Every month is as high as its share of the top of the axis, which is above the peak.
      const top = (peak as number) / (peaks[0]!.y as number);
      expect(top).toBeGreaterThanOrEqual(peak);
      for (const month of months) {
        expect(month.y as number).toBeCloseTo((month.count as number) / top, 12);
        expect(month.y as number).toBeGreaterThanOrEqual(0);
        expect(month.y as number).toBeLessThanOrEqual(1);
      }
      const ticks = list('player.monthlyPlays.ticks');
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks[ticks.length - 1]!.y).toBe(1);
    });

    it('gives the numbers of the profile as the website reports them', () => {
      const { statistics } = rawUser;
      expect(values.get('player.globalRank')).toBe(statistics.global_rank);
      expect(values.get('player.countryRank')).toBe(statistics.country_rank);
      expect(values.get('player.pp')).toBe(statistics.pp);
      expect(values.get('player.playCount')).toBe(statistics.play_count);
      expect(values.get('player.playTime')).toBe(statistics.play_time);
      expect(values.get('player.accuracy')).toBeCloseTo(statistics.hit_accuracy / 100, 12);
      expect(values.get('player.country')).toBe(rawUser.country_code);
      expect(values.get('player.badges')).toBe(String(rawUser.badges.length));
      expect(values.get('player.name')).toBe('Sample Player');
    });

    it('gives the best scores as the website lists them, with this play among them', () => {
      const rows = list('online.topPlays');
      const index = data.online!.topPlayIndex!;
      expect(rows).toHaveLength(rawBest.length + 1);
      const scores = rows.filter((row) => row.live === false);
      expect(scores).toHaveLength(rawBest.length);
      scores.forEach((row, at) => {
        const raw = rawBest[at]!;
        expect(row.at).toBe(at);
        expect(row.pp).toBe(raw.pp ?? null);
        expect(row['combo.max']).toBe(raw.max_combo);
        // The website's letter: XH and X are SS, SH and S are S.
        const letter =
          ({ XH: 'SS', X: 'SS', SH: 'S', S: 'S' } as Record<string, string>)[raw.rank] ?? raw.rank;
        expect(row.grade).toBe(letter);
        const accuracy = Number(String(row['accuracy.text']).slice(0, -1));
        expect(Math.abs(accuracy - raw.accuracy * 100)).toBeLessThan(0.0101);
        expect(row.rank).toBe(at + 1 + (at >= index ? 1 : 0));
      });
      const live = rows.filter((row) => row.live === true);
      expect(live).toHaveLength(1);
      expect(live[0]!.rank).toBe(index + 1);
      // The ranks of all the rows are the numbers 1 to n, each once.
      expect(rows.map((row) => row.rank as number).sort((a, b) => a - b)).toEqual(
        rows.map((_, at) => at + 1),
      );
      // The mods of a row are those of the score, and the rows share one list.
      const mods = list('online.topPlays.mods').map((mod) => mod.acronym);
      scores.forEach((row, at) => {
        // Classic only marks a stable score and is not written; no mods left is NM.
        // They are written in the game's order, not in the order the website lists them.
        const raw = normalizeMods(rawBest[at]!.mods)
          .map((mod) => mod.acronym)
          .filter((acronym) => acronym !== 'CL');
        const written = mods.slice(row.modStart as number, row.modEnd as number);
        expect(written).toEqual(raw.length === 0 ? ['NM'] : raw);
      });
    });
  },
);
