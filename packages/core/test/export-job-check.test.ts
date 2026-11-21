import { describe, expect, it } from 'vitest';
import { EMPTY_ONLINE, sampleOnline } from '../../../test-support/scene-data.ts';
import { sampleExportJob, sampleReplayJob } from '../../../test-support/export-job.ts';
import {
  EXPORT_JOB_VERSION,
  builtinSceneChoices,
  checkExportJob,
  parseExportJob,
  readExportLoudness,
} from '../src/index.ts';
import type { ExportJob, OsuScore, PlacedElement } from '../src/index.ts';

describe('parseExportJob', () => {
  it('takes a valid current job as it is', () => {
    for (const job of [sampleExportJob(), sampleReplayJob()]) {
      expect(parseExportJob(job)).toEqual({ job });
    }
  });

  it('reports what is wrong with a job of the current version', () => {
    const job = sampleExportJob();
    job.look.gameplay.cursorSize = 9;
    expect(parseExportJob(job)).toEqual({
      error: 'look.gameplay.cursorSize must be a number from 0.5 to 2',
    });
    expect(parseExportJob(null)).toEqual({ error: 'job must be an object' });
  });

  it('refuses a job of any other version, saying which version it is and which is read', () => {
    expect(EXPORT_JOB_VERSION).toBe(6);
    for (const version of [1, 2, 3, 4, 5, 7, 99]) {
      expect(parseExportJob({ ...sampleExportJob(), version })).toEqual({
        error: `This job was made by another version of osu-replay-director (format ${version}); this version reads format ${EXPORT_JOB_VERSION}.`,
      });
    }
    // Whatever else the job holds: an old job is not read, not even to say what is wrong with it.
    expect(parseExportJob({ version: 4, timeline: { clips: [], spans: [] } })).toEqual({
      error: `This job was made by another version of osu-replay-director (format 4); this version reads format ${EXPORT_JOB_VERSION}.`,
    });
  });

  it('refuses a version that is not a whole number as a job that has none', () => {
    for (const version of [undefined, '5', 1.5, null, Number.NaN]) {
      expect(parseExportJob({ ...sampleExportJob(), version })).toEqual({
        error: `job.version must be ${EXPORT_JOB_VERSION}`,
      });
    }
  });

  it("checks the date of an Auto job's play and the zone it is written in", () => {
    const job = sampleExportJob() as ExportJob & { source: { playedAt: unknown } };
    job.source.playedAt = Date.UTC(2026, 9, 31);
    expect(checkExportJob(job)).toBeNull();
    for (const wrong of [-1, 1.5, '2026-10-31', Number.NaN, null]) {
      job.source.playedAt = wrong;
      expect(checkExportJob(job)).toMatch(/^source\.playedAt must be/);
    }
    delete (job.source as { playedAt?: unknown }).playedAt;
    expect(checkExportJob(job)).toBe('source.playedAt must be present');

    // The zone of the date, on both kinds of play.
    for (const source of [sampleExportJob().source, sampleReplayJob().source]) {
      const zoned = { ...sampleExportJob(), source: { ...source } as Record<string, unknown> };
      for (const right of [null, 0, 540, -300, 18 * 60, -18 * 60]) {
        zoned.source.utcOffset = right;
        expect(checkExportJob(zoned)).toBeNull();
      }
      for (const wrong of [18 * 60 + 1, 0.5, '+09:00', Number.NaN]) {
        zoned.source.utcOffset = wrong;
        expect(checkExportJob(zoned)).toMatch(/^source\.utcOffset must be/);
      }
      delete zoned.source.utcOffset;
      expect(checkExportJob(zoned)).toBe('source.utcOffset must be present');
    }
  });
});

describe('builtinSceneChoices', () => {
  it('names the built-in style of each scene, every option at its default', () => {
    expect(builtinSceneChoices({ align: 'center' })).toEqual({
      playerCard: {
        styleId: 'builtin:playerCard.classic',
        options: { align: 'center', accent: 'accent' },
      },
      beatmapCard: {
        styleId: 'builtin:beatmapCard.classic',
        options: { align: 'center', accent: 'accent' },
      },
      results: { styleId: 'builtin:results.classic', options: {} },
    });
    const left = builtinSceneChoices({ align: 'left' });
    expect(left.beatmapCard).toEqual({
      styleId: 'builtin:beatmapCard.classic',
      options: { align: 'left', accent: 'accent' },
    });
    expect(left.playerCard).toEqual({
      styleId: 'builtin:playerCard.classic',
      options: { align: 'left', accent: 'accent' },
    });
  });
});

