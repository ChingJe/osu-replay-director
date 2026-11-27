/**
 * The values the new card looks read of a play beyond the old ones: the Auto flag, the player's
 * cover and badge pictures, the beatmap's own settings, the strain curve split by skill with its
 * time axis, and the best scores with their titles, covers and the first row in view. The sample
 * play is the public one (`SAMPLE_SCENE_DATA`), changed per test.
 */
import { describe, expect, it } from 'vitest';
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';
import {
  STRAIN_SKILLS,
  hasFlashlightStrain,
  strainCurve,
  strainPoints,
  strainRangeMs,
  strainTicks,
  topPlayWindow,
} from '../src/scenes/scene-charts.ts';
import { scenePictureUrls, topPlayHasCover, topPlayRank } from '../src/scenes/scene-pictures.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';

/** The sample play, changed by `edit` (on a copy). */
function sample(edit: (data: SceneData) => void = () => {}): SceneData {
  const data = structuredClone(SAMPLE_SCENE_DATA) as SceneData;
  edit(data);
  return data;
}

const COVER = 'https://assets.ppy.sh/user-profile-covers/7/example.jpeg';
const BADGE_A = 'https://assets.ppy.sh/profile-badges/example-a@2x.png';
const BADGE_B = 'https://assets.ppy.sh/profile-badges/example-b@2x.png';
const sha = (letter: string): string => letter.repeat(64);

function list(values: Map<string, Value>, name: string): readonly Item[] {
  return values.get(name) as readonly Item[];
}

describe('play.auto', () => {
  it('is what the play says, never a guess from a name', () => {
    expect(sceneValues(sample()).get('play.auto')).toBe(false);
    const auto = sample((data) => {
      data.play.auto = true;
    });
    expect(sceneValues(auto).get('play.auto')).toBe(true);
    // A player who is called Auto is still a player.
    const named = sample((data) => {
      data.player.name = 'Auto';
    });
    expect(sceneValues(named).get('play.auto')).toBe(false);
  });
});

describe('the beatmap’s own settings', () => {
  it('are written and counted like the ones under the mods, and differ from them', () => {
    const data = sample();
    const values = sceneValues(data);
    expect(values.get('beatmap.base.cs')).toBe(4);
    expect(values.get('beatmap.base.ar')).toBe(9);
    expect(values.get('beatmap.base.od')).toBe(8);
    expect(values.get('beatmap.base.hp')).toBe(6);
    expect(values.get('beatmap.base.bpm')).toBe(180);
    expect(values.get('beatmap.base.length')).toBe(192_600);
    expect(values.get('beatmap.base.ar.text')).toBe('9.0');
    expect(values.get('beatmap.base.od.text')).toBe('8.0');
    expect(values.get('beatmap.base.bpm.text')).toBe('180');
    expect(values.get('beatmap.base.length.text')).toBe('3:12');
    expect(sceneText(data, 'beatmap.ar')).toBe('10.33');
    expect(values.get('beatmap.base.cs.text')).toBe('4.0');
    expect(values.get('beatmap.base.hp.text')).toBe('6.0');
  });

  it('read each setting from its own field', () => {
    const data = sample((copy) => {
      copy.beatmap.base = {
        cs: 1,
        ar: 2,
        od: 3,
        hp: 4,
        bpm: { main: 5, min: 5, max: 5 },
        lengthMs: 6000,
      };
    });
    const values = sceneValues(data);
    expect(
      ['cs', 'ar', 'od', 'hp', 'bpm', 'length'].map((name) => values.get(`beatmap.base.${name}`)),
    ).toEqual([1, 2, 3, 4, 5, 6000]);
  });

  it('write a tempo that changes as a range', () => {
    const data = sample((copy) => {
      copy.beatmap.base.bpm = { main: 180, min: 150.4, max: 200.6 };
    });
    expect(sceneText(data, 'beatmap.base.bpm')).toBe('150–201');
  });
});

