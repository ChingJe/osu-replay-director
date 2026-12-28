import { describe, expect, it } from 'vitest';
import { DEFAULT_VIDEO_SETTINGS } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import {
  DEFAULT_EXPORT_PREFS,
  DEFAULT_PLAYBACK_PREFS,
  parseExportPrefs,
  parsePlaybackPrefs,
  withExportChoice,
} from '../src/prefs/export-prefs.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs, splitPrefs } from '../src/prefs/prefs-split.ts';
import { parseShortcutPrefs } from '../src/prefs/shortcut-prefs.ts';

describe('the background dim of new projects', () => {
  const read = (playback: object): number => parsePrefs({ playback }).playback.gameplayDim;

  it('is 90 % where nothing is stored, as a time line built without the settings has it', () => {
    expect(read({})).toBe(90);
    expect(DEFAULT_BACKGROUNDS.gameplay.dim).toBe(0.9);
  });

  it('turns a 70 stored by 0.4.1 and earlier into 90, and keeps any other value', () => {
    expect(read({ backgroundDim: 70 })).toBe(90);
    expect(read({ backgroundDim: 55 })).toBe(55);
    expect(read({ backgroundDim: 0 })).toBe(0);
    expect(read({ backgroundDim: 101 })).toBe(90);
  });

  it('keeps a 70 chosen now through the settings files, also beside the old value', () => {
    const chosen = { ...DEFAULT_PREFS, playback: { ...DEFAULT_PLAYBACK_PREFS, gameplayDim: 70 } };
    const { portable, machine } = changedHalves(chosen);
    expect(portable).toEqual({ playback: { gameplayDim: 70 } });
    expect(parsePrefs(joinPrefs(portable, machine)).playback.gameplayDim).toBe(70);
    expect(read({ gameplayDim: 70, backgroundDim: 40 })).toBe(70);
  });
});

describe('prefs saved before the settings screen', () => {
  it('load with the default playback, export and shortcut settings and keep the rest', () => {
    const old = {
      skinId: 'builtin:neon',
      showHit300: true,
      volume: { master: 10, music: 20, effects: 30 },
      appearance: { theme: 'a' },
    };
    const prefs = parsePrefs(old);
    expect(prefs.skinId).toBe('builtin:neon');
    expect(prefs.appearance.theme).toBe('a');
    expect(prefs.playback).toEqual(DEFAULT_PLAYBACK_PREFS);
    expect(prefs.export).toEqual(DEFAULT_EXPORT_PREFS);
    expect(prefs.shortcuts).toEqual({});
  });

  it('start from 1080p60 H.264 at high quality, normalised to -14 LUFS, classic effect on failure', () => {
    expect(DEFAULT_PREFS.playback).toEqual({
      gameplayDim: 90,
      cursorSize: 1,
      automaticCursorSize: false,
      audioOffsetMs: 0,
      ignoreBeatmapHitsounds: true,
      ignoreBeatmapColours: true,
      ignoreBeatmapSkin: true,
      skipIntro: true,
      beatmapVideo: true,
      beatmapStoryboard: true,
    });
    expect(DEFAULT_PREFS.export.video).toEqual({
      width: 1920,
      height: 1080,
      fps: 60,
      quality: 'high',
      motionBlur: { enabled: false, frames: 8, shutter: 1 },
      encoder: { kind: 'webcodecs', codec: 'h264' },
    });
    expect(DEFAULT_PREFS.export.timeline.mix).toEqual({
      gameplay: { volumeDb: 0, stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 } },
      cardMusic: { volumeDb: 0 },
      master: { volumeDb: 0, normalize: true, targetLufs: -14 },
    });
    expect(DEFAULT_PREFS.export).not.toHaveProperty('audio');
    expect(DEFAULT_PREFS.export.output).toEqual({
      folder: null,
      fileNameTemplate: '{player} - {artist} - {title} [{diff}] {mods} {acc}%',
    });
  });
});

