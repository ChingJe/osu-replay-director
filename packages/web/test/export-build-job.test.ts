import { EMPTY_ONLINE, sampleOnline } from '../../../test-support/scene-data.ts';
import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, checkExportJob, defaultLayout } from '@ord/core';
import type { ExportSource, VideoLayout } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  programTimeline,
} from '../../../test-support/program-settings.ts';
import type { ProgramSettings, Segment } from '../../../test-support/program-settings.ts';
import { buildExportJob } from '../src/export/build-job.ts';
import { projectVideoLook, shownLayout } from '../src/playback/video-look.ts';
import type { ProjectVideo } from '../src/playback/video-look.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import { settingsScenes } from '../src/studio/project.ts';
import type { Prefs } from '../src/prefs.ts';

/** A play from 1 s to 61 s at DT's rate. */
const FACTS: PlayFacts = {
  play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
};

const beatmap = { setId: 'imported:Some Set', md5: 'ab'.repeat(16) };
const replay: ExportSource = { kind: 'replay', replayId: 'stable:0123abcd', beatmap, utcOffset: 0 };
const auto: ExportSource = {
  kind: 'auto',
  beatmap,
  mods: [{ acronym: 'HD' }],
  cursor: DEFAULT_PREFS.auto.cursor,
  playedAt: Date.UTC(2026, 9, 31),
  utcOffset: 540,
};