describe('the player’s pictures', () => {
  const online = (edit: (data: SceneData) => void): Map<string, Value> =>
    sceneValues(
      sample((data) => {
        data.player.online!.coverUrl = COVER;
        data.player.online!.badgeList = [
          { imageUrl: BADGE_A, description: 'first' },
          { imageUrl: BADGE_B, description: 'second' },
        ];
        edit(data);
      }),
    );

  it('are the downloaded pictures, by the hash the data keeps for their address', () => {
    const values = online((data) => {
      data.pictures = { [COVER]: sha('c'), [BADGE_A]: sha('a'), [BADGE_B]: sha('b') };
    });
    expect(values.get('player.cover')).toEqual({ kind: 'image', source: 'picture', id: sha('c') });
    expect(list(values, 'player.badgeImages')).toEqual([
      { image: { kind: 'image', source: 'picture', id: sha('a') }, description: 'first' },
      { image: { kind: 'image', source: 'picture', id: sha('b') }, description: 'second' },
    ]);
  });

  it('are left out, one by one, when the picture was not had', () => {
    const values = online((data) => {
      data.pictures = { [BADGE_B]: sha('b') };
    });
    expect(values.get('player.cover')).toBeNull();
    expect(list(values, 'player.badgeImages')).toEqual([
      { image: { kind: 'image', source: 'picture', id: sha('b') }, description: 'second' },
    ]);
  });

  it('are none without the API, and a name of the object prototype is not a picture', () => {
    const offline = sceneValues(
      sample((data) => {
        data.player.online = null;
        data.pictures = { [COVER]: sha('c') };
      }),
    );
    expect(offline.get('player.cover')).toBeNull();
    expect(list(offline, 'player.badgeImages')).toEqual([]);
    const odd = online((data) => {
      data.player.online!.coverUrl = 'constructor';
    });
    expect(odd.get('player.cover')).toBeNull();
  });

  it('write the country by name', () => {
    expect(sceneValues(sample()).get('player.countryName')).toBe('Finland');
    expect(
      sceneValues(sample((data) => (data.player.online = null))).get('player.countryName'),
    ).toBeNull();
  });
});