describe('reading stored settings', () => {
  it('reads settings saved without a shutter as the full frame interval', () => {
    const prefs = parseExportPrefs({ video: { motionBlur: { enabled: true, frames: 4 } } });
    expect(prefs.video.motionBlur).toEqual({ enabled: true, frames: 4, shutter: 1 });
  });

  it('keeps what is valid and replaces each bad field by its default alone', () => {
    const prefs = parseExportPrefs({
      video: {
        width: 3840,
        height: 2160,
        fps: 50,
        quality: 'ultra',
        motionBlur: { enabled: true, frames: 2.5, shutter: 0.5 },
        encoder: { kind: 'ffmpeg', encoder: 'libx265', audioBitrate: 320_000 },
      },
      output: { folder: '', fileNameTemplate: 'x'.repeat(201) },
      accent: '#FFFFFF',
    });
    expect(prefs.video).toEqual({
      width: 3840,
      height: 2160,
      fps: 60,
      quality: 'high',
      motionBlur: { enabled: true, frames: 8, shutter: 0.5 },
      encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 320_000 },
    });
    expect(prefs.output).toEqual(DEFAULT_EXPORT_PREFS.output);
    // An accent that is not `#rrggbb` in lower case is not taken.
    expect(prefs.accent).toBe('#7cc4ff');
  });

  it('reads the built-in encoder’s hardware choice, and an older file without it as Auto', () => {
    const read = (encoder: unknown) => parseExportPrefs({ video: { encoder } }).video.encoder;
    // Written by 0.1.0 to 0.2.2: no such field, and none is added.
    expect(read({ kind: 'webcodecs', codec: 'av1' })).toEqual({ kind: 'webcodecs', codec: 'av1' });
    expect(read({ kind: 'webcodecs', codec: 'av1' })).not.toHaveProperty('hardware');
    expect(read({ kind: 'webcodecs', codec: 'av1', hardware: 'software' })).toEqual({
      kind: 'webcodecs',
      codec: 'av1',
      hardware: 'software',
    });
    // Auto is the absence; anything else is not a choice.
    expect(read({ kind: 'webcodecs', codec: 'h264', hardware: 'auto' })).not.toHaveProperty(
      'hardware',
    );
    expect(read({ kind: 'webcodecs', codec: 'h264', hardware: 'gpu' })).not.toHaveProperty(
      'hardware',
    );
    // ffmpeg has none.
    expect(
      read({ kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 256_000, hardware: 'software' }),
    ).not.toHaveProperty('hardware');
  });

  it('takes only what the Settings page edits from the stored new-project rules', () => {
    // A file written by an earlier build: every rule was stored, with the lengths and styles of
    // the time, next to the two the page edits.
    const stored = {
      intro: {
        playerCard: { enabled: false, duration: 1000 },
        beatmapCard: { enabled: true, duration: 9000 },
        music: 'preview',
      },
      outro: { results: { enabled: false, duration: 2000 }, music: 'none' },
      failure: { style: 'freeze', effectMs: 4000, out: null },
      transitions: {
        intro: {
          in: { kind: 'crossDissolve', durationMs: 1000 },
          out: { kind: 'crossDissolve', durationMs: 1000 },
        },
        results: { in: { kind: 'crossDissolve', durationMs: 1000 }, out: null },
      },
      mix: {
        gameplay: { volumeDb: -3, stems: { musicDb: -2, hitsoundsDb: -2, effectsDb: 6 } },
        cardMusic: { volumeDb: -6 },
        master: { volumeDb: 2, normalize: false, targetLufs: -20 },
      },
    };
    expect(parseExportPrefs({ timeline: stored }).timeline).toEqual({
      ...DEFAULT_TIMELINE_RULES,
      intro: { ...DEFAULT_TIMELINE_RULES.intro, music: 'preview' },
      mix: {
        ...DEFAULT_TIMELINE_RULES.mix,
        master: { ...DEFAULT_TIMELINE_RULES.mix.master, normalize: false },
      },
    });
    // Without the two fields it is the defaults whole, transitions included.
    const { music: _music, ...introRest } = stored.intro;
    const bare = { ...stored, intro: introRest, mix: { ...stored.mix, master: {} } };
    expect(parseExportPrefs({ timeline: bare }).timeline).toEqual(DEFAULT_TIMELINE_RULES);
    // A bad value of an editable field is its default alone.
    const bad = { intro: { music: 'loud' }, mix: { master: { normalize: 1 } } };
    expect(parseExportPrefs({ timeline: bad }).timeline).toEqual(DEFAULT_TIMELINE_RULES);
  });

  it('writes only those two fields of the rules, and reads them back', () => {
    const edited = {
      ...DEFAULT_PREFS,
      export: {
        ...DEFAULT_PREFS.export,
        timeline: {
          ...DEFAULT_TIMELINE_RULES,
          intro: { ...DEFAULT_TIMELINE_RULES.intro, music: 'preview' as const },
          mix: {
            ...DEFAULT_TIMELINE_RULES.mix,
            master: { ...DEFAULT_TIMELINE_RULES.mix.master, normalize: false },
          },
        },
      },
    };
    const wanted = { intro: { music: 'preview' }, mix: { master: { normalize: false } } };
    expect(splitPrefs(edited).portable.export).toMatchObject({ timeline: wanted });
    const { portable, machine } = changedHalves(edited);
    expect(portable.export).toEqual({ timeline: wanted });
    const back = parsePrefs(joinPrefs(JSON.parse(JSON.stringify(portable)), machine));
    expect(back.export.timeline).toEqual(edited.export.timeline);
    // Even a rule the page cannot edit that was changed in memory is not written.
    const failure = { ...DEFAULT_TIMELINE_RULES.failure, style: 'freeze' as const };
    const odd = {
      ...DEFAULT_PREFS,
      export: { ...DEFAULT_PREFS.export, timeline: { ...DEFAULT_TIMELINE_RULES, failure } },
    };
    expect(changedHalves(odd).portable).toEqual({});
    expect(splitPrefs(odd).portable.export).toMatchObject({ timeline: { intro: {}, mix: {} } });
  });

  it('falls back to the defaults for anything that is not an object', () => {
    for (const value of [null, 1, 'x', []]) {
      expect(parseExportPrefs(value)).toEqual(DEFAULT_EXPORT_PREFS);
      expect(parsePlaybackPrefs(value)).toEqual(DEFAULT_PLAYBACK_PREFS);
      expect(parseShortcutPrefs(value)).toEqual({});
    }
    expect(parseExportPrefs({ video: { width: 1000, height: 1000 } }).video).toEqual(
      DEFAULT_VIDEO_SETTINGS,
    );
  });

  it('keeps the playback values only within their ranges', () => {
    expect(
      parsePlaybackPrefs({ gameplayDim: 101, cursorSize: 0.25, audioOffsetMs: -100 }),
    ).toEqual({ ...DEFAULT_PLAYBACK_PREFS, audioOffsetMs: -100 });
  });

  it('adds the switches that ignore the beatmap to playback prefs saved before them', () => {
    const saved = { gameplayDim: 40, cursorSize: 1.5, audioOffsetMs: 10 };
    expect(parsePlaybackPrefs(saved)).toEqual({
      ...saved,
      automaticCursorSize: false,
      ignoreBeatmapHitsounds: true,
      ignoreBeatmapColours: true,
      ignoreBeatmapSkin: true,
      skipIntro: true,
      beatmapVideo: true,
      beatmapStoryboard: true,
    });
    expect(
      parsePlaybackPrefs({
        ...saved,
        ignoreBeatmapHitsounds: true,
        ignoreBeatmapColours: 'yes',
        ignoreBeatmapSkin: true,
      }),
    ).toEqual({
      ...saved,
      automaticCursorSize: false,
      ignoreBeatmapHitsounds: true,
      ignoreBeatmapColours: true,
      ignoreBeatmapSkin: true,
      skipIntro: true,
      beatmapVideo: true,
      beatmapStoryboard: true,
    });
  });

  it('uses the beatmap video unless it was turned off', () => {
    expect(DEFAULT_PLAYBACK_PREFS.beatmapVideo).toBe(true);
    expect(parsePlaybackPrefs({}).beatmapVideo).toBe(true);
    expect(parsePlaybackPrefs({ beatmapVideo: 1 }).beatmapVideo).toBe(true);
    expect(parsePlaybackPrefs({ beatmapVideo: 'false' }).beatmapVideo).toBe(true);
    expect(parsePlaybackPrefs({ beatmapVideo: false }).beatmapVideo).toBe(false);
  });

  it("keeps a stored off for the switches that ignore the beatmap (it may be the player's choice)", () => {
    const stored = {
      ignoreBeatmapHitsounds: false,
      ignoreBeatmapColours: false,
      ignoreBeatmapSkin: false,
    };
    expect(parsePlaybackPrefs(stored)).toMatchObject(stored);
    expect(parsePrefs({ playback: stored }).playback).toMatchObject(stored);
  });

  it('skips the intro unless it was turned off', () => {
    expect(parsePlaybackPrefs({}).skipIntro).toBe(true);
    expect(parsePlaybackPrefs({ skipIntro: 0 }).skipIntro).toBe(true);
    expect(parsePlaybackPrefs({ skipIntro: false }).skipIntro).toBe(false);
  });

  it('reads the automatic cursor size, off when it is missing or not a boolean', () => {
    expect(parsePlaybackPrefs({ automaticCursorSize: true }).automaticCursorSize).toBe(true);
    expect(parsePlaybackPrefs({ automaticCursorSize: 1 }).automaticCursorSize).toBe(false);
    expect(parsePlaybackPrefs({}).automaticCursorSize).toBe(false);
  });

  it('keeps only well-formed rebound keys', () => {
    expect(
      parseShortcutPrefs({
        'player.toggleHud': { code: 'KeyJ', shift: false },
        'library.play': { code: 'Enter', shift: null },
        'editor.undo': { code: 'KeyZ', shift: false },
        'player.back': { code: 'Esc ape', shift: false },
        'player.frame': { code: 'Comma', shift: 'yes' },
        'player.speed': null,
      }),
    ).toEqual({
      'player.toggleHud': { code: 'KeyJ', shift: false },
      'library.play': { code: 'Enter', shift: null },
    });
  });
});

