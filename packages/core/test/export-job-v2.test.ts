import { describe, expect, it } from 'vitest';
import { completeLegacy } from '../../../test-support/legacy-layout.ts';
import { EMPTY_ONLINE, sampleOnline } from '../../../test-support/scene-data.ts';
import {
  sampleExportJob,
  sampleExportJobV1,
  sampleReplayJob,
  sampleReplayJobV1,
} from '../../../test-support/export-job.ts';
import {
  DEFAULT_TRANSITION,
  builtinSceneTemplate,
  checkExportJob,
  migrateExportJob,
  parseExportJob,
  programFromTimeline,
  resolvedLook,
} from '../src/index.ts';
import type {
  ExportJob,
  ExportJobV1,
  OsuScore,
  PlacedElement,
  ResolvedLook,
} from '../src/index.ts';
import { legacyFromLayout } from '../src/layout/legacy-elements.ts';
import { LEFT_PLAYER_CARD, builtinSceneLooks } from '../src/scenes/scene-styles.ts';

/** A job's source as versions 1 to 3 had it: no date of Auto's play, no zone of the date. */
function undated(source: ExportJob['source']): Record<string, unknown> & ExportJobV1['source'] {
  const copy = structuredClone(source) as Record<string, unknown>;
  delete copy.playedAt;
  delete copy.utcOffset;
  return copy as Record<string, unknown> & ExportJobV1['source'];
}

/** A job's fields as versions 2 to 4 had them: nothing of the website. */
function older(job: ExportJob): Omit<ExportJob, 'online'> {
  const { online: _version5, ...rest } = structuredClone(job);
  return rest;
}

/** A version 1 job with every switch of its look given. */
type ExportJobView = ExportJobV1 & { look: ResolvedLook };

/**
 * The version 1 job a job stands for: what it keeps of version 1 (the built-in elements'
 * visibility and boxes, the accent, the intro cards' alignment, the program). Migrating a
 * version 1 job and taking this back must give the job that was migrated.
 */
function exportJobView(job: ExportJob): ExportJobView {
  // Version 1 had no such switch: its jobs use the beatmap's skin elements.
  const { ignoreBeatmapSkin: _version3, ...gameplay } = job.look.gameplay;
  // Nor did it date Auto's play, or write the date in a zone of its own.
  const source = undated(job.source);
  return {
    version: 1,
    source,
    look: {
      skinId: job.look.skinId,
      ...gameplay,
      elements: legacyFromLayout(job.look.layout),
      scenes: {
        accent: job.look.theme.accent,
        align: job.look.scenes.playerCard.styleId === LEFT_PLAYER_CARD ? 'left' : 'center',
      },
    },
    program: programFromTimeline(job.timeline),
    video: structuredClone(job.video),
    audio: { ...job.audio },
    output: { ...job.output },
  };
}

/** What the renderer read of a version 1 job before migration existed. */
function asRendered(job: ExportJobV1): ExportJobView {
  const look = resolvedLook(job.look);
  const segments = job.program.segments.map((segment, index, all) =>
    // The last segment's transition is never played.
    index === all.length - 1 ? { ...segment, transition: { ...DEFAULT_TRANSITION } } : segment,
  );
  return {
    ...job,
    look: { ...look, elements: completeLegacy(look.elements) },
    program: { ...job.program, segments },
  };
}

/** Version 1 jobs with every kind of look and program. */
function v1Jobs(): ExportJobV1[] {
  const jobs: ExportJobV1[] = [sampleExportJobV1(), sampleReplayJobV1()];
  const older = sampleExportJobV1();
  for (const key of [
    'automaticCursorSize',
    'skipIntro',
    'ignoreBeatmapHitsounds',
    'ignoreBeatmapColours',
  ] as const) {
    Reflect.deleteProperty(older.look, key);
  }
  jobs.push(older);
  const left = sampleReplayJobV1();
  left.look.scenes = { accent: '#ff8800', align: 'left' };
  left.look.elements = {
    skinScore: { visible: false },
    leaderboard: { visible: true, rect: { x: 1, y: 2, width: 300, height: 200 } },
    removedWidget: { visible: true },
  };
  left.program.failure = { ...left.program.failure, style: 'classic', continueToOutro: true };
  left.program.intro.playerCard.enabled = false;
  left.program.outro.music = 'none';
  jobs.push(left);
  return jobs;
}