describe('the strain curve by skill', () => {
  const strains = (skills: Record<string, number[]>) => ({ sectionMs: 400, startTime: 0, skills });

  it('adds up to the curve: aim, speed, reading and flashlight make `value`', () => {
    const data = sample();
    const points = strainPoints(data.beatmap.strains);
    expect(points).toHaveLength(321);
    for (const point of points) {
      const sum = point.aim + point.speed + point.reading + point.flashlight;
      expect(Math.abs(sum - point.value)).toBeLessThan(1e-9);
    }
    expect(Math.max(...points.map((point) => point.value))).toBe(1);
    // The sample has reading, which counts: without it the curve is lower.
    expect(points.some((point) => point.reading > 0)).toBe(true);
    const noReading = structuredClone(data.beatmap.strains!);
    delete noReading.skills.reading;
    expect(Math.max(...strainCurve(noReading))).toBeLessThan(
      Math.max(...strainCurve(data.beatmap.strains!)),
    );
  });

  it('smooths each skill over three sections on its own, the ends over the sections they have', () => {
    const points = strainPoints(
      strains({ aim: [1, 2, 3, 4], speed: [4, 0, 0, 0], reading: [0, 6, 0, 0], flashlight: [] }),
    );
    // Smoothed: aim [1.5, 2, 3, 3.5]; speed [2, 4/3, 0, 0]; reading [3, 2, 2, 0]. Totals: 6.5, 5.33, 5, 3.5.
    const total = [6.5, 2 + 4 / 3 + 2, 5, 3.5];
    const peak = Math.max(...total);
    expect(points.map((point) => point.aim)).toEqual([1.5, 2, 3, 3.5].map((v) => v / peak));
    expect(points.map((point) => point.reading)).toEqual([3, 2, 2, 0].map((v) => v / peak));
    expect(points.map((point) => point.flashlight)).toEqual([0, 0, 0, 0]);
    expect(points[0]!.value).toBe(1);
    expect(points.map((point) => point.x)).toEqual([0, 1 / 3, 2 / 3, 1]);
  });

  it('counts a skill the calculator did not report as nothing, and a short skill as 0 past its end', () => {
    const points = strainPoints(strains({ aim: [3, 3, 3], speed: [3] }));
    expect(points.map((point) => point.reading)).toEqual([0, 0, 0]);
    // Speed [3] is 1.5 at the first section (smoothed over the two it has), 1 at the second, 0 after.
    expect(points.map((point) => point.speed)).toEqual([1.5, 1, 0].map((v) => v / 4.5));
  });

  it('is as long as the longest skill, whichever it is', () => {
    const points = strainPoints(strains({ aim: [1, 1], reading: [1, 1, 1, 1] }));
    expect(points).toHaveLength(4);
    expect(points.map((point) => point.x)).toEqual([0, 1 / 3, 2 / 3, 1]);
    expect(strainPoints(strains({ aim: [1, 1], flashlight: [1, 1, 1] }))).toHaveLength(3);
  });

  it('knows a flashlight skill only when it has sections', () => {
    expect(hasFlashlightStrain(strains({ aim: [1, 2], flashlight: [1] }))).toBe(true);
    expect(hasFlashlightStrain(null)).toBe(false);
    expect(hasFlashlightStrain(strains({ aim: [1, 2] }))).toBe(false);
    expect(hasFlashlightStrain(strains({ aim: [1, 2], flashlight: [] }))).toBe(false);
    expect(hasFlashlightStrain(strains({ aim: [1, 2], flashlight: [1, 1] }))).toBe(true);
    const values = sceneValues(
      sample((data) => {
        data.beatmap.strains!.skills.flashlight = data.beatmap.strains!.skills.aim!.map(() => 0.5);
      }),
    );
    expect(values.get('beatmap.strainCurve.flashlight')).toBe(true);
    expect(sceneValues(sample()).get('beatmap.strainCurve.flashlight')).toBe(false);
    expect(list(values, 'beatmap.strainCurve')[100]!.flashlight as number).toBeGreaterThan(0);
  });

  it('lists the skills in every item of the value, and the curve of only the sum when skills are few', () => {
    const items = list(sceneValues(sample()), 'beatmap.strainCurve');
    expect(Object.keys(items[0]!).sort()).toEqual(['x', 'value', ...STRAIN_SKILLS].sort());
  });
});