describe('the export dialog and the settings share one copy', () => {
  const chosen = {
    video: {
      ...DEFAULT_VIDEO_SETTINGS,
      width: 1280,
      height: 720,
      fps: 30 as const,
      motionBlur: { ...DEFAULT_VIDEO_SETTINGS.motionBlur, enabled: true },
    },
    output: { folder: '/videos/mine', fileNameTemplate: '{title} {diff}' },
    youtubeFiles: true,
  };

  it('keeps what a job was queued with as the settings, and the rest as it was', () => {
    const before = { ...DEFAULT_PREFS, skinId: 'builtin:neon' };
    const next = withExportChoice(before, chosen);
    expect(next.export.video).toEqual(chosen.video);
    expect(next.export.output).toEqual(chosen.output);
    expect(next.export.youtubeFiles).toBe(true);
    expect(next.export.timeline).toBe(before.export.timeline);
    expect(next.export.accent).toBe(before.export.accent);
    expect(next.skinId).toBe('builtin:neon');
    // Read back from storage, it is the same.
    expect(parseExportPrefs(JSON.parse(JSON.stringify(next.export)))).toEqual(next.export);
    expect(before.export).toEqual(DEFAULT_EXPORT_PREFS);
  });

  it('keeps the size of a 9:16 video as that of a 16:9 one, and reads it back', () => {
    const video = { ...chosen.video, width: 2160, height: 3840 };
    const next = withExportChoice(DEFAULT_PREFS, { ...chosen, video });
    expect(next.export.video).toEqual({ ...video, width: 3840, height: 2160 });
    expect(parseExportPrefs(JSON.parse(JSON.stringify(next.export)))).toEqual(next.export);
  });

  it('goes back to the built-in folder when the choice is the default folder', () => {
    const first = withExportChoice(DEFAULT_PREFS, chosen);
    const back = withExportChoice(first, { ...chosen, output: { ...chosen.output, folder: null } });
    expect(back.export.output.folder).toBeNull();
  });

  it('shares no object with the choice (a queued job is not changed by later edits)', () => {
    const next = withExportChoice(DEFAULT_PREFS, chosen);
    expect(next.export.video).not.toBe(chosen.video);
    expect(next.export.video.motionBlur).not.toBe(chosen.video.motionBlur);
  });
});

describe('the storyboard setting', () => {
  it('is on by default and reads only a real flag', () => {
    expect(DEFAULT_PLAYBACK_PREFS.beatmapStoryboard).toBe(true);
    expect(parsePlaybackPrefs({}).beatmapStoryboard).toBe(true);
    expect(parsePlaybackPrefs({ beatmapStoryboard: false }).beatmapStoryboard).toBe(false);
    expect(parsePlaybackPrefs({ beatmapStoryboard: 0 }).beatmapStoryboard).toBe(true);
  });
});
