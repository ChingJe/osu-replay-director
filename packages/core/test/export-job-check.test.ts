import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD_QUERY, boardQueryToOptions } from '../src/widgets/board-query.ts';
import { EMPTY_ONLINE, sampleOnline } from '../../../test-support/scene-data.ts';
import { sampleExportJob, sampleReplayJob } from '../../../test-support/export-job.ts';
import {
  CLASSIC_THEME,
  EXPORT_JOB_VERSION,
  OUTPUT_RESOLUTIONS,
  builtinSceneChoices,
  checkExportJob,
  parseExportJob,
  placeCardIds,
  readExportLoudness,
} from '../src/index.ts';
import type { ExportJob, OsuScore } from '../src/index.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import type { ElementClipType } from '../src/edit/edit-timeline.ts';
import { newElementLook } from '../src/edit/element-look.ts';
import { cardClipsOf } from '../src/edit/card-look.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { playfieldClipsOf } from '../src/edit/playfield-look.ts';
import { element, videoTrack } from './edit-fixtures.ts';

describe('parseExportJob', () => {
  it('takes a valid current job as it is', () => {
    for (const job of [sampleExportJob(), sampleReplayJob()]) {
      expect(parseExportJob(job)).toEqual({ job });
    }
  });

  it('reports what is wrong with a job of the current version', () => {
    const job = sampleExportJob();
    playfieldClipsOf(job.timeline)[0]!.look.cursorSize = 9;
    expect(parseExportJob(job)).toEqual({
      error: 'timeline.video[1].clips[0].look.cursorSize must be a number from 0.5 to 2',
    });
    expect(parseExportJob(null)).toEqual({ error: 'job must be an object' });
  });

  it('refuses a job of any other version, saying whether a newer or an earlier one made it', () => {
    expect(EXPORT_JOB_VERSION).toBe(2);
    for (const version of [0, 1, 4, 99]) {
      expect(parseExportJob({ ...sampleExportJob(), version })).toEqual({
        error:
          version > EXPORT_JOB_VERSION
            ? 'This export was made by a newer version of osu-replay-director. Update the app to open it.'
            : 'This export was made by an earlier version of osu-replay-director. Make it again from the studio.',
      });
    }
    // Whatever else the job holds: a job of another version is not read, not even to say what is wrong with it.
    expect(parseExportJob({ version: 4, timeline: { clips: [], spans: [] } })).toEqual({
      error:
        'This export was made by a newer version of osu-replay-director. Update the app to open it.',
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
  it('names the Arc card of each scene, every option at its default', () => {
    expect(builtinSceneChoices()).toEqual({
      playerCard: {
        styleId: 'builtin:playerCard.arc',
        options: {
          accent: 'accent',
          showMods: true,
          countryAs: 'flag',
          cover: true,
          badges: true,
          playCount: true,
          facts: true,
          exit: 'rewind',
        },
        theme: CLASSIC_THEME,
      },
      beatmapCard: {
        styleId: 'builtin:beatmapCard.arc',
        options: { accent: 'accent', showMods: true, chart: true, facts: true, exit: 'rewind' },
        theme: CLASSIC_THEME,
      },
      results: {
        styleId: 'builtin:results.arc',
        options: {
          accent: 'accent',
          showMods: true,
          topPlays: true,
          ppSource: true,
          credit: true,
          ...boardQueryToOptions(DEFAULT_BOARD_QUERY),
          exit: 'rewind',
        },
        theme: CLASSIC_THEME,
      },
    });
  });
});

describe('the sample jobs', () => {
  it('are valid and carry every option value, so that later defaults do not change a queued job', () => {
    for (const job of [sampleExportJob(), sampleReplayJob()])
      expect(checkExportJob(job)).toBeNull();
    const job = sampleExportJob();
    const options = Object.fromEntries(
      job.timeline.video.flatMap((track) =>
        track.clips.flatMap((clip) => (clip.kind === 'element' ? [[clip.type, clip.options]] : [])),
      ),
    );
    expect(options.leaderboard).toEqual({
      rows: 5,
      order: 'pp',
      boardSize: '100',
      listMode: 'follow',
      anchor: 'bottom',
      scrollTime: 300,
      modsMode: 'global',
      modsCombos: '',
      modsHd: true,
      modsSd: true,
      modsPf: true,
      scoresFrom: 'osuWebsite',
      showMods: true,
    });
    expect(options.pp).toEqual({ showFc: true });
    expect(options.keys).toEqual({ counts: true });
    expect(options.hitError).toEqual({ ur: true });
    const partial = sampleExportJob();
    const at = clipPath(partial, 'leaderboard');
    at.clip.options = { rows: 5 };
    expect(checkExportJob(partial)).toBe(`${at.path}.options.order must be present`);
  });

  it('share nothing between calls', () => {
    const job = sampleReplayJob();
    job.video.motionBlur.frames = 3;
    job.timeline.video[2]!.disabled = true;
    if (job.source.kind === 'replay') job.source.beatmap.md5 = 'f'.repeat(32);
    expect(sampleReplayJob().video.motionBlur.frames).toBe(8);
    expect(sampleReplayJob().source.beatmap.md5).not.toBe('f'.repeat(32));
  });
});

describe("the library's replays of a job", () => {
  const ROW = {
    id: `r:${'ab'.repeat(16)}`,
    name: 'Fake Player',
    source: 'imported',
    client: 'stable',
    score: 1_000_000,
    accuracy: 0.98,
    combo: 300,
    misses: 1,
    mods: ['HD'],
    grade: 'A',
    pp: 123.4,
  } as const;

  /** The replay job with its leaderboard clip taking its scores from `from`, and `local` kept. */
  function jobFrom(from: string | undefined, local?: unknown): ExportJob {
    const job = { ...sampleReplayJob(), online: sampleOnline() } as ExportJob;
    if (from !== undefined) {
      Object.assign(clipPath(job, 'leaderboard').clip.options, { scoresFrom: from });
    }
    return local === undefined ? job : ({ ...job, local } as ExportJob);
  }

  it('are kept exactly when a clip lists them: Local or Both needs them, the website does not', () => {
    expect(checkExportJob(jobFrom('osuWebsite'))).toBeNull();
    expect(checkExportJob(jobFrom(undefined))).toBeNull();
    expect(checkExportJob(jobFrom('local'))).toBe(
      'local must be present when a clip lists local replays',
    );
    expect(checkExportJob(jobFrom('both'))).toBe(
      'local must be present when a clip lists local replays',
    );
    for (const from of ['local', 'both']) {
      expect(checkExportJob(jobFrom(from, { rows: [ROW] }))).toBeNull();
      expect(checkExportJob(jobFrom(from, { rows: [] }))).toBeNull();
      expect(parseExportJob(jobFrom(from, { rows: [ROW] }))).toEqual({
        job: jobFrom(from, { rows: [ROW] }),
      });
    }
    // Rows nothing draws are not kept; a null stands for none.
    expect(checkExportJob(jobFrom('osuWebsite', { rows: [ROW] }))).toBe(
      'local must be left out when no clip lists local replays',
    );
    expect(checkExportJob(jobFrom('osuWebsite', null))).toBeNull();
    expect(checkExportJob(jobFrom('local', null))).toBe(
      'local must be present when a clip lists local replays',
    );
  });

  it('are checked: a row that is not what a replay gives is refused with its path', () => {
    expect(checkExportJob(jobFrom('local', { rows: [{ ...ROW, id: 'x' }] }))).toMatch(
      /^local\.rows\[0\]\.id must be/,
    );
    expect(checkExportJob(jobFrom('local', { rows: [ROW, ROW] }))).toMatch(
      /^local\.rows\[1\]\.id must be/,
    );
    expect(checkExportJob(jobFrom('local', {}))).toBe('local.rows must be present');
  });

  it('are the only thing a board of Local asks of the job: it needs no board of the website', () => {
    // A leaderboard of a custom filter needs the website's board of that filter...
    const custom = (from: string, local?: unknown) => {
      const job = jobFrom(from, local);
      Object.assign(clipPath(job, 'leaderboard').clip.options, {
        modsMode: 'custom',
        modsCombos: 'HR',
      });
      return job;
    };
    expect(checkExportJob(custom('osuWebsite'))).toBe(
      'online.boards must be a board for every mods filter and order the clips ask for',
    );
    expect(checkExportJob(custom('both', { rows: [] }))).toBe(
      'online.boards must be a board for every mods filter and order the clips ask for',
    );
    // ...and one that lists replays alone needs none.
    expect(checkExportJob(custom('local', { rows: [ROW] }))).toBeNull();
  });
});

describe('the boards a job keeps for its cards', () => {
  /** The replay job with the options `options` set on its results card. */
  function jobWithCard(options: Record<string, unknown>): ExportJob {
    const job = { ...sampleReplayJob(), online: sampleOnline() } as ExportJob;
    Object.assign(cardPath(job, 'results').clip.options, options);
    return job;
  }

  it('need not hold the board of a card: the card may draw no place, which the job cannot tell', () => {
    // The job keeps the global board by pp (the leaderboard's); the card asks for the one by score.
    expect(checkExportJob(jobWithCard({ order: 'score', modsMode: 'replay' }))).toBeNull();
    // A leaderboard clip's board is still required.
    const job = jobWithCard({});
    Object.assign(clipPath(job, 'leaderboard').clip.options, {
      order: 'score',
      modsMode: 'replay',
    });
    expect(checkExportJob(job)).toBe(
      'online.boards must be a board for every mods filter and order the clips ask for',
    );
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

  it('takes a score whose player has no name, as the website gives some', () => {
    const online = sampleOnline();
    online.boards[0]!.scores![0]!.user.username = '';
    online.topPlays![0]!.user.username = '';
    expect(checkExportJob({ ...sampleReplayJob(), online })).toBeNull();
  });

  it('takes a profile with no pp or accuracy, and one with numbers, as jobs kept before have', () => {
    const job = (change: object) => {
      const online = sampleOnline();
      online.player = { ...online.player!, ...change } as typeof online.player;
      return { ...sampleReplayJob(), online };
    };
    expect(checkExportJob(job({ pp: null, accuracy: null }))).toBeNull();
    expect(checkExportJob(job({ pp: 9872.4, accuracy: 0.98413 }))).toBeNull();
    // Only a number in range or null: a text or an out-of-range figure is still refused.
    expect(checkExportJob(job({ pp: '9872' }))).not.toBeNull();
    expect(checkExportJob(job({ accuracy: 1.5 }))).not.toBeNull();
    expect(parseExportJob(job({ pp: null }))).toEqual({ job: job({ pp: null }) });
  });

  it('is bounded as a whole: a valid job of the largest parts is refused', () => {
    const online = sampleOnline();
    const scores = (score: OsuScore) => Array.from({ length: 100 }, () => structuredClone(score));
    online.boards[0]!.scores = scores(online.boards[0]!.scores![0]!);
    online.topPlays = scores(online.topPlays![0]!);
    const job = { ...sampleReplayJob(), online };
    // Full lists of plain scores: under 1 MB, well within.
    expect(JSON.stringify(job).length).toBeLessThan(1024 * 1024);
    expect(parseExportJob(job)).toEqual({ job });
    const settings = Object.fromEntries(
      Array.from({ length: 16 }, (_, index) => [`${index}`.padEnd(64, 'n'), 'v'.repeat(64)]),
    );
    const mods = Array.from({ length: 32 }, () => ({ acronym: 'DA', settings }));
    for (const score of [...online.boards[0]!.scores!, ...online.topPlays]) score.mods = mods;
    expect(checkExportJob(job)).toBeNull();
    expect(parseExportJob(job)).toEqual({ error: 'job must be at most 8 MB as JSON' });
  });

  it('refuses a snapshot with a field wrong, missing or out of range', () => {
    // biome-ignore lint/suspicious/noExplicitAny: the cases damage the snapshot in ways its type forbids.
    type Damaged = Record<string, any>;
    const wrong: [(online: Damaged) => void, string][] = [
      [
        (o) => (o.boards[0].scores[0].pp = -1),
        'online.boards[0].scores[0].pp must be a number from 0 to 1000000',
      ],
      [
        (o) => (o.boards[0].scores[0].accuracy = 1.5),
        'online.boards[0].scores[0].accuracy must be a number from 0 to 1',
      ],
      [
        (o) => (o.boards[0].scores[0].maxCombo = 2.5),
        'online.boards[0].scores[0].maxCombo must be a whole number',
      ],
      [
        (o) => delete o.boards[0].scores[0].statistics.miss,
        'online.boards[0].scores[0].statistics.miss must be present',
      ],
      [
        (o) => (o.boards[0].scores[0].rank = 'Z'),
        'online.boards[0].scores[0].rank must be one of XH, X, SH, S, A, B, C, D, F',
      ],
      [
        (o) => (o.boards[0].scores[0].user.avatarUrl = 'https://elsewhere.example/1.png'),
        'online.boards[0].scores[0].user.avatarUrl must be a picture of the website’s image host',
      ],
      [
        (o) => (o.boards[0].scores[0].extra = 1),
        'online.boards[0].scores[0] must be an object with the fields scoreId, legacyScoreId, user, beatmapId, mods, statistics, maxCombo, accuracy, rank, pp, totalScore, legacyTotalScore, endedAt, passed, hasReplay',
      ],
      [
        (o) => (o.boards[0].scores = Array.from({ length: 101 }, () => o.boards[0].scores[0])),
        'online.boards[0].scores must be a list of at most 100 entries',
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
        (o) =>
          (o.boards[0].scores[0].mods = [{ acronym: 'DA', settings: { name: 'x'.repeat(65) } }]),
        'online.boards[0].scores[0].mods[0].settings.name must be a number, true, false or text of at most 64 characters',
      ],
      [
        (o) =>
          (o.boards[0].scores[0].mods = [{ acronym: 'DA', settings: { ['x'.repeat(65)]: 1 } }]),
        'online.boards[0].scores[0].mods[0].settings must be settings named in at most 64 characters',
      ],
    ];
    for (const [change, error] of wrong) {
      const online = sampleOnline() as unknown as Damaged;
      change(online);
      expect(checkExportJob({ ...sampleReplayJob(), online }), error).toBe(error);
    }
  });
});

/** The first element clip of `type` in the job's time line, and its path in the job. */
function clipPath(job: ExportJob, type: ElementClipType) {
  for (const [t, track] of job.timeline.video.entries()) {
    for (const [c, clip] of track.clips.entries()) {
      if (clip.kind === 'element' && clip.type === type) {
        return { clip, path: `timeline.video[${t}].clips[${c}]` };
      }
    }
  }
  throw new Error(`no ${type} clip`);
}

/** The first card of `scene` in a job's time line, and its path. */
function cardPath(job: ExportJob, scene: SceneKind) {
  for (const [t, track] of job.timeline.video.entries()) {
    for (const [c, clip] of track.clips.entries()) {
      if (clip.kind === 'scene' && clip.scene === scene) {
        return { clip, path: `timeline.video[${t}].clips[${c}]` };
      }
    }
  }
  throw new Error(`no ${scene} card`);
}

/** A track of one image clip of `file` (no file when empty), at its look's defaults. */
function pictureTrack(file: string, id = 'picture') {
  const look = newElementLook(
    'image',
    file === '' ? null : { sha256: file, type: 'png', name: 'x.png' },
  )!;
  return videoTrack(id, [element(`${id}-1`, 'image', 0, 1000, look)]);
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
        'source.skipIntro must be true or false',
        edited((job) => Object.assign(job.source, { skipIntro: undefined })),
      ],
      [
        'styleId must be a style this version has',
        edited((job) => (clipPath(job, 'score').clip.styleId = 'builtin:score.neon')),
      ],
      [
        '.options.showFc must be a valid boolean option',
        edited((job) => (clipPath(job, 'pp').clip.options = { showFc: 1 })),
      ],
      [
        '.theme.accent must be a colour',
        edited((job) => (clipPath(job, 'pp').clip.theme.accent = '#FFF')),
      ],
      [
        '.theme.accent must be a colour',
        edited((job) => (cardPath(job, 'results').clip.theme.accent = '#FFF')),
      ],
      [
        'styleId must be a style of results',
        edited((job) => (cardPath(job, 'results').clip.styleId = 'builtin:playerCard.block')),
      ],
      [
        // The card's style is registered, like an element's.
        'styleId must be a style this version has',
        edited((job) => (cardPath(job, 'results').clip.styleId = 'builtin:results.neon')),
      ],
      [
        // A job made before the cards were styles of their own has them in `look.scenes`.
        'look must be an object with the fields',
        edited((job) => Object.assign(job.look, { scenes: {} })),
      ],
      [
        '.options.big must be an option of the style',
        edited((job) => Object.assign(cardPath(job, 'results').clip.options, { big: true })),
      ],
      [
        'must be present',
        edited((job) => Reflect.deleteProperty(cardPath(job, 'playerCard').clip.options, 'cover')),
      ],
      [
        '.options must be present',
        edited((job) => Reflect.deleteProperty(cardPath(job, 'results').clip, 'options')),
      ],
      [
        'look.assets[1].sha256 must be a file not listed before',
        edited((job) => {
          const asset = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'logo.png' };
          job.look.assets = [asset, { ...asset }];
        }),
      ],
      [
        'look.assets[0] must be a file a clip or a sound clip uses',
        edited((job) => {
          job.look.assets = [{ sha256: 'a'.repeat(64), type: 'png', name: 'logo.png' }];
        }),
      ],
      [
        ".options must be a file of the job's assets",
        edited((job) => job.timeline.video.push(pictureTrack('c'.repeat(64)))),
      ],
      [
        'look.assets[0].type must be a kind of file its option takes',
        edited((job) => {
          job.timeline.video.push(pictureTrack('c'.repeat(64)));
          job.look.assets = [{ sha256: 'c'.repeat(64), type: 'webm', name: 'x.webm' }];
        }),
      ],
      [
        '.type must be',
        edited((job) => {
          (clipPath(job, 'score').clip as { type: string }).type = 'playfield';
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

  it('takes the sizes of the shape of its time line, and no others', () => {
    const sized = (shape: unknown, width: number, height: number) =>
      checkExportJob(
        edited((job) => {
          if (shape !== undefined) Object.assign(job.timeline, { shape });
          Object.assign(job.video, { width, height });
        }),
      );
    for (const { width, height } of OUTPUT_RESOLUTIONS) {
      expect(sized(undefined, width, height)).toBeNull();
      expect(sized('vertical', height, width)).toBeNull();
      expect(sized(undefined, height, width)).toBe(
        'video.width must be with height one of 1280x720, 1920x1080, 2560x1440, 3840x2160',
      );
      expect(sized('vertical', width, height)).toBe(
        'video.width must be with height one of 720x1280, 1080x1920, 1440x2560, 2160x3840',
      );
    }
    expect(sized('round', 1920, 1080)).toMatch(/^timeline\.shape /);
  });

  it('checks the range of a part of the video', () => {
    const withRange = (range: unknown): unknown =>
      edited((job) => Object.assign(job.output, { range }));
    expect(checkExportJob(withRange({ start: 10_000, end: 20_000 }))).toBeNull();
    expect(checkExportJob(withRange({ start: 10_000, end: 20_000, fadeMs: 0 }))).toContain(
      'output.range must be an object with the fields start, end',
    );
    expect(checkExportJob(withRange(null))).toBeNull();
  });

  it('lists the file of a disabled clip too, which can be enabled', () => {
    const hidden = pictureTrack('c'.repeat(64));
    hidden.disabled = true;
    expect(checkExportJob(edited((job) => job.timeline.video.push(hidden)))).toContain(
      ".options must be a file of the job's assets",
    );
    expect(
      checkExportJob(
        edited((job) => {
          job.timeline.video.push(hidden);
          job.look.assets = [{ sha256: 'c'.repeat(64), type: 'png', name: 'x.png' }];
        }),
      ),
    ).toBeNull();
  });

  it('accepts added clips and files', () => {
    const job = edited((job) => {
      const pp = clipPath(job, 'pp').clip;
      job.timeline.video.push(
        videoTrack('custom-1', [
          element('custom-1-1', 'pp', 0, 1000, {
            options: { ...pp.options, showFc: false },
            replay: { inPoint: 1000 },
          }),
        ]),
      );
      const look = newElementLook('image', {
        sha256: 'b'.repeat(64),
        type: 'gif',
        name: 'clip.gif',
      })!;
      job.timeline.video.push(
        videoTrack('custom-2', [
          element('custom-2-1', 'image', 0, 1000, {
            ...look,
            options: { ...look.options, fit: 'cover' },
          }),
        ]),
      );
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

describe('the cards a job records as drawing the play’s place', () => {
  const cardIds = (job: ExportJob): string[] => cardClipsOf(job.timeline).map((card) => card.id);

  it('is accepted when it lists cards of the time line once each, or none, or is left out', () => {
    const job = sampleReplayJob();
    const [first, ...rest] = cardIds(job);
    expect(first).toBeDefined();
    expect(checkExportJob(job)).toBeNull();
    for (const placeCards of [[], [first!], [first!, ...rest]]) {
      expect(checkExportJob({ ...job, placeCards })).toBeNull();
    }
  });

  it('is refused when malformed: not a list, an entry that is no card of the time line, a repeat', () => {
    const job = sampleReplayJob();
    const [first] = cardIds(job);
    const element = elementClipsOf(job.timeline)[0]!.id;
    const mistake = 'the id of a card clip of the timeline, listed once';
    expect(checkExportJob({ ...job, placeCards: first })).toBe(
      'placeCards must be a list of at most 2000 entries',
    );
    expect(checkExportJob({ ...job, placeCards: [7] })).toBe(`placeCards[0] must be ${mistake}`);
    expect(checkExportJob({ ...job, placeCards: ['nothing'] })).toBe(
      `placeCards[0] must be ${mistake}`,
    );
    // An element clip is not a card.
    expect(checkExportJob({ ...job, placeCards: [element] })).toBe(
      `placeCards[0] must be ${mistake}`,
    );
    expect(checkExportJob({ ...job, placeCards: [first, first] })).toBe(
      `placeCards[1] must be ${mistake}`,
    );
    expect(checkExportJob({ ...job, placeCards: null })).not.toBeNull();
  });
});

describe('the cards a job records', () => {
  it('are those a judgement says draw the play’s place', () => {
    const job = sampleReplayJob();
    const [a] = cardClipsOf(job.timeline);
    expect(placeCardIds(job.timeline, (card) => card.id !== a!.id)).not.toContain(a!.id);
    expect(placeCardIds(job.timeline, () => true)).toEqual(
      cardClipsOf(job.timeline).map((card) => card.id),
    );
    expect(placeCardIds(job.timeline, () => false)).toEqual([]);
  });
});