describe('the sample jobs', () => {
  it('are valid and carry every option value, so that later defaults do not change a queued job', () => {
    for (const job of [sampleExportJob(), sampleReplayJob()])
      expect(checkExportJob(job)).toBeNull();
    const job = sampleExportJob();
    const options = Object.fromEntries(job.look.layout.elements.map((e) => [e.id, e.options]));
    expect(options.leaderboard).toEqual({
      rows: 5,
      order: 'score',
      modsMode: 'global',
      modsCombos: '',
      modsHd: true,
      modsSd: true,
      modsPf: true,
    });
    expect(options.pp).toEqual({ showFc: true });
    expect(options.keys).toEqual({ counts: true });
    expect(options.hitError).toEqual({ ur: true });
    const partial = sampleExportJob();
    partial.look.layout.elements.find((e) => e.id === 'leaderboard')!.options = { rows: 5 };
    expect(checkExportJob(partial)).toBe('look.layout.elements[19].options.order must be present');
  });

  it('share nothing between calls', () => {
    const job = sampleReplayJob();
    job.video.motionBlur.frames = 3;
    job.look.layout.elements[1]!.visible = false;
    if (job.source.kind === 'replay') job.source.beatmap.md5 = 'f'.repeat(32);
    expect(sampleReplayJob().video.motionBlur.frames).toBe(8);
    expect(sampleReplayJob().source.beatmap.md5).not.toBe('f'.repeat(32));
  });
});

