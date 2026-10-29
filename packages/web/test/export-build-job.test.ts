import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSITION, checkExportJob, exportJobView } from '@ord/core';
import type { ExportSource } from '@ord/core';
import { buildExportJob, playerElements } from '../src/export/build-job.ts';
import { HUD_ELEMENT_IDS } from '../src/render/hud/element.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import type { Prefs } from '../src/prefs.ts';
import { completeLegacy } from '../../../test-support/legacy-layout.ts';

const beatmap = { setId: 'imported:Some Set', md5: 'ab'.repeat(16) };
const replay: ExportSource = { kind: 'replay', replayId: 'stable:0123abcd', beatmap };
const auto: ExportSource = {
  kind: 'auto',
  beatmap,
  mods: [{ acronym: 'HD' }],
  cursor: DEFAULT_PREFS.auto.cursor,
};

describe('buildExportJob', () => {
  it('makes a valid job of the default settings', () => {
    for (const source of [replay, auto]) {
      const job = buildExportJob({ source, prefs: DEFAULT_PREFS, segments: [], elements: {} });
      expect(checkExportJob(job)).toBeNull();
      expect(job.source).toEqual(source);
    }
  });

  it('takes the look and volumes from the player and the rest from the export defaults', () => {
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
    const elements = {
      pp: { visible: false },
      keys: { visible: true, rect: { x: 1, y: 2, width: 3, height: 4 } },
    };
    const job = buildExportJob({ source: auto, prefs, segments, elements });
    expect(checkExportJob(job)).toBeNull();
    const view = exportJobView(job);
    expect(view.look).toEqual({
      skinId: 'imported:mine',
      backgroundDim: 0.4,
      cursorSize: 1.25,
      automaticCursorSize: true,
      hideHit300: false,
      skipIntro: false,
      ignoreBeatmapHitsounds: true,
      ignoreBeatmapColours: false,
      elements: completeLegacy(elements),
      scenes: { accent: '#ff0000', align: 'left' },
    });
    expect(job.audio).toMatchObject({ music: 35, effects: 90, normalize: true, targetLufs: -14 });
    expect(job.video).toMatchObject({ fps: 120, quality: 'draft' });
    expect(job.output).toEqual({ folder: '/videos', fileNameTemplate: '{title}' });
    // The last segment's transition is never played; the time line keeps none after it.
    expect(view.program.segments).toEqual(segments);
    expect(view.program.failure).toEqual(DEFAULT_PREFS.export.program.failure);
  });

  it('shares nothing with its input', () => {
    const segments = [{ start: 0, end: 1000, transition: { ...DEFAULT_TRANSITION } }];
    const elements = { pp: { visible: true } };
    const job = buildExportJob({ source: replay, prefs: DEFAULT_PREFS, segments, elements });
    const gameplay = job.timeline.clips.find((clip) => clip.kind === 'gameplay')!;
    if (gameplay.kind === 'gameplay') gameplay.end = 2;
    job.look.layout.elements.find((element) => element.id === 'pp')!.visible = false;
    job.video.motionBlur.frames = 3;
    expect(segments[0]!.end).toBe(1000);
    expect(elements.pp.visible).toBe(true);
    expect(DEFAULT_PREFS.export.video.motionBlur.frames).toBe(8);
  });

  it('takes the HUD across cuts from the segments mode, or else from the export defaults', () => {
    const base = { source: replay, prefs: DEFAULT_PREFS, segments: [], elements: {} };
    expect(DEFAULT_PREFS.export.program.hudContinuity).toBe('continue');
    expect(buildExportJob(base).timeline.hudContinuity).toBe('continue');
    const job = buildExportJob({ ...base, hudContinuity: 'hide' });
    expect(checkExportJob(job)).toBeNull();
    expect(job.timeline.hudContinuity).toBe('hide');
  });
});

describe('playerElements', () => {
  it('keeps the default placements while the HUD shows', () => {
    expect(playerElements(false)).toEqual({});
  });

  it('hides every element and widget while the player hides the HUD', () => {
    const elements = playerElements(true);
    expect(Object.keys(elements).sort()).toEqual([...HUD_ELEMENT_IDS].sort());
    expect(Object.values(elements).every((placement) => !placement.visible)).toBe(true);
    expect(elements.pp).toEqual({ visible: false });
  });
});