describe('migrateExportJob', () => {
  it('makes valid jobs that draw what the version 1 jobs drew', () => {
    for (const v1 of v1Jobs()) {
      const job = migrateExportJob(v1);
      expect(checkExportJob(job)).toBeNull();
      expect(job.look.gameplay.ignoreBeatmapSkin).toBe(false);
      expect(exportJobView(job)).toEqual(asRendered(v1));
      // The view of a view's job is the same view.
      expect(exportJobView(migrateExportJob(exportJobView(job)))).toEqual(exportJobView(job));
    }
  });

  it('carries every option value, so that later defaults do not change a queued job', () => {
    const job = migrateExportJob(sampleExportJobV1());
    const options = Object.fromEntries(job.look.layout.elements.map((e) => [e.id, e.options]));
    expect(options.leaderboard).toEqual({ rows: 5, order: 'pp' });
    expect(options.pp).toEqual({ showFc: true });
    expect(options.keys).toEqual({ counts: true });
    expect(options.hitError).toEqual({ ur: true });
    const partial = migrateExportJob(sampleExportJobV1());
    partial.look.layout.elements.find((e) => e.id === 'leaderboard')!.options = { rows: 5 };
    expect(checkExportJob(partial)).toBe('look.layout.elements[19].options.order must be present');
  });

  it('carries the scene style as the theme and the scene styles', () => {
    const [, , , left] = v1Jobs();
    const job = migrateExportJob(left!);
    expect(job.look.theme.accent).toBe('#ff8800');
    expect(job.look.theme.baseId).toBe('classic');
    expect(job.look.scenes.playerCard.styleId).toBe('builtin:playerCard.left');
    expect(job.look.scenes.beatmapCard.styleId).toBe('builtin:beatmapCard.left');
    expect(job.look.scenes.failCard.styleId).toBe('builtin:failCard.failed');
    expect(job.look.scenes.results.template.kind).toBe('results');
    expect(job.look.assets).toEqual([]);
    expect(job.look.layout.elements.some((element) => element.id === 'removedWidget')).toBe(false);
    const sample = migrateExportJob(sampleExportJobV1());
    expect(sample.look.scenes.failCard.styleId).toBe('builtin:failCard.partial');
  });

  it('carries the templates the renderer drew for the scene style and failure style', () => {
    for (const align of ['center', 'left'] as const) {
      for (const failureStyle of ['classic', 'freeze'] as const) {
        const looks = builtinSceneLooks({ align }, failureStyle);
        for (const kind of ['playerCard', 'beatmapCard', 'results', 'failCard'] as const) {
          expect(looks[kind].template).toEqual(builtinSceneTemplate(kind, { failureStyle, align }));
        }
      }
    }
  });

  it('shares nothing with the version 1 job', () => {
    const v1 = sampleReplayJobV1();
    const job = migrateExportJob(v1);
    job.video.motionBlur.frames = 3;
    job.look.layout.elements[1]!.visible = false;
    if (job.source.kind === 'replay') job.source.beatmap.md5 = 'f'.repeat(32);
    expect(v1.video.motionBlur.frames).toBe(8);
    expect(v1.source.beatmap.md5).not.toBe('f'.repeat(32));
  });
});