describe('the time axis under the strain curve', () => {
  it('is empty for no range', () => {
    for (const range of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(strainTicks(range)).toEqual([]);
    }
  });

  it('takes the shortest step that gives at most six ticks, the one at 0 counted', () => {
    const stepOf = (seconds: number): number => {
      const ticks = strainTicks(seconds * 1000);
      return ticks.length < 2 ? NaN : seconds * ticks[1]!.x;
    };
    // 5 ticks at 30 s for the demo's 2:08, labelled by the time.
    expect(strainTicks(128_000).map((tick) => tick.label)).toEqual([
      '0:00',
      '0:30',
      '1:00',
      '1:30',
      '2:00',
    ]);
    expect(stepOf(60)).toBeCloseTo(15, 9);
    // 6 ticks (0, 15 … 75) is the most 15 s gives.
    expect(strainTicks(75_000)).toHaveLength(6);
    expect(strainTicks(75_000)[5]!.x).toBe(1);
    // One more second and 15 s gives 6 still; at 90 s it would give 7, so 30 s.
    expect(stepOf(76)).toBeCloseTo(15, 9);
    // The ticks are counted down: 89 s gives 0, 15 … 75, which is 6, not 7.
    expect(stepOf(85)).toBeCloseTo(15, 9);
    expect(stepOf(89)).toBeCloseTo(15, 9);
    expect(stepOf(90)).toBeCloseTo(30, 9);
    expect(stepOf(150)).toBeCloseTo(30, 9);
    expect(stepOf(180)).toBeCloseTo(60, 9);
    expect(stepOf(360)).toBeCloseTo(120, 9);
    expect(stepOf(900)).toBeCloseTo(300, 9);
    expect(stepOf(1800)).toBeCloseTo(600, 9);
    expect(stepOf(3000)).toBeCloseTo(600, 9);
  });

  it('keeps to the longest step when none gives six, and every x within the curve', () => {
    const ticks = strainTicks(7200_000);
    expect(ticks).toHaveLength(13);
    expect(ticks[1]!.label).toBe('10:00');
    for (const tick of strainTicks(128_000)) {
      expect(tick.x).toBeGreaterThanOrEqual(0);
      expect(tick.x).toBeLessThanOrEqual(1);
    }
    expect(strainTicks(128_000)[4]!.x).toBe(120_000 / 128_000);
  });

  it('measures the curve at the play’s rate, from its first section to its last', () => {
    const strains = { sectionMs: 600, startTime: 0, skills: { aim: Array(321).fill(1) } };
    expect(strainRangeMs(strains, 1.5)).toBe((320 * 600) / 1.5);
    expect(strainRangeMs(strains, 1)).toBe(320 * 600);
    expect(strainRangeMs(null, 1)).toBe(0);
    expect(strainRangeMs({ ...strains, skills: { aim: [1] } }, 1)).toBe(0);
    expect(strainRangeMs(strains, 0)).toBe(0);
  });

  it('lists at most twelve ticks, however long the map', () => {
    // Two hours of 400 ms sections: 13 ticks every ten minutes, the last of them left out.
    const sections = (2 * 3600 * 1000) / 400 + 1;
    const long = sample((data) => {
      data.play.mods = [];
      data.beatmap.strains = {
        sectionMs: 400,
        startTime: 0,
        skills: { aim: Array.from({ length: sections }, () => 1) },
      };
    });
    const ticks = list(sceneValues(long), 'beatmap.strainCurve.ticks');
    expect(ticks).toHaveLength(12);
    expect(ticks[11]).toEqual({ x: 6600 / 7200, label: '110:00' });
  });

  it('is a list of the value, empty without strain data', () => {
    const values = sceneValues(sample());
    // The sample: 321 sections of 600 ms at DT's 1.5 is 128 s.
    expect(list(values, 'beatmap.strainCurve.ticks')).toEqual([
      { x: 0, label: '0:00' },
      { x: 30 / 128, label: '0:30' },
      { x: 60 / 128, label: '1:00' },
      { x: 90 / 128, label: '1:30' },
      { x: 120 / 128, label: '2:00' },
    ]);
    const none = sceneValues(sample((data) => (data.beatmap.strains = null)));
    expect(list(none, 'beatmap.strainCurve.ticks')).toEqual([]);
  });
});

describe('the window of the best scores in view', () => {
  it('starts three rows above this play, kept within the list', () => {
    expect(topPlayWindow(null, 100)).toBe(0);
    expect(topPlayWindow(0, 100)).toBe(0);
    expect(topPlayWindow(3, 100)).toBe(0);
    expect(topPlayWindow(4, 100)).toBe(1);
    expect(topPlayWindow(50, 101)).toBe(47);
    // The last row of a long list: the view still has eight rows.
    expect(topPlayWindow(99, 100)).toBe(92);
    expect(topPlayWindow(100, 101)).toBe(93);
    // A short list is all in view.
    expect(topPlayWindow(8, 9)).toBe(1);
    expect(topPlayWindow(3, 5)).toBe(0);
    expect(topPlayWindow(4, 8)).toBe(0);
    expect(topPlayWindow(5, 8)).toBe(0);
    expect(topPlayWindow(7, 9)).toBe(1);
  });

  it('gives the first row as a value, 0 for no place and no value without the API', () => {
    const values = sceneValues(sample());
    expect(values.get('online.topPlays.first')).toBe(0);
    const deep = sample((data) => {
      data.online!.topPlays = Array.from({ length: 100 }, (_, i) => data.online!.topPlays[i % 8]!);
      data.online!.topPlayIndex = 40;
    });
    expect(sceneValues(deep).get('online.topPlays.first')).toBe(37);
    // This play last of eight scores: the view is the last eight rows, one into the list.
    const last = sample((data) => (data.online!.topPlayIndex = 8));
    expect(sceneValues(last).get('online.topPlays.first')).toBe(1);
    const none = sample((data) => (data.online!.topPlayIndex = null));
    expect(sceneValues(none).get('online.topPlays.first')).toBe(0);
    expect(
      sceneValues(sample((data) => (data.online = null))).get('online.topPlays.first'),
    ).toBeNull();
  });
});