describe("the website's data of a job", () => {
  it('is required: a job without it, or with it null, is refused', () => {
    const { online: _gone, ...without } = sampleReplayJob();
    expect(checkExportJob(without)).toBe('job.online must be present');
    expect(checkExportJob({ ...sampleReplayJob(), online: null })).toBe('online must be an object');
  });

  it('takes a whole snapshot, every part checked', () => {
    const job = { ...sampleReplayJob(), online: sampleOnline() };
    expect(parseExportJob(job)).toEqual({ job });
    expect(checkExportJob({ ...job, online: EMPTY_ONLINE })).toBeNull();
  });

  it('is bounded as a whole: a valid job of the largest parts is refused', () => {
    const online = sampleOnline();
    const scores = (score: OsuScore) => Array.from({ length: 100 }, () => structuredClone(score));
    online.leaderboard = scores(online.leaderboard![0]!);
    online.topPlays = scores(online.topPlays![0]!);
    const job = { ...sampleReplayJob(), online };
    // Full lists of plain scores: under 1 MB, well within.
    expect(JSON.stringify(job).length).toBeLessThan(1024 * 1024);
    expect(parseExportJob(job)).toEqual({ job });
    const settings = Object.fromEntries(
      Array.from({ length: 16 }, (_, index) => [`${index}`.padEnd(64, 'n'), 'v'.repeat(64)]),
    );
    const mods = Array.from({ length: 32 }, () => ({ acronym: 'DA', settings }));
    for (const score of [...online.leaderboard, ...online.topPlays]) score.mods = mods;
    expect(checkExportJob(job)).toBeNull();
    expect(parseExportJob(job)).toEqual({ error: 'job must be at most 8 MB as JSON' });
  });

  it('refuses a snapshot with a field wrong, missing or out of range', () => {
    // biome-ignore lint/suspicious/noExplicitAny: the cases damage the snapshot in ways its type forbids.
    type Damaged = Record<string, any>;
    const wrong: [(online: Damaged) => void, string][] = [
      [
        (o) => (o.leaderboard[0].pp = -1),
        'online.leaderboard[0].pp must be a number from 0 to 1000000',
      ],
      [
        (o) => (o.leaderboard[0].accuracy = 1.5),
        'online.leaderboard[0].accuracy must be a number from 0 to 1',
      ],
      [
        (o) => (o.leaderboard[0].maxCombo = 2.5),
        'online.leaderboard[0].maxCombo must be a whole number',
      ],
      [
        (o) => delete o.leaderboard[0].statistics.miss,
        'online.leaderboard[0].statistics.miss must be present',
      ],
      [
        (o) => (o.leaderboard[0].rank = 'Z'),
        'online.leaderboard[0].rank must be one of XH, X, SH, S, A, B, C, D, F',
      ],
      [
        (o) => (o.leaderboard[0].user.avatarUrl = 'https://elsewhere.example/1.png'),
        'online.leaderboard[0].user.avatarUrl must be a picture of the website’s image host',
      ],
      [
        (o) => (o.leaderboard[0].extra = 1),
        'online.leaderboard[0] must be an object with the fields scoreId, legacyScoreId, user, beatmapId, mods, statistics, maxCombo, accuracy, rank, pp, totalScore, legacyTotalScore, endedAt, passed, hasReplay',
      ],
      [
        (o) => (o.leaderboard = Array.from({ length: 101 }, () => o.leaderboard[0])),
        'online.leaderboard must be a list of at most 100 entries',
      ],
      [(o) => (o.topPlays = [{}]), 'online.topPlays[0].scoreId must be present'],
      [
        (o) => (o.beatmap.status = 'lost'),
        'online.beatmap.status must be one of graveyard, wip, pending, ranked, approved, qualified, loved',
      ],
      [
        (o) => (o.beatmap.playCount = Number.POSITIVE_INFINITY),
        'online.beatmap.playCount must be a number from 0 to 1000000000000',
      ],
      [
        (o) => (o.player.monthlyPlayCounts = [{ month: '2026-1', count: 1 }]),
        'online.player.monthlyPlayCounts[0].month must be a month YYYY-MM',
      ],
      [
        (o) => (o.player.globalRank = 0),
        'online.player.globalRank must be a number from 1 to 9007199254740991',
      ],
      [
        (o) => (o.avatars = [{ userId: 999, sha256: 'a'.repeat(64) }]),
        'online.avatars[0].userId must be a player of the leaderboard or the player',
      ],
      [
        (o) => (o.avatars = [{ userId: 4242, sha256: 'A'.repeat(64) }]),
        'online.avatars[0].sha256 must be a SHA-256 in lower-case hex',
      ],
      [
        (o) => (o.avatars = [o.avatars[0], o.avatars[0]]),
        'online.avatars[1].userId must be a player not listed before',
      ],
      [(o) => delete o.topPlays, 'online.topPlays must be present'],
      [
        (o) => (o.leaderboard[0].mods = [{ acronym: 'DA', settings: { name: 'x'.repeat(65) } }]),
        'online.leaderboard[0].mods[0].settings.name must be a number, true, false or text of at most 64 characters',
      ],
      [
        (o) => (o.leaderboard[0].mods = [{ acronym: 'DA', settings: { ['x'.repeat(65)]: 1 } }]),
        'online.leaderboard[0].mods[0].settings must be settings named in at most 64 characters',
      ],
    ];
    for (const [change, error] of wrong) {
      const online = sampleOnline() as unknown as Damaged;
      change(online);
      expect(checkExportJob({ ...sampleReplayJob(), online }), error).toBe(error);
    }
  });
});

/** An image element of `file` (no file when empty). */
function pictureElement(file: string): PlacedElement {
  return {
    id: 'picture',
    type: 'image',
    styleId: 'builtin:image.plain',
    options: { file, fit: 'contain' },
    rect: { x: 0, y: 0, width: 100, height: 100 },
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
  };
}

