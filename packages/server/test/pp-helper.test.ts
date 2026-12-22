import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseBeatmap, processBeatmap } from '@ord/core';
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

/** From 2000 on sliders are twice as fast, so with fewer ticks, until a line that is read says otherwise. */
const FASTER_SLIDERS = ['0,500,4,1,0,100,1,0', '2000,-50,4,1,0,100,0,0'];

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

  it.each([
    {
      name: 'green lines whose velocity is not a number',
      text: osuFile({
        timingPoints: [
          '0,500,4,1,0,100,1,0',
          '2000,NaN,4,1,0,100,0,1',
          '5000,-50,4,1,0,100,0,0',
          '8000,nan,4,1,0,100,0,0',
          '11000,500,4,1,0,100,1,0',
          '14000,500,4,1,0,100,1,0',
          '14000,NaN,4,1,0,100,0,0',
        ],
        hitObjects: [1000, 2000, 5000, 8000, 11000, 14000].map(
          (time) => `50,100,${time},2,0,L|450:100,2,400`,
        ),
      }),
    },
    {
      name: 'curves of more than one type in a format of stable',
      text: osuFile({
        hitObjects: [
          'L|B|300:0|300:300|0:300|0:10',
          'B|100:0|200:100|300:0|L|300:200|100:200',
          'P|75:145|170:75|L|300:145|410:20',
          'B3|50:120|100:0|150:120|200:0|250:120|300:0',
          'L|300:0|P',
          'P|300:0|100:0',
        ].map((curve, i) => `0,0,${1000 + i * 10_000},2,0,${curve},2`),
      }),
    },
    {
      name: 'curves of more than one type in format v128',
      text: osuFile({
        formatVersion: 128,
        hitObjects: [
          '0,0,1000,2,0,L|B|100:0|200:100|300:0,1',
          '0,0,4000,2,0,P|75:145|P|170:75|300:145|410:20,2',
          '0,0,9000,2,0,B3|50:120|100:0|150:120|200:0|250:120|300:0,1',
        ],
      }),
    },
    ...['-1', '-0', '', ' 0', '4.5', 'x', '2147483648', '0', '0.5', ' +3 '].map((meter) => ({
      name: `a timing line with ${JSON.stringify(meter)} beats`,
      text: osuFile({
        timingPoints: [...FASTER_SLIDERS, `3000,500,${meter},1,0,100,1,0`],
        hitObjects: ['0,0,4000,2,0,L|450:0,1,440'],
      }),
    })),
    ...[
      '3000,-25,-1,1,0,100,0,0',
      '3000,500,4,1.5,0,100,1,0',
      '3000,500,4,1,x,100,1,0',
      '3000,500,4,1,0,,1,0',
      '3000,500,4,1,0,100,,0',
      '3000,500,4,1,0,100,2,0',
      '3000,500,4,1,0,100,1,',
      '3000,500,4,1,0,100,1,0 // note',
      '3000,500,4,1,0,100,1, // note',
      '3000,2147483648,4,1,0,100,1,0',
    ].map((line) => ({
      name: `the timing line ${JSON.stringify(line)}`,
      text: osuFile({
        timingPoints: [...FASTER_SLIDERS, line],
        hitObjects: ['0,0,4000,2,0,L|450:0,1,440'],
      }),
    })),
    {
      name: "objects at and beyond lazer's limit of a coordinate",
      text: osuFile({
        hitObjects: [
          '100,100,1000,2,0,L|131072:0,1,400',
          '100,100,20000,2,0,L|131073:0,1,400',
          '100,100,30000,2,0,B|100:0|0:-131073|200:0,1,400',
          '100,100,40000,2,0,L|500:100,1,131073',
          '131073,100,50000,1,0',
          '100,-131073,60000,12,0,61000',
          '-131072,100,70000,1,0',
          '303,393,80000,2,0,P|377:231|469:112|407:363,1,-131073',
          '303,393,90000,2,0,P|377:231|469:112|407:363,1,-131072',
        ],
      }),
    },
  ])('agree with the application on the maximum combo of $name', async ({ text }) => {
    const { maxCombo } = await client.ppDifficulty({
      path: await write('map.osu', text),
      mods: [],
    });
    expect(processBeatmap(parseBeatmap(text, 'lazer')).maxCombo).toBe(maxCombo);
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