describe('the rows of the best scores', () => {
  const COVERS = Array.from(
    { length: 8 },
    (_, i) => `https://assets.ppy.sh/beatmaps/${100 + i}/covers/card.jpg`,
  );
  const withCovers = (edit: (data: SceneData) => void = () => {}): SceneData =>
    sample((data) => {
      data.online!.topPlays.forEach((score, i) => {
        score.beatmap = { title: `Title ${i}`, version: `Version ${i}`, coverUrl: COVERS[i]! };
      });
      data.pictures = Object.fromEntries(COVERS.map((url, i) => [url, sha(String(i))]));
      edit(data);
    });

  it('carry each score’s beatmap title, difficulty and cover, and this play’s own', () => {
    const rows = list(sceneValues(withCovers()), 'online.topPlays');
    expect(rows).toHaveLength(9);
    expect(rows[0]).toMatchObject({
      title: 'Title 0',
      version: 'Version 0',
      cover: { kind: 'image', source: 'picture', id: sha('0') },
    });
    const live = rows[8]!;
    expect(live).toMatchObject({ live: true, title: 'Velvet Horizon', version: 'Crimson Insane' });
    // This play has no background in the sample: no cover; with one, the beatmap's own.
    expect(live.cover).toBeNull();
    const withBackground = list(
      sceneValues(withCovers((data) => (data.beatmap.backgroundUrl = 'ord://background'))),
      'online.topPlays',
    );
    expect(withBackground[8]!.cover).toEqual({
      kind: 'image',
      source: 'beatmap',
      id: 'background',
    });
  });

  it('have no title for a score the website sent without its beatmap, and no cover for a missing picture', () => {
    const rows = list(
      sceneValues(
        withCovers((data) => {
          delete data.online!.topPlays[1]!.beatmap;
          data.online!.topPlays[2]!.beatmap!.coverUrl = null;
          data.pictures = Object.fromEntries(
            Object.entries(data.pictures).filter(([url]) => url !== COVERS[3]),
          );
        }),
      ),
      'online.topPlays',
    );
    expect(rows[1]).toMatchObject({ title: null, version: null, cover: null });
    expect(rows[2]).toMatchObject({ title: 'Title 2', cover: null });
    expect(rows[3]).toMatchObject({ title: 'Title 3', cover: null });
    expect(rows[0]!.cover).not.toBeNull();
  });

  it('have a cover only in view: the rows the window shows and the one it pushes out', () => {
    const data = withCovers((copy) => {
      // 30 scores; this play takes row 20: the view starts at 17 and ends at 25 (9 with the pushed-out).
      const pictures: Record<string, string> = {};
      copy.online!.topPlays = Array.from({ length: 30 }, (_, i) => {
        const url = `https://assets.ppy.sh/beatmaps/${200 + i}/covers/card.jpg`;
        pictures[url] = sha('e');
        return {
          ...copy.online!.topPlays[0]!,
          scoreId: i + 1,
          beatmapId: i + 1,
          beatmap: { title: `T${i}`, version: 'V', coverUrl: url },
        };
      });
      copy.pictures = pictures;
      copy.online!.topPlayIndex = 20;
    });
    const rows = list(sceneValues(data), 'online.topPlays');
    expect(rows).toHaveLength(31);
    const covered = rows
      .filter((row) => row.cover !== null && row.live === false)
      .map((row) => row.rank);
    // Final places 18 to 26 (rows 17 to 25 from 0), without this play's own place (21).
    expect(covered).toEqual([18, 19, 20, 22, 23, 24, 25, 26]);
    expect(data.online!.topPlays.slice(17, 26).length).toBe(9);
  });
});

