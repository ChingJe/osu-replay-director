import { EMPTY_ONLINE, sampleOnline } from '../../../test-support/scene-data.ts';
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_THEME,
  DEFAULT_TRANSITION,
  checkExportJob,
  defaultLayout,
  programFromTimeline,
  timelineFromProgram,
} from '@ord/core';
import type { ExportSource, Segment, VideoLayout } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { buildExportJob } from '../src/export/build-job.ts';
import { ExportFailure } from '../src/export/export-failure.ts';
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

/** A project with `layout` and the time line of `segments` and the export defaults' program. */
function project(
  segments: Segment[] = [],
  layout: VideoLayout = defaultLayout(),
  hudContinuity = DEFAULT_PREFS.export.program.hudContinuity,
): ProjectVideo {
  return {
    layout,
    theme: null,
    scenes: settingsScenes(DEFAULT_PREFS.export),
    timeline: timelineFromProgram({ ...DEFAULT_PREFS.export.program, hudContinuity, segments }),
  };
}

describe('buildExportJob', () => {
  it('says why when the time line cannot be made, as a failure the user is shown', () => {
    // A play of no length has nothing to cut a time line from.
    const empty: PlayFacts = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.start } };
    const make = () =>
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: project(), facts: empty });
    expect(make).toThrow(ExportFailure);
    expect(make).toThrow(/^The video's time line could not be made: The play must last at least/);
  });

  it('makes a valid job of the default settings', () => {
    for (const source of [replay, auto]) {
      const job = buildExportJob({
        source,
        prefs: DEFAULT_PREFS,
        project: project(),
        facts: FACTS,
      });
      expect(checkExportJob(job)).toBeNull();
      expect(job.source).toEqual(source);
    }
  });

  it('takes the look and volumes from the player, the project, and the rest from the export defaults', () => {
    const prefs: Prefs = {
      ...DEFAULT_PREFS,
      skinId: 'imported:mine',
      showHit300: true,
      volume: { master: 10, music: 35, effects: 90 },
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
    const made = { ...project(segments, layout), scenes: settingsScenes(prefs.export) };
    const job = buildExportJob({ source: auto, prefs, project: made, facts: FACTS });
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
    expect(job.audio).toMatchObject({ music: 35, effects: 90, normalize: true, targetLufs: -14 });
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
      facts: FACTS,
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
      facts: FACTS,
    });
    expect(freeze.look.scenes.failCard.styleId).toBe('builtin:failCard.partial');
    const classic = {
      ...follows,
      timeline: timelineFromProgram({
        ...DEFAULT_PREFS.export.program,
        failure: { ...DEFAULT_PREFS.export.program.failure, style: 'classic' as const },
        segments: [],
      }),
    };
    const job = buildExportJob({
      source: replay,
      prefs: DEFAULT_PREFS,
      project: classic,
      facts: FACTS,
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
      facts: FACTS,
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
      facts: FACTS,
    });
    const gameplay = job.timeline.video
      .find((track) => track.id === 'main')!
      .clips.find((clip) => clip.kind === 'gameplay')!;
    if (gameplay.kind === 'gameplay') gameplay.outPoint = 2;
    job.look.layout.elements.find((element) => element.id === 'pp')!.visible = false;
    job.video.motionBlur.frames = 3;
    expect(programFromTimeline(input.timeline).segments[0]!.end).toBe(1000);
    expect(input.layout.elements.find((element) => element.id === 'pp')!.visible).toBe(true);
    expect(DEFAULT_PREFS.export.video.motionBlur.frames).toBe(8);
  });

  it('takes the HUD across cuts from the project’s time line', () => {
    const base = {
      facts: FACTS,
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
      facts: FACTS,
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project(),
      hudHidden: true,
    });
    expect(checkExportJob(job)).toBeNull();
    expect(
      job.look.layout.elements.filter((element) => element.visible).map((element) => element.id),
    ).toEqual(['playfield']);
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
      [sha256, { sha256, type: 'gif' as const, name: 'wave.gif', bytes: 9 }],
    ]);
    const job = buildExportJob({
      facts: FACTS,
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project([], layout),
      assets,
    });
    expect(job.look.assets).toEqual([{ sha256, type: 'gif', name: 'wave.gif' }]);
    expect(checkExportJob(job)).toBeNull();
    // A file the library no longer has is still listed (by its hash), for the export to say so.
    const gone = buildExportJob({
      facts: FACTS,
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project([], layout),
    });
    expect(gone.look.assets).toEqual([{ sha256, type: 'png', name: 'aaaaaaaaaaaa…' }]);
    expect(checkExportJob(gone)).toBeNull();
    expect(
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: project(), facts: FACTS })
        .look.assets,
    ).toEqual([]);
    // A hidden element's file is listed too: a clip of the time line can show it.
    layout.elements.at(-1)!.visible = false;
    const hidden = buildExportJob({
      facts: FACTS,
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
      facts: FACTS,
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
      facts: FACTS,
      source: replay,
      prefs: DEFAULT_PREFS,
      project: project(),
      online,
      hudHidden: true,
    });
    expect(hidden.online?.avatars).toEqual([online.avatars[0]]);
    expect(
      buildExportJob({ source: replay, prefs: DEFAULT_PREFS, project: project(), facts: FACTS })
        .online,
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
