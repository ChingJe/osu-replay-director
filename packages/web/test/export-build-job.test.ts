import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { EMPTY_ONLINE, sampleOnline } from '../../../test-support/scene-data.ts';
import { describe, expect, it } from 'vitest';
import {
  WEBSITE_SCORES,
  DEFAULT_BOARD_QUERY,
  boardQueryToOptions,
  withScoresFrom,
} from '@ord/core';
import { CLASSIC_THEME, builtinSceneChoices, checkExportJob } from '@ord/core';
import type { ExportJobSource } from '../src/export/build-job.ts';
import { cardClipsOf, elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import { gameSoundClips } from '../../../test-support/game-sound-clips.ts';
import type { EditTimeline, PlayFacts, PlayfieldSeed } from '@ord/core/edit';
import { TEST_PLAN, timelineOfPlan } from '../../../test-support/timeline-plan.ts';
import type { TimelinePlan, KeptPart } from '../../../test-support/timeline-plan.ts';
import { buildExportJob } from '../src/export/build-job.ts';
import { projectVideoLook } from '../src/playback/video-look.ts';
import type { ProjectVideo } from '../src/playback/video-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { withElement } from './project-fixtures.ts';

/** A play from 1 s to 61 s at DT's rate. */
const FACTS: PlayFacts = {
  play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
};

const beatmap = { setId: 'imported:Some Set', md5: 'ab'.repeat(16) };
const replay: ExportJobSource = {
  kind: 'replay',
  replayId: 'stable:0123abcd',
  beatmap,
  utcOffset: 0,
};
const auto: ExportJobSource = {
  kind: 'auto',
  beatmap,
  mods: [{ acronym: 'HD' }],
  cursor: DEFAULT_PREFS.auto.cursor,
  playedAt: Date.UTC(2026, 9, 31),
  utcOffset: 540,
};

/** A project with `tracks` and the time line of `segments` (the cards and the failure as `program` says). */
function project(
  segments: KeptPart[] = [],
  tracks: typeof DEFAULT_PRESET_TRACKS = DEFAULT_PRESET_TRACKS,
  program: Partial<TimelinePlan> = {},
  frameMs = 1000 / 60,
  facts: PlayFacts = FACTS,
  seed: PlayfieldSeed = playfieldSeed(DEFAULT_PREFS),
): ProjectVideo & { skipIntro: boolean; timeline: EditTimeline } {
  return {
    skipIntro: DEFAULT_PREFS.playback.skipIntro,
    timeline: timelineOfPlan(
      { ...TEST_PLAN, ...program, keep: segments },
      { tracks, facts, frameMs, seed },
    ),
  };
}

describe('buildExportJob', () => {
  it('makes a valid job of the default settings', () => {
    for (const source of [replay, auto]) {
      const job = buildExportJob({
        source,
        prefs: DEFAULT_PREFS,
        project: project(),
      });
      expect(checkExportJob(job)).toBeNull();
      expect(job.source).toEqual({ ...source, skipIntro: DEFAULT_PREFS.playback.skipIntro });
    }
  });

  it('turns the size of the settings for a vertical project', () => {
    const made = project();
    const vertical = { ...made, timeline: { ...made.timeline, shape: 'vertical' as const } };
    const job = buildExportJob({ source: auto, prefs: DEFAULT_PREFS, project: vertical });
    expect(checkExportJob(job)).toBeNull();
    expect(job.timeline.shape).toBe('vertical');
    const { width, height, ...rest } = DEFAULT_PREFS.export.video;
    expect(job.video).toEqual({ ...rest, width: height, height: width });
    // A horizontal one has the settings as they are, key by key.
    const wide = buildExportJob({ source: auto, prefs: DEFAULT_PREFS, project: made });
    expect(JSON.stringify(wide.video)).toBe(JSON.stringify(DEFAULT_PREFS.export.video));
  });

  it('carries the online offset of the song, as a job earlier versions leave alone', () => {
    const input = { source: replay, prefs: DEFAULT_PREFS };
    const without = buildExportJob({ ...input, project: project() });
    const withOffset = buildExportJob({ ...input, project: { ...project(), songOffsetMs: -10 } });
    expect(checkExportJob(withOffset)).toBeNull();
    expect(withOffset).toEqual({ ...without, version: 3, songOffsetMs: -10 });
    expect(without.version).toBe(2);
    const none = buildExportJob({ ...input, project: { ...project(), songOffsetMs: undefined } });
    expect(JSON.stringify(none)).toBe(JSON.stringify(without));
  });

  it('carries the loudness the preview measured of the whole video’s mix, and nothing when there is none', () => {
    const loudness = { key: 'cd'.repeat(32), lufs: -16.5, peak: 0.7 };
    const measured = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: { ...project(), loudness },
    });
    expect(measured.loudness).toEqual(loudness);
    expect(checkExportJob(measured)).toBeNull();
    // A copy: the job travels and must not share the project's object.
    expect(measured.loudness).not.toBe(loudness);
    for (const none of [{ loudness: null }, {}]) {
      const job = buildExportJob({
        source: replay,
        prefs: DEFAULT_PREFS,
        project: { ...project(), ...none },
      });
      expect('loudness' in job).toBe(false);
    }
  });

  it('builds the same job whatever the listening volumes are: the mix is the project’s', () => {
    const build = (volume: Prefs['volume']) =>
      buildExportJob({ source: auto, prefs: { ...DEFAULT_PREFS, volume }, project: project() });
    const reference = build(DEFAULT_PREFS.volume);
    const volumes: Prefs['volume'][] = [
      { master: 0, music: 0, effects: 0, listen: 0 },
      { master: 100, music: 100, effects: 100, listen: 100 },
      { master: 10, music: 35, effects: 90, listen: 55 },
      { ...DEFAULT_PREFS.volume, master: 3 },
      { ...DEFAULT_PREFS.volume, music: 99 },
      { ...DEFAULT_PREFS.volume, effects: 1 },
      { ...DEFAULT_PREFS.volume, listen: 7 },
    ];
    for (const volume of volumes)
      expect(build(volume), JSON.stringify(volume)).toStrictEqual(reference);
  });

  it('takes the look from the project, and the rest from the export defaults', () => {
    const prefs: Prefs = {
      ...DEFAULT_PREFS,
      skinId: 'imported:mine',
      showHit300: true,
      volume: { master: 10, music: 35, effects: 90, listen: 80 },
      playback: {
        ...DEFAULT_PREFS.playback,
        backgroundDim: 40,
        cursorSize: 1.25,
        automaticCursorSize: true,
        audioOffsetMs: 30,
        skipIntro: false,
        ignoreBeatmapHitsounds: true,
        ignoreBeatmapColours: false,
        ignoreBeatmapSkin: true,
      },
      export: {
        ...DEFAULT_PREFS.export,
        video: { ...DEFAULT_PREFS.export.video, fps: 120, quality: 'draft' },
        output: { folder: '/videos', fileNameTemplate: '{title}' },
        accent: '#ff0000',
      },
    };
    const segments = [
      { start: 1000, end: 5000 },
      { start: 9000, end: 12_000 },
    ];
    // A project made with these settings has their scenes.
    const made = {
      ...project(segments, DEFAULT_PRESET_TRACKS, {}, 1000 / 120, FACTS, playfieldSeed(prefs)),
      scenes: builtinSceneChoices(),
      skipIntro: prefs.playback.skipIntro,
    };
    const job = buildExportJob({ source: auto, prefs, project: made });
    expect(checkExportJob(job)).toBeNull();
    // The skin and gameplay look are on the clips, the intro skip on the source.
    for (const clip of playfieldClipsOf(job.timeline)) {
      expect(clip.look).toEqual({
        skinId: 'imported:mine',
        cursorSize: 1.25,
        automaticCursorSize: true,
        hideHit300: false,
        ignoreBeatmapColours: false,
        ignoreBeatmapSkin: true,
      });
    }
    for (const clip of gameSoundClips(job.timeline)) {
      expect(clip.ignoreBeatmapHitsounds).toBe(true);
    }
    expect(job.source.skipIntro).toBe(false);
    // The accent of the settings seeds the clips of a new project (see `withFollowedAccent`); a
    // job carries the themes its clips have, whatever the settings say now.
    const themes = [...elementClipsOf(job.timeline), ...cardClipsOf(job.timeline)].map(
      (clip) => clip.theme,
    );
    expect(themes.length).toBeGreaterThan(10);
    for (const theme of themes) expect(theme).toEqual(CLASSIC_THEME);
    expect(job.look).not.toHaveProperty('theme');
    expect(job.look).not.toHaveProperty('scenes');
    expect(cardClipsOf(job.timeline).map((card) => card.styleId)).toEqual([
      'builtin:playerCard.arc',
      'builtin:beatmapCard.arc',
      'builtin:results.arc',
    ]);
    expect(job).not.toHaveProperty('audio');
    expect(job.timeline.master).toEqual({ volumeDb: 0, normalize: true, targetLufs: -14 });
    expect(job.video).toMatchObject({ fps: 120, quality: 'draft' });
    expect(job.output).toEqual({ folder: '/videos', fileNameTemplate: '{title}', range: null });
    // The time line keeps exactly the parts the project kept.
    const kept = job.timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.flatMap((clip) => (clip.kind === 'playfield' ? [[clip.inPoint, clip.outPoint]] : []));
    expect(kept).toHaveLength(segments.length);
    for (const [i, part] of kept.entries()) {
      // Cut on the frame grid of the video (120 fps here).
      expect(part[0]).toBeCloseTo(segments[i]!.start, 6);
      expect(part[1]).toBeCloseTo(segments[i]!.end, 6);
    }
  });

  it("takes the cards' styles and options from the card clips, whatever the settings say", () => {
    const prefs: Prefs = {
      ...DEFAULT_PREFS,
      export: { ...DEFAULT_PREFS.export, accent: '#ff0000' },
    };
    const base = project();
    const [first, second] = cardClipsOf(base.timeline).filter((card) => card.scene === 'results');
    // A style this version does not have: the scene's default, with its options. Another card of
    // the same scene keeps what it has.
    expect(second).toBeUndefined();
    first!.styleId = 'builtin:results.poster';
    first!.options = { anything: true };
    const job = buildExportJob({ source: replay, prefs, project: base });
    expect(checkExportJob(job)).toBeNull();
    const cards = cardClipsOf(job.timeline);
    expect(cards.find((card) => card.scene === 'playerCard')!.styleId).toBe(
      'builtin:playerCard.arc',
    );
    const results = cards.find((card) => card.scene === 'results')!;
    expect(results.styleId).toBe('builtin:results.arc');
    expect(results.options).toEqual({
      accent: 'accent',
      showMods: true,
      topPlays: true,
      ppSource: true,
      credit: true,
      ...boardQueryToOptions(DEFAULT_BOARD_QUERY),
      exit: 'rewind',
    });
  });

  it('keeps the look each card of one scene has, and the packs and files they need', () => {
    const base = project();
    const [first] = cardClipsOf(base.timeline).filter((card) => card.scene === 'results');
    // A second results card on a track of its own.
    const home = base.timeline.video.find((entry) => entry.clips.includes(first!))!;
    base.timeline.video.push({
      ...structuredClone(home),
      id: 'results-track',
      group: null,
      clips: [{ ...structuredClone(first!), id: 'results-2', start: first!.start + 60_000 }],
      transitions: [],
    });
    const second = cardClipsOf(base.timeline).find((card) => card.id === 'results-2')!;
    second.styleId = 'builtin:results.block';
    second.options = {};
    const job = buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: base });
    expect(checkExportJob(job)).toBeNull();
    const styles = cardClipsOf(job.timeline)
      .filter((card) => card.scene === 'results')
      .map((card) => card.styleId);
    expect(styles).toEqual(['builtin:results.arc', 'builtin:results.block']);
  });

  it('shares nothing with its input', () => {
    const segments = [{ start: 0, end: 1000 }];
    const input = project(segments);
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: input,
    });
    const gameplay = job.timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.find((clip) => clip.kind === 'playfield')!;
    if (gameplay.kind === 'playfield') gameplay.outPoint = 2;
    elementClipsOf(job.timeline)[0]!.disabled = true;
    job.video.motionBlur.frames = 3;
    const before = input.timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.find((clip) => clip.kind === 'playfield')!;
    expect(before.kind === 'playfield' && before.outPoint).not.toBe(2);
    expect(elementClipsOf(input.timeline)[0]!.disabled).toBe(false);
    expect(DEFAULT_PREFS.export.video.motionBlur.frames).toBe(8);
  });

  it('draws the skin and gameplay look the clips keep, whatever the settings are now', () => {
    const kept = playfieldSeed({
      ...DEFAULT_PREFS,
      skinId: 'imported:kept',
      showHit300: true,
      playback: { ...DEFAULT_PREFS.playback, cursorSize: 0.75, ignoreBeatmapSkin: true },
    });
    const now: Prefs = {
      ...DEFAULT_PREFS,
      skinId: 'imported:other',
      showHit300: false,
      playback: { ...DEFAULT_PREFS.playback, cursorSize: 1.5, ignoreBeatmapSkin: false },
    };
    const made = project([], DEFAULT_PRESET_TRACKS, {}, 1000 / 60, FACTS, kept);
    const job = buildExportJob({ source: replay, prefs: now, project: made });
    expect(checkExportJob(job)).toBeNull();
    const looks = playfieldClipsOf(job.timeline).map((clip) => clip.look);
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) {
      expect(look).toEqual(kept.look);
      expect(look).toMatchObject({ skinId: 'imported:kept', cursorSize: 0.75, hideHit300: false });
    }
    // A copy: the job travels and must not share the project's object.
    expect(looks[0]).not.toBe(playfieldClipsOf(made.timeline)[0]!.look);
  });

  it('carries the intro skip of the project on the source, and the skin of each clip as it is', () => {
    const made = project();
    const [first] = playfieldClipsOf(made.timeline);
    first!.look.skinId = 'imported:second';
    for (const skipIntro of [true, false]) {
      const job = buildExportJob({
        source: replay,
        prefs: DEFAULT_PREFS,
        project: { ...made, skipIntro },
      });
      expect(job.source.skipIntro).toBe(skipIntro);
      expect(playfieldClipsOf(job.timeline)[0]!.look.skinId).toBe('imported:second');
    }
  });

  it('makes the video of the project alone: its clips as they are', () => {
    const made = project();
    const job = buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: made });
    expect(checkExportJob(job)).toBeNull();
    expect(job.timeline).toEqual(withScoresFrom(made.timeline, WEBSITE_SCORES));
  });

  it('lists the files of the pictures on the time line, by their kind and name', () => {
    const sha256 = 'a'.repeat(64);
    const withPicture = project();
    const picture = withElement(withPicture.timeline, 'image', sha256);
    withPicture.timeline = picture.timeline;
    const assets = new Map([
      [
        sha256,
        {
          sha256,
          type: 'gif' as const,
          name: 'wave.gif',
          bytes: 9,
          durationMs: null,
          lastUsedMs: 0,
        },
      ],
    ]);
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: withPicture,
      assets,
    });
    expect(job.look.assets).toEqual([{ sha256, type: 'gif', name: 'wave.gif' }]);
    expect(checkExportJob(job)).toBeNull();
    // A file the library no longer has is still listed (by its hash), for the export to say so.
    const gone = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: withPicture,
    });
    expect(gone.look.assets).toEqual([{ sha256, type: 'png', name: 'aaaaaaaaaaaa…' }]);
    expect(checkExportJob(gone)).toBeNull();
    expect(
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: project() }).look.assets,
    ).toEqual([]);
    // A disabled clip's file is listed too: the clip can be switched on again.
    const hiddenProject = project();
    hiddenProject.timeline = structuredClone(withPicture.timeline);
    elementClipsOf(hiddenProject.timeline).find((clip) => clip.id === picture.id)!.disabled = true;
    const hidden = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: hiddenProject,
      assets,
    });
    expect(hidden.look.assets).toEqual([{ sha256, type: 'gif', name: 'wave.gif' }]);
    expect(checkExportJob(hidden)).toBeNull();
  });

  it('lists the pictures a clip shows as the player, as the files of the job', () => {
    const sha256 = 'd'.repeat(64);
    const shown = project();
    const added = withElement(shown.timeline, 'playerInfo');
    shown.timeline = added.timeline;
    const clip = elementClipsOf(shown.timeline).find((entry) => entry.id === added.id)!;
    const frame = { x: 0.5, y: -0.25, scale: 2 };
    clip.player = { avatar: { asset: { sha256, type: 'webp', name: 'me.webp' }, frame } };
    const assets = new Map([
      [
        sha256,
        {
          sha256,
          type: 'webp' as const,
          name: 'me.webp',
          bytes: 9,
          durationMs: null,
          lastUsedMs: 0,
        },
      ],
    ]);
    const job = buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: shown, assets });
    expect(job.look.assets).toEqual([{ sha256, type: 'webp', name: 'me.webp' }]);
    // The values travel with the clip in the timeline, picture framing included.
    expect(elementClipsOf(job.timeline).find((entry) => entry.id === added.id)!.player).toEqual({
      avatar: { asset: { sha256, type: 'webp', name: 'me.webp' }, frame },
    });
    expect(checkExportJob(job)).toBeNull();
    // A picture switched off names no file.
    clip.player = { avatar: { asset: null, frame } };
    expect(
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: shown }).look.assets,
    ).toEqual([]);
  });

  it('lists a video the library lost as a file of a kind a video clip takes', () => {
    const sha256 = 'c'.repeat(64);
    const withVideo = project();
    withVideo.timeline = withElement(withVideo.timeline, 'video', sha256).timeline;
    const gone = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: withVideo,
    });
    // Missing files do not stop a job: the export draws the placeholder where the video shows.
    expect(gone.look.assets).toEqual([{ sha256, type: 'mp4', name: 'cccccccccccc…' }]);
    expect(checkExportJob(gone)).toBeNull();
  });

  it('keeps what the website told the preview, with the pictures its video draws', () => {
    const online = sampleOnline();
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project(),
      online,
    });
    // The default look and scenes draw the player's picture alone (the player info, the cards).
    expect(job.online).toEqual({ ...online, avatars: [online.avatars[0]] });
    expect(checkExportJob(job)).toBeNull();
    job.online!.boards[0]!.scores![0]!.pp = 1;
    expect(online.boards[0]!.scores![0]!.pp).toBe(700);
    expect(
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: project() }).online,
    ).toEqual(EMPTY_ONLINE);
  });

  it('keeps every player’s picture when the leaderboard is in a style that draws them', () => {
    const online = sampleOnline();
    for (const style of ['arc', 'block']) {
      const drawn = project();
      const board = elementClipsOf(drawn.timeline).find((clip) => clip.type === 'leaderboard')!;
      board.styleId = `builtin:leaderboard.${style}`;
      board.options = {};
      const job = buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: drawn, online });
      expect(job.online!.avatars, style).toEqual(online.avatars);
      expect(checkExportJob(job), style).toBeNull();
    }
  });
});