describe('parseExportJob', () => {
  it('migrates valid version 1 jobs and takes current ones as they are', () => {
    const v1 = sampleExportJobV1();
    expect(parseExportJob(v1)).toEqual({ job: migrateExportJob(v1) });
    const current = sampleExportJob();
    const parsed = parseExportJob(current);
    expect(parsed).toEqual({ job: current });
  });

  it("reports a version 1 job's problem as version 1 sees it", () => {
    const v1 = sampleExportJobV1();
    v1.look.cursorSize = 9;
    expect(parseExportJob(v1)).toEqual({ error: 'look.cursorSize must be a number from 0.5 to 2' });
    expect(parseExportJob({ ...sampleExportJob(), version: 6 })).toEqual({
      error: 'job.version must be 5',
    });
    expect(parseExportJob(null)).toEqual({ error: 'job must be an object' });
  });

  /** A job of version 2: the current one without the beatmap skin switch. */
  function version2Job(): Record<string, unknown> {
    const job = sampleReplayJob();
    const { ignoreBeatmapSkin: _version3, ...gameplay } = job.look.gameplay;
    const look = { ...job.look, gameplay };
    return { ...older(job), version: 2, source: undated(job.source), look };
  }

  it("migrates a version 2 job to the beatmap's skin elements used", () => {
    const expected = sampleReplayJob();
    expected.look.gameplay.ignoreBeatmapSkin = false;
    expect(parseExportJob(version2Job())).toEqual({ job: expected });
  });

  it("reports a version 2 job's problems, and the switch it did not have", () => {
    const job = version2Job();
    (job.look as { skinId: unknown }).skinId = 7;
    expect(parseExportJob(job)).toEqual({
      error: 'look.skinId must be a text of 1 to 512 characters',
    });
    const named = version2Job();
    (named.look as { gameplay: Record<string, unknown> }).gameplay.ignoreBeatmapSkin = true;
    expect(parseExportJob(named)).toEqual({
      error: 'look.gameplay.ignoreBeatmapSkin is not a field of a version 2 job',
    });
    expect(parseExportJob({ ...version2Job(), look: null })).toEqual({
      error: 'look must be an object',
    });
  });

  /** A job of version 3: the current one without the date of Auto's play. */
  function version3Job(): Record<string, unknown> {
    const job = sampleExportJob();
    if (job.source.kind !== 'auto') throw new Error('the sample job is Auto');
    return { ...older(job), version: 3, source: undated(job.source), look: job.look };
  }

  it('migrates a version 3 Auto job undated, and a replay job as it is', () => {
    expect(parseExportJob(version3Job())).toEqual({ job: sampleExportJob() });
    const replay = sampleReplayJob();
    const replayV3 = {
      ...older(replay),
      version: 3,
      source: undated(replay.source),
      look: replay.look,
    };
    expect(parseExportJob(replayV3)).toEqual({ job: replay });
    // A version 2 Auto job goes through both steps.
    const { ignoreBeatmapSkin: _version3, ...gameplay } = sampleExportJob().look.gameplay;
    const v2 = version3Job();
    expect(
      parseExportJob({ ...v2, version: 2, look: { ...(v2.look as object), gameplay } }),
    ).toEqual({ job: sampleExportJob() });
    const dated = { ...version3Job(), source: { ...sampleExportJob().source, playedAt: 1 } };
    expect(parseExportJob(dated)).toEqual({
      error: 'source.playedAt is not a field of a version 3 job',
    });
    // Named against the version the job was written in.
    const datedV2 = { ...dated, version: 2, look: { ...(v2.look as object), gameplay } };
    expect(parseExportJob(datedV2)).toEqual({
      error: 'source.playedAt is not a field of a version 2 job',
    });
  });

  it("checks the date of a current Auto job's play", () => {
    const job = sampleExportJob() as ExportJob & { source: { playedAt: unknown } };
    job.source.playedAt = Date.UTC(2026, 9, 31);
    expect(checkExportJob(job)).toBeNull();
    for (const wrong of [-1, 1.5, '2026-10-31', Number.NaN]) {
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

  it('migrates a version 3 job to the zone of the computer that makes the video', () => {
    const replay = sampleReplayJob();
    const look = replay.look;
    const migrated = parseExportJob({
      ...older(replay),
      version: 3,
      source: undated(replay.source),
      look,
    });
    expect('job' in migrated && migrated.job.source.utcOffset).toBeNull();
    const zoned = {
      ...older(replay),
      version: 3,
      source: { ...undated(replay.source), utcOffset: 60 },
      look,
    };
    expect(parseExportJob(zoned)).toEqual({
      error: 'source.utcOffset is not a field of a version 3 job',
    });
  });
});

describe("the website's data of a job", () => {
  it('migrates a version 4 job to ask the website when it is made', () => {
    for (const job of [sampleExportJob(), sampleReplayJob()]) {
      expect(job.online).toBeNull();
      expect(parseExportJob({ ...older(job), version: 4 })).toEqual({ job });
    }
    const listed = { ...sampleReplayJob(), version: 4 };
    expect(parseExportJob(listed)).toEqual({
      error: 'online is not a field of a version 4 job',
    });
    // Older jobs go through every step.
    expect(parseExportJob(sampleExportJobV1())).toEqual({ job: sampleExportJob() });
  });

  it('takes a whole snapshot, every part checked', () => {
    const job = { ...sampleReplayJob(), online: sampleOnline() };
    expect(parseExportJob(job)).toEqual({ job });
    expect(checkExportJob({ ...job, online: EMPTY_ONLINE })).toBeNull();
    const { online: _gone, ...without } = job;
    expect(checkExportJob(without)).toBe('job.online must be present');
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
        edited((job) => (job.look.scenes.results.styleId = 'builtin:playerCard.left')),
      ],
      [
        'look.scenes.results.template.kind must be results',
        edited((job) => (job.look.scenes.results.template = job.look.scenes.playerCard.template)),
      ],
      [
        'look.scenes.failCard must be present',
        edited((job) => Reflect.deleteProperty(job.look.scenes, 'failCard')),
      ],
      [
        'look.assets[1].sha256 must be a file not listed before',
        edited((job) => {
          const asset = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'logo.png' };
          job.look.assets = [asset, { ...asset }];
        }),
      ],
      [
        'look.assets[0] must be a file the layout uses',
        edited((job) => {
          job.look.assets = [{ sha256: 'a'.repeat(64), type: 'png', name: 'logo.png' }];
        }),
      ],
      [
        'look.assets must be a list with every file the layout uses',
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
        'timeline.spans[0].elementId must be an element of the layout',
        edited((job) =>
          job.timeline.spans.push({ elementId: 'nowhere', clipId: 'results', start: 0, end: null }),
        ),
      ],
      [
        'timeline.clips[0] must be the playerCard clip',
        edited((job) => job.timeline.clips.shift()),
      ],
      ['video.fps must be one of', edited((job) => Object.assign(job.video, { fps: 50 }))],
    ];
    for (const [message, job] of cases) expect(checkExportJob(job)).toContain(message);
  });

  it('lists no file of a hidden element, which the video never draws', () => {
    const hidden = { ...pictureElement('c'.repeat(64)), visible: false };
    expect(checkExportJob(edited((job) => job.look.layout.elements.push(hidden)))).toBeNull();
    expect(
      checkExportJob(
        edited((job) => {
          job.look.layout.elements.push(hidden);
          job.look.assets = [{ sha256: 'c'.repeat(64), type: 'png', name: 'x.png' }];
        }),
      ),
    ).toContain('look.assets[0] must be a file the layout uses');
  });

  it('accepts added elements, spans and files', () => {
    const job = edited((job) => {
      job.look.layout.elements.push({
        ...job.look.layout.elements[15]!,
        id: 'custom-1',
        options: { showFc: false },
        scenes: ['gameplay', 'results'],
        rotation: -30,
        opacity: 0.4,
      });
      job.timeline.spans.push({ elementId: 'custom-1', clipId: 'results', start: 1000, end: 4000 });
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
    // The view keeps what version 1 can show: the built-in elements.
    expect(Object.keys(exportJobView(job as ExportJob).look.elements)).not.toContain('custom-1');
  });
});