describe('the pictures a play asks the website for', () => {
  const cover = (n: number) => `https://assets.ppy.sh/beatmaps/${n}/covers/card.jpg`;
  const scores = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      ...SAMPLE_SCENE_DATA.online!.topPlays[0]!,
      beatmap: { title: 't', version: 'v', coverUrl: cover(i) },
    }));
  const user = (badges: number) => ({
    ...SAMPLE_SCENE_DATA.player.online!,
    coverUrl: COVER,
    badgeList: Array.from({ length: badges }, (_, i) => ({
      imageUrl: `https://assets.ppy.sh/profile-badges/b${i}@2x.png`,
      description: '',
    })),
  });

  it('are the cover, eight badges at most, and the covers in view', () => {
    const urls = scenePictureUrls({ user: user(12), topPlays: scores(100), topPlayIndex: 50 });
    // 1 cover, 8 badges, and nine covers from row 47 on (final places, this play's among them).
    expect(urls).toHaveLength(1 + 8 + 8);
    expect(urls[0]).toBe(COVER);
    expect(urls.slice(1, 9).every((url) => url.includes('profile-badges'))).toBe(true);
    // Places 47 to 55 are in view; this play has the 51st (index 50), so the scores at 47–54.
    expect(urls.filter((url) => url.includes('/beatmaps/'))).toEqual(
      [47, 48, 49, 50, 51, 52, 53, 54].map(cover),
    );
  });

  it('are the first rows when this play takes no place, and none without a profile', () => {
    const urls = scenePictureUrls({ user: user(0), topPlays: scores(20), topPlayIndex: null });
    expect(urls).toEqual([COVER, ...Array.from({ length: 9 }, (_, i) => cover(i))]);
    expect(scenePictureUrls({ user: null, topPlays: [], topPlayIndex: null })).toEqual([]);
  });

  it('name an address once, and leave out scores without a cover', () => {
    const same = scores(3).map((score) => ({
      ...score,
      beatmap: { title: '', version: '', coverUrl: cover(1) },
    }));
    expect(scenePictureUrls({ user: null, topPlays: same, topPlayIndex: null })).toEqual([
      cover(1),
    ]);
    const [first, second] = scores(2);
    const { beatmap: _, ...noBeatmap } = first!;
    expect(
      scenePictureUrls({ user: null, topPlays: [noBeatmap, second!], topPlayIndex: null }),
    ).toEqual([cover(1)]);
  });

  it('place a score in the list with this play among them', () => {
    expect(topPlayRank(2, 3)).toBe(2);
    expect(topPlayRank(3, 3)).toBe(4);
    expect(topPlayRank(7, null)).toBe(7);
    expect(topPlayHasCover(0, 3, 8)).toBe(true);
    // Nine scores, this play first: the view is rows 0–7 and the pushed-out row 8.
    expect(topPlayHasCover(7, 0, 9)).toBe(true);
    expect(topPlayHasCover(8, 0, 9)).toBe(false);
    // Nine scores, this play last (index 8): ten rows, the view is the last eight and the one
    // before it, rows 2 to 9 (the score at 1 is above the view).
    expect(topPlayHasCover(1, 8, 9)).toBe(false);
    expect(topPlayHasCover(2, 8, 9)).toBe(true);
    expect(topPlayHasCover(7, 8, 9)).toBe(true);
  });

  it('look no further than the hundred best scores the website lists', () => {
    const urls = scenePictureUrls({ user: null, topPlays: scores(150), topPlayIndex: 100 });
    // 100 scores and this play: 101 rows, the view starts at 93 and covers places 93 to 101.
    expect(urls).toEqual([93, 94, 95, 96, 97, 98, 99].map(cover));
  });
});