describe('the job of a project with two plays', () => {
  const second = { ...replay, replayId: `stable:${'b'.repeat(32)}` } as ExportJobSource;

  /** A project whose second play has a leaderboard of its own, over the first's. */
  function both() {
    const made = project();
    const timeline = withSecondPlay(made.timeline);
    const track = timeline.video.find(({ clips }) =>
      clips.some((clip) => clip.kind === 'element' && clip.type === 'leaderboard'),
    )!;
    const board = elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
    timeline.video.push({
      ...track,
      id: 'of-second',
      group: null,
      transitions: [],
      clips: [{ ...structuredClone(board), id: 'board-2', play: 2 }],
    });
    return { ...made, timeline };
  }

  it('has the source and the website’s data of each play', () => {
    const [mine, theirs] = [sampleOnline(), sampleOnline()];
    theirs.player = { ...theirs.player!, username: 'Second' };
    const job = buildExportJob({
      source: replay,
      online: mine,
      prefs: DEFAULT_PREFS,
      project: both(),
      others: [{ play: 2, source: second, online: theirs }],
    });
    expect(checkExportJob(job)).toBeNull();
    expect(job.version).toBe(3);
    expect(job.online.player!.username).toBe(mine.player!.username);
    expect(job.others).toMatchObject([
      { play: 2, source: { ...second, skipIntro: job.source.skipIntro } },
    ]);
    expect(job.others![0]!.online.player!.username).toBe('Second');
    // Its one element, a leaderboard in the default style, draws no picture; the first play's cards do.
    expect(job.others![0]!.online.avatars).toEqual([]);
    expect(job.online.avatars).not.toEqual([]);
  });

  it('fills the leaderboards of each play as that play was told', () => {
    const rows = { rows: [] };
    const job = buildExportJob({
      source: replay,
      online: sampleOnline(),
      prefs: DEFAULT_PREFS,
      project: both(),
      others: [{ play: 2, source: second, unsetScoresFrom: 'local', local: rows }],
    });
    expect(checkExportJob(job)).toBeNull();
    const boards = elementClipsOf(job.timeline).filter((clip) => clip.type === 'leaderboard');
    expect(boards.map((clip) => [clip.play ?? 1, clip.options.scoresFrom])).toEqual([
      [1, WEBSITE_SCORES],
      [2, 'local'],
    ]);
    expect(job.local).toBeUndefined();
    expect(job.others![0]!.local).toEqual(rows);
  });

  it('is not made without the second play', () => {
    const input = { source: replay, prefs: DEFAULT_PREFS, project: both() };
    expect(() => buildExportJob(input)).toThrow(RangeError);
  });
});

