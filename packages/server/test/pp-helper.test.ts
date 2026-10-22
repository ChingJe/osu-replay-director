import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ScoreStatistics } from '@ord/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { describeWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { osuFile, sampleOsuFile } from '../../../test-support/osu-file.ts';
import { HelperClient } from '../src/helper/client.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let client: HelperClient;

beforeEach(async () => {
  root = await makeTempRoot();
  await mkdir(path.join(root, 'cache'));
  client = new HelperClient({ executable: helperExecutable(), cacheDir: path.join(root, 'cache') });
});

afterEach(async () => {
  await client.close();
  await removeTempRoot(root);
});

async function write(name: string, text: string): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, text);
  return file;
}

function statistics(counts: Partial<ScoreStatistics>): ScoreStatistics {
  return {
    great: 0,
    ok: 0,
    meh: 0,
    miss: 0,
    largeTickHit: 0,
    largeTickMiss: 0,
    smallTickHit: 0,
    smallTickMiss: 0,
    sliderTailHit: 0,
    ...counts,
  };
}

describeWithHelper('pp methods of the real helper', () => {
  it('report the version of the calculator', async () => {
    const { calculatorVersion } = await client.ppInfo();
    expect(calculatorVersion).toMatch(/^\d{4}\.\d+\.\d+$/);
  });

  it('compute star ratings in batches, failing single items', async () => {
    const easy = await write('easy.osu', sampleOsuFile());
    const taiko = await write('taiko.osu', sampleOsuFile({ mode: 1 }));
    const progress: number[] = [];
    const { calculatorVersion, results } = await client.ppStars(
      {
        beatmaps: [
          { path: easy, mods: [] },
          { path: easy, mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }] },
          { path: path.join(root, 'missing.osu'), mods: [] },
          { path: taiko, mods: [] },
        ],
      },
      { onProgress: (update) => progress.push(update.done) },
    );
    expect(calculatorVersion).toBe((await client.ppInfo()).calculatorVersion);
    const [noMod, fast, missing, notStandard] = results;
    if (!noMod?.ok || !fast?.ok) throw new Error('expected values');
    // Two circles, and a slider (head, tail) and a spinner.
    expect(noMod.maxCombo).toBe(5);
    expect(noMod.starRating).toBeGreaterThan(0);
    expect(fast.starRating).toBeGreaterThan(noMod.starRating);
    expect(missing).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(notStandard).toMatchObject({ ok: false, error: { code: 'INVALID_BEATMAP' } });
    expect(progress.at(-1)).toBe(4);
  });

  it('compute a difficulty and a play over time', async () => {
    const file = await write(
      'stream.osu',
      osuFile({
        hitObjects: Array.from(
          { length: 16 },
          (_, i) => `${64 + 24 * i},192,${1000 + 125 * i},1,0`,
        ),
      }),
    );
    const difficulty = await client.ppDifficulty({ path: file, mods: [{ acronym: 'DT' }] });
    expect(difficulty.timedStars.map((point) => point.time)).toEqual(
      Array.from({ length: 16 }, (_, i) => 1000 + 125 * i),
    );
    expect(difficulty.maxCombo).toBe(16);
    expect(difficulty.strains.sectionMs).toBe(600);
    expect(Object.keys(difficulty.strains.skills)).toEqual(
      expect.arrayContaining(['aim', 'aimNoSliders', 'speed']),
    );

    const snapshots = Array.from({ length: 16 }, (_, i) => ({
      time: 1000 + 125 * i,
      objects: i + 1,
      maxCombo: i + 1,
      statistics: statistics({ great: i + 1 }),
    }));
    const play = await client.ppPlay({ path: file, mods: [{ acronym: 'DT' }], snapshots });
    expect(play.points).toHaveLength(16);
    expect(play.points.map((point) => point.starRating)).toEqual(
      difficulty.timedStars.map((point) => point.value),
    );
    expect(play.finalPp).toBeCloseTo(difficulty.ssPp, 6);
    expect(play.fcPp).toBeCloseTo(difficulty.ssPp, 6);
    expect(play.calculatorVersion).toBe(difficulty.calculatorVersion);

    const { results } = await client.ppScores({
      scores: [
        {
          path: file,
          mods: [{ acronym: 'DT' }],
          maxCombo: 16,
          statistics: statistics({ great: 16 }),
        },
        {
          path: file,
          mods: [{ acronym: 'DT' }, { acronym: 'CL' }],
          maxCombo: 8,
          statistics: statistics({ great: 14, ok: 1, miss: 1 }),
          legacyTotalScore: 5_000,
        },
      ],
    });
    expect(results[0]).toMatchObject({ ok: true, starRating: difficulty.starRating });
    if (!results[0]?.ok || !results[1]?.ok) throw new Error('expected values');
    expect(results[0].pp).toBeCloseTo(difficulty.ssPp, 6);
    expect(results[1].pp).toBeLessThan(results[0].pp);
  });

  it('refuses snapshots beyond the beatmap', async () => {
    const file = await write('easy.osu', sampleOsuFile());
    const snapshot = { time: 1000, objects: 5, maxCombo: 1, statistics: statistics({ great: 1 }) };
    await expect(
      client.ppPlay({ path: file, mods: [], snapshots: [snapshot] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