/** A project with `layout` and the time line of `segments` (the cards and the failure as `program` says). */
function project(
  segments: Segment[] = [],
  layout: VideoLayout = defaultLayout(),
  hudContinuity: ProgramSettings['hudContinuity'] = 'continue',
  program: Partial<ProgramSettings> = {},
  frameMs = 1000 / 60,
  facts: PlayFacts = FACTS,
): ProjectVideo & { timeline: EditTimeline } {
  return {
    layout,
    theme: null,
    scenes: settingsScenes(DEFAULT_PREFS.export),
    timeline: programTimeline(
      { ...DEFAULT_PROGRAM_SETTINGS, ...program, hudContinuity, segments },
      { layout, facts, frameMs },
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
      expect(job.source).toEqual(source);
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

  it('takes the look from the player, the project, and the rest from the export defaults', () => {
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
        scenes: { accent: '#ff0000', align: 'left' },
      },
    };
    const segments = [
      { start: 1000, end: 5000, transition: { ...DEFAULT_TRANSITION, kind: 'fade' as const } },
      { start: 9000, end: 12_000, transition: { ...DEFAULT_TRANSITION } },
    ];
    const layout = defaultLayout();
    layout.elements.find((element) => element.id === 'pp')!.visible = false;
    layout.elements.find((element) => element.id === 'keys')!.rect = {
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    };
    // A project made with these settings has their scenes.
    const made = {
      ...project(segments, layout, 'continue', {}, 1000 / 120),
      scenes: settingsScenes(prefs.export),
    };
    const job = buildExportJob({ source: auto, prefs, project: made });
    expect(checkExportJob(job)).toBeNull();
    expect(job.look.skinId).toBe('imported:mine');
    expect(job.look.gameplay).toEqual({
      backgroundDim: 0.4,
      cursorSize: 1.25,
      automaticCursorSize: true,
      hideHit300: false,
      skipIntro: false,
      ignoreBeatmapHitsounds: true,
      ignoreBeatmapColours: false,
      ignoreBeatmapSkin: true,
    });
    expect(job.look.layout).toEqual(layout);
    expect(job.look.theme).toEqual({ ...CLASSIC_THEME, accent: '#ff0000' });
    expect(job.look.scenes.playerCard.styleId).toBe('builtin:playerCard.left');
    expect(job.look.scenes.beatmapCard.styleId).toBe('builtin:beatmapCard.left');
    expect(job.look.scenes.failCard.styleId).toBe('builtin:failCard.partial');
    expect(job).not.toHaveProperty('audio');
    expect(job.timeline.master).toEqual({ volumeDb: 0, normalize: true, targetLufs: -14 });
    expect(job.video).toMatchObject({ fps: 120, quality: 'draft' });
    expect(job.output).toEqual({ folder: '/videos', fileNameTemplate: '{title}', range: null });
    // The time line keeps exactly the parts the project kept, each with its transition.
    const kept = job.timeline.video
      .find((track) => track.id === 'main')!
      .clips.flatMap((clip) => (clip.kind === 'gameplay' ? [[clip.inPoint, clip.outPoint]] : []));
    expect(kept).toHaveLength(segments.length);
    for (const [i, part] of kept.entries()) {
      // Cut on the frame grid of the video (120 fps here).
      expect(part[0]).toBeCloseTo(segments[i]!.start, 6);
      expect(part[1]).toBeCloseTo(segments[i]!.end, 6);
    }
  });

  it("takes the scenes' styles and options from the project, whatever the settings say", () => {
    const prefs: Prefs = {
      ...DEFAULT_PREFS,
      export: { ...DEFAULT_PREFS.export, scenes: { accent: '#ff0000', align: 'left' } },
    };
    const scenes = {
      ...settingsScenes(DEFAULT_PREFS.export),
      failCard: { styleId: 'builtin:failCard.failed', options: {} },
      // A style this version does not have: the scene's default, with its options.
      results: { styleId: 'builtin:results.poster', options: { anything: true } },
    };
    const job = buildExportJob({
      source: replay,
      prefs,
      project: { ...project(), scenes },
    });
    expect(checkExportJob(job)).toBeNull();
    expect(job.look.scenes.playerCard.styleId).toBe('builtin:playerCard.centred');
    expect(job.look.scenes.failCard.styleId).toBe('builtin:failCard.failed');
    expect(job.look.scenes.failCard.template.failureStyle).toBe('classic');
    expect(job.look.scenes.results.styleId).toBe('builtin:results.classic');
    expect(job.look.scenes.results.options).toEqual({});
  });

  it("gives a failure card that follows the effect the effect's own card", () => {
    const follows = project();
    expect(follows.scenes.failCard).toBeNull();
    const freeze = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: follows,
    });
    expect(freeze.look.scenes.failCard.styleId).toBe('builtin:failCard.partial');
    const failed: PlayFacts = { ...FACTS, play: { ...FACTS.play, failTime: 30_000 } };
    const classic = project(
      [],
      defaultLayout(),
      'continue',
      { failure: { ...DEFAULT_PROGRAM_SETTINGS.failure, style: 'classic' } },
      1000 / 60,
      failed,
    );
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: classic,
    });
    expect(checkExportJob(job)).toBeNull();
    expect(job.look.scenes.failCard.styleId).toBe('builtin:failCard.failed');
    // A card chosen in the studio stays, whatever the effect.
    const chosen = {
      ...classic,
      scenes: { ...classic.scenes, failCard: { styleId: 'builtin:failCard.compact', options: {} } },
    };
    const kept = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: chosen,
    });
    expect(kept.look.scenes.failCard.styleId).toBe('builtin:failCard.compact');
    expect(kept.look.scenes.failCard.options).toEqual({ judgements: true });
  });

  it('shares nothing with its input', () => {
    const segments = [{ start: 0, end: 1000, transition: { ...DEFAULT_TRANSITION } }];
    const input = project(segments);
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: input,
    });
    const gameplay = job.timeline.video
      .find((track) => track.id === 'main')!
      .clips.find((clip) => clip.kind === 'gameplay')!;
    if (gameplay.kind === 'gameplay') gameplay.outPoint = 2;
    job.look.layout.elements.find((element) => element.id === 'pp')!.visible = false;
    job.video.motionBlur.frames = 3;
    const before = input.timeline.video
      .find((track) => track.id === 'main')!
      .clips.find((clip) => clip.kind === 'gameplay')!;
    expect(before.kind === 'gameplay' && before.outPoint).not.toBe(2);
    expect(input.layout.elements.find((element) => element.id === 'pp')!.visible).toBe(true);
    expect(DEFAULT_PREFS.export.video.motionBlur.frames).toBe(8);
  });

  it('takes the HUD across cuts from the project’s time line', () => {
    const base = {
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project([], defaultLayout(), 'hide'),
    };
    const job = buildExportJob(base);
    expect(checkExportJob(job)).toBeNull();
    expect(job.timeline.hudContinuity).toBe('hide');
    expect(timelineEnd(job.timeline)).toBeGreaterThan(60_000);
  });

  it('hides the HUD in the video while the player hides it', () => {
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project(),
      hudHidden: true,
    });
    expect(checkExportJob(job)).toBeNull();
    expect(
      job.look.layout.elements.filter((element) => element.visible).map((element) => element.id),
    ).toEqual(['playfield']);
    // The elements' clips go with them: none is left to draw.
    const clips = job.timeline.video.flatMap((track) => track.clips);
    expect(clips.filter((clip) => clip.kind === 'element' && !clip.disabled)).toEqual([]);
  });

  it("lists the files of the layout's pictures, by their kind and name", () => {
    const sha256 = 'a'.repeat(64);
    const layout = defaultLayout();
    layout.elements.push({
      ...layout.elements.find((element) => element.id === 'pp')!,
      id: 'custom-1',
      type: 'image',
      styleId: 'builtin:image.plain',
      options: { file: sha256, fit: 'cover' },
      rect: { x: 10, y: 10, width: 200, height: 100 },
    });
    const assets = new Map([
      [sha256, { sha256, type: 'gif' as const, name: 'wave.gif', bytes: 9, durationMs: null }],
    ]);
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project([], layout),
      assets,
    });
    expect(job.look.assets).toEqual([{ sha256, type: 'gif', name: 'wave.gif' }]);
    expect(checkExportJob(job)).toBeNull();
    // A file the library no longer has is still listed (by its hash), for the export to say so.
    const gone = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project([], layout),
    });
    expect(gone.look.assets).toEqual([{ sha256, type: 'png', name: 'aaaaaaaaaaaa…' }]);
    expect(checkExportJob(gone)).toBeNull();
    expect(
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: project() }).look.assets,
    ).toEqual([]);
    // A hidden element's file is listed too: a clip of the time line can show it.
    layout.elements.at(-1)!.visible = false;
    const hidden = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project([], layout),
      assets,
    });
    expect(hidden.look.assets).toEqual([{ sha256, type: 'gif', name: 'wave.gif' }]);
    expect(checkExportJob(hidden)).toBeNull();
  });

  it('keeps what the website told the preview, with the pictures its video draws', () => {
    const online = sampleOnline();
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project(),
      online,
    });
    // The default layout and scenes draw the player's picture alone (the player info, the cards).
    expect(job.online).toEqual({ ...online, avatars: [online.avatars[0]] });
    expect(checkExportJob(job)).toBeNull();
    job.online!.leaderboard![0]!.pp = 1;
    expect(online.leaderboard![0]!.pp).toBe(700);
    // Without the HUD the cards still show the player's picture.
    const hidden = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project(),
      online,
      hudHidden: true,
    });
    expect(hidden.online?.avatars).toEqual([online.avatars[0]]);
    expect(
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: project() }).online,
    ).toEqual(EMPTY_ONLINE);
  });
});

describe('a project’s look', () => {
  it('is its layout while the HUD shows', () => {
    const layout = defaultLayout();
    expect(shownLayout(layout, false)).toBe(layout);
  });

  it('hides every element but the playfield while the player hides the HUD', () => {
    const { elements } = shownLayout(defaultLayout(), true);
    expect(elements.filter((element) => element.visible).map((element) => element.id)).toEqual([
      'playfield',
    ]);
    expect(elements.map((element) => element.id)).toEqual(
      defaultLayout().elements.map((element) => element.id),
    );
  });

  it('draws in its theme, or the classic theme with the accent of the export settings', () => {
    const prefs = {
      export: { ...DEFAULT_PREFS.export, scenes: { accent: '#123456', align: 'center' as const } },
    };
    expect(projectVideoLook(project(), prefs).theme).toEqual({
      ...CLASSIC_THEME,
      accent: '#123456',
    });
    expect(projectVideoLook(project(), DEFAULT_PREFS).theme).toEqual(CLASSIC_THEME);
    const own = { ...CLASSIC_THEME, accent: '#abcdef' };
    expect(projectVideoLook({ ...project(), theme: own }, prefs).theme).toEqual(own);
  });
});