describe('a job that was queued', () => {
  it('draws the rows and the best scores it was queued with, whatever is typed in the project afterwards', () => {
    const drawn = project();
    const board = elementClipsOf(drawn.timeline).find((clip) => clip.type === 'leaderboard')!;
    const card = cardClipsOf(drawn.timeline).find((clip) => clip.scene === 'results')!;
    board.rows = {
      edits: { 's:1': { grade: 'XH', misses: 3, pp: 10 }, 'a:mine': { name: 'Typed' } },
      added: [
        {
          id: 'mine',
          name: 'Made up',
          score: 5,
          accuracy: 0.9,
          combo: 1,
          mods: '',
          pp: 1,
          grade: 'B',
          misses: 2,
        },
      ],
    };
    card.topPlays = {
      edits: {
        's:1': { version: 'Typed difficulty', grade: 'D', combo: 7, date: Date.UTC(2020, 0, 1) },
      },
      added: [
        { id: 'mine', title: 'Made up', mods: '', accuracy: 0.9, pp: 1, grade: 'B', combo: 2 },
      ],
    };
    const job = buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: drawn });
    expect(checkExportJob(job)).toBeNull();
    /** What the job draws the two clips from. */
    const queued = (): string =>
      JSON.stringify([
        elementClipsOf(job.timeline).find((clip) => clip.id === board.id)!.rows,
        cardClipsOf(job.timeline).find((clip) => clip.id === card.id)!.topPlays,
      ]);
    const before = queued();
    expect(before).toBe(JSON.stringify([board.rows, card.topPlays]));
    // The project goes on being edited: every new value of a row, and the rows themselves.
    board.rows.edits['s:1'] = { grade: 'F', misses: 99 };
    board.rows.added[0]!.grade = 'A';
    board.rows.added.push({ ...board.rows.added[0]!, id: 'later' });
    card.topPlays.edits['s:1'] = { version: 'Other', combo: 1 };
    delete card.topPlays.edits['s:1']!.version;
    card.topPlays.added.length = 0;
    expect(queued()).toBe(before);
    expect(checkExportJob(job)).toBeNull();
  });
});

describe('a project’s look', () => {
  it('draws each clip in its own theme', () => {
    const drawn = project();
    const [first, second] = elementClipsOf(drawn.timeline);
    first!.theme = { ...CLASSIC_THEME, accent: '#abcdef' };
    second!.theme = { ...CLASSIC_THEME, accent: '#123456' };
    const looks = projectVideoLook(drawn).looks!;
    const accents = looks.map((look) => look.theme.accent);
    expect(accents).toContain('#abcdef');
    expect(accents).toContain('#123456');
  });
});