describe('checkExportJob', () => {
  function edited(edit: (job: ExportJob & Record<string, unknown>) => void): unknown {
    const job = sampleExportJob() as ExportJob & Record<string, unknown>;
    edit(job);
    return job;
  }

  it('names the first field that is wrong', () => {
    const cases: [string, unknown][] = [
      ['job must be an object with the fields', edited((job) => (job.program = {}))],
      [
        'look must be an object with the fields',
        edited((job) => Object.assign(job.look, { elements: {} })),
      ],
      [
        'look.gameplay.skipIntro must be true or false',
        edited((job) => Object.assign(job.look.gameplay, { skipIntro: undefined })),
      ],
      [
        'look.layout.elements[1].styleId must be a style this version has',
        edited((job) => (job.look.layout.elements[1]!.styleId = 'builtin:score.neon')),
      ],
      [
        'look.layout.elements[15].options.showFc must be a valid boolean option',
        edited((job) => (job.look.layout.elements[15]!.options = { showFc: 1 })),
      ],
      ['look.theme.accent must be a colour', edited((job) => (job.look.theme.accent = '#FFF'))],
      [
        'look.scenes.results.styleId must be a style of the results scene',
        edited((job) => (job.look.scenes.results.styleId = 'builtin:playerCard.compact')),
      ],
      [
        // A job made before the cards were styles has the card's template in it: no longer valid.
        'look.scenes.results must be an object with the fields styleId, options',
        edited((job) => Object.assign(job.look.scenes.results, { template: {} })),
      ],
      [
        'look.scenes.results.options.big must be an option of the style',
        edited((job) => Object.assign(job.look.scenes.results.options, { big: true })),
      ],
      [
        'look.scenes.results must be present',
        edited((job) => Reflect.deleteProperty(job.look.scenes, 'results')),
      ],
      [
        // A job made before the failure card went has one: it is no longer a valid job.
        'look.scenes must be an object with the fields playerCard, beatmapCard, results',
        edited((job) => Object.assign(job.look.scenes, { failCard: job.look.scenes.results })),
      ],
      [
        'look.assets[1].sha256 must be a file not listed before',
        edited((job) => {
          const asset = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'logo.png' };
          job.look.assets = [asset, { ...asset }];
        }),
      ],
      [
        'look.assets[0] must be a file the layout, a scene or a sound clip uses',
        edited((job) => {
          job.look.assets = [{ sha256: 'a'.repeat(64), type: 'png', name: 'logo.png' }];
        }),
      ],
      [
        'look.assets must be a list with every file the job uses',
        edited((job) => job.look.layout.elements.push(pictureElement('c'.repeat(64)))),
      ],
      [
        'look.assets[0].type must be a kind of file its option takes',
        edited((job) => {
          job.look.layout.elements.push(pictureElement('c'.repeat(64)));
          job.look.assets = [{ sha256: 'c'.repeat(64), type: 'webm', name: 'x.webm' }];
        }),
      ],
      [
        'look.layout.elements must be a list with at most 100 added elements',
        edited((job) => {
          for (let n = 0; n < 101; n++) {
            job.look.layout.elements.push({ ...pictureElement(''), id: `custom-${n}` });
          }
        }),
      ],
      [
        'timeline.video[2].clips[0].elementId must be an element of the layout',
        edited((job) => {
          const clip = job.timeline.video[2]!.clips[0]!;
          if (clip.kind === 'element') clip.elementId = 'nowhere';
        }),
      ],
      [
        'job must be an object with the fields version, source, look, timeline, video, output, online',
        edited((job) => (job.audio = { music: 80, effects: 80, normalize: true })),
      ],
      [
        'timeline.master must be present',
        edited((job) => Reflect.deleteProperty(job.timeline, 'master')),
      ],
      [
        'timeline.master.targetLufs must be',
        edited((job) => (job.timeline.master.targetLufs = -30)),
      ],
      ['timeline.clockRate must be', edited((job) => (job.timeline.clockRate = 0))],
      ['video.fps must be one of', edited((job) => Object.assign(job.video, { fps: 50 }))],
    ];
    for (const [message, job] of cases) expect(checkExportJob(job)).toContain(message);
  });

  it('checks the range of a part of the video, and the fade at its ends', () => {
    const withRange = (range: unknown): unknown =>
      edited((job) => Object.assign(job.output, { range }));
    const range = (fadeMs: unknown) => ({ start: 10_000, end: 20_000, fadeMs });
    // 0 switches the fade off; otherwise 100 to 10,000 ms.
    for (const fadeMs of [0, 100, 1000, 10_000]) {
      expect(checkExportJob(withRange(range(fadeMs))), String(fadeMs)).toBeNull();
    }
    for (const fadeMs of [1, 99, 10_001, -100, Number.NaN, '1000', null, undefined]) {
      expect(checkExportJob(withRange(range(fadeMs))), String(fadeMs)).toContain(
        'output.range.fadeMs must be',
      );
    }
    expect(checkExportJob(withRange({ start: 10_000, end: 20_000 }))).toBe(
      'output.range.fadeMs must be present',
    );
    expect(checkExportJob(withRange({ ...range(0), extra: 1 }))).toContain(
      'output.range must be an object with the fields start, end, fadeMs',
    );
    expect(checkExportJob(withRange(null))).toBeNull();
  });

  it('lists the file of a hidden element too, which a clip can show', () => {
    const hidden = { ...pictureElement('c'.repeat(64)), visible: false };
    expect(checkExportJob(edited((job) => job.look.layout.elements.push(hidden)))).toContain(
      'look.assets must be a list with every file the job uses',
    );
    expect(
      checkExportJob(
        edited((job) => {
          job.look.layout.elements.push(hidden);
          job.look.assets = [{ sha256: 'c'.repeat(64), type: 'png', name: 'x.png' }];
        }),
      ),
    ).toBeNull();
  });

  it('accepts added elements and files', () => {
    const job = edited((job) => {
      job.look.layout.elements.push({
        ...job.look.layout.elements[15]!,
        id: 'custom-1',
        options: { showFc: false },
        scenes: ['gameplay', 'results'],
        rotation: -30,
        opacity: 0.4,
      });
      job.look.layout.elements.push({
        ...job.look.layout.elements[15]!,
        id: 'custom-2',
        type: 'image',
        styleId: 'builtin:image.plain',
        options: { file: 'b'.repeat(64), fit: 'cover' },
        rect: { x: 10, y: 10, width: 300, height: 200 },
      });
      job.look.assets = [{ sha256: 'b'.repeat(64), type: 'gif', name: 'clip.gif' }];
    });
    expect(checkExportJob(job)).toBeNull();
  });

  it('takes the loudness the preview measured, which is optional, and checks it', () => {
    const KEY = 'ab'.repeat(32);
    const job = sampleExportJob();
    expect(checkExportJob({ ...job, loudness: { key: KEY, lufs: -17.5, peak: 0.8 } })).toBeNull();
    expect(checkExportJob({ ...job, loudness: { key: KEY, lufs: null, peak: 0 } })).toBeNull();
    expect(checkExportJob({ ...job, loudness: null })).toBeNull();
    expect(checkExportJob(job)).toBeNull();
    for (const bad of [
      { key: 'short', lufs: -17.5, peak: 0.8 },
      { key: KEY, lufs: 'loud', peak: 0.8 },
      { key: KEY, lufs: -17.5, peak: -1 },
      { key: KEY, lufs: -17.5 },
      { key: KEY, lufs: -17.5, peak: 0.8, extra: 1 },
    ]) {
      expect(checkExportJob({ ...job, loudness: bad }), JSON.stringify(bad)).toMatch(/^loudness/);
    }
  });

  it('reads the loudness of a project file by the same check as the job: what the job would refuse is not read', () => {
    const KEY = 'ab'.repeat(32);
    const cases: [unknown, boolean][] = [
      [{ key: KEY, lufs: -17.5, peak: 0.8 }, true],
      [{ key: KEY, lufs: null, peak: 0 }, true],
      [{ key: KEY, lufs: -200, peak: 1e6 }, true],
      [{ key: KEY, lufs: 101, peak: 0.8 }, false],
      [{ key: KEY, lufs: -17.5, peak: 1e6 + 1 }, false],
      [{ key: KEY, lufs: -17.5, peak: -0.1 }, false],
      [{ key: 'short', lufs: -17.5, peak: 0.8 }, false],
      [{ key: KEY, lufs: -17.5 }, false],
      ['text', false],
      [null, false],
    ];
    for (const [value, valid] of cases) {
      expect(readExportLoudness(value) !== null, JSON.stringify(value)).toBe(valid);
      expect(
        checkExportJob({ ...sampleExportJob(), loudness: value }) === null,
        JSON.stringify(value),
      ).toBe(valid || value === null);
    }
  });
});
