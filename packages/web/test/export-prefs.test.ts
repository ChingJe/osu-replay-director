import { describe, expect, it } from 'vitest';
import { DEFAULT_VIDEO_SETTINGS } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import {
  DEFAULT_EXPORT_PREFS,
  DEFAULT_PLAYBACK_PREFS,
  parseExportPrefs,
  parsePlaybackPrefs,
} from '../src/prefs/export-prefs.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { parseShortcutPrefs } from '../src/prefs/shortcut-prefs.ts';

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
      backgroundDim: 70,
      cursorSize: 1,
      automaticCursorSize: false,
      audioOffsetMs: 0,
      ignoreBeatmapHitsounds: false,
      ignoreBeatmapColours: false,
      ignoreBeatmapSkin: false,
      skipIntro: true,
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
    expect(DEFAULT_PREFS.export.timeline.failure.style).toBe('classic');
    expect(DEFAULT_PREFS.export.output).toEqual({
      folder: null,
      fileNameTemplate: '{player} - {artist} - {title} [{diff}] {mods} {acc}%',
    });
  });
});

describe('reading stored settings', () => {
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
      timeline: {
        hudContinuity: 'hide',
        intro: { playerCard: { enabled: false, duration: 1 }, music: 'none' },
        failure: { style: 'classic', effectMs: 99_999 },
        mix: {
          gameplay: { volumeDb: -3, stems: { musicDb: 40, hitsoundsDb: -2, effectsDb: 18 } },
          cardMusic: { volumeDb: 'loud' },
          master: { volumeDb: 2, normalize: false, targetLufs: -40 },
        },
      },
      scenes: { accent: '#FFFFFF', align: 'left' },
    });
    expect(prefs.video).toEqual({
      width: 3840,
      height: 2160,
      fps: 60,
      quality: 'high',
      motionBlur: { enabled: true, frames: 8, shutter: 0.5 },
      encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 320_000 },
    });
    // Each bad field of the mix falls back alone: the rest is kept.
    expect(prefs.timeline.mix).toEqual({
      gameplay: { volumeDb: -3, stems: { musicDb: 0, hitsoundsDb: -2, effectsDb: 18 } },
      cardMusic: { volumeDb: 0 },
      master: { volumeDb: 2, normalize: false, targetLufs: -14 },
    });
    expect(prefs.output).toEqual(DEFAULT_EXPORT_PREFS.output);
    expect(prefs.timeline.hudContinuity).toBe('hide');
    expect(prefs.timeline.intro).toEqual({
      playerCard: { enabled: false, duration: 5000 },
      beatmapCard: DEFAULT_TIMELINE_RULES.intro.beatmapCard,
      music: 'none',
    });
    expect(prefs.timeline.failure).toEqual({
      ...DEFAULT_TIMELINE_RULES.failure,
      style: 'classic',
    });
    expect(prefs.scenes).toEqual({ accent: '#7cc4ff', align: 'left' });
  });

  it('keeps the range fade only within its limits, off and a second long to start with', () => {
    expect(DEFAULT_EXPORT_PREFS.rangeFade).toEqual({ enabled: false, ms: 1000 });
    expect(parseExportPrefs({ rangeFade: { enabled: true, ms: 2500 } }).rangeFade).toEqual({
      enabled: true,
      ms: 2500,
    });
    // Each bad field falls back alone.
    expect(parseExportPrefs({ rangeFade: { enabled: 'yes', ms: 50 } }).rangeFade).toEqual(
      DEFAULT_EXPORT_PREFS.rangeFade,
    );
    expect(parseExportPrefs({ rangeFade: { enabled: true, ms: 10_001 } }).rangeFade).toEqual({
      enabled: true,
      ms: 1000,
    });
    expect(parseExportPrefs({}).rangeFade).toEqual(DEFAULT_EXPORT_PREFS.rangeFade);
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
      parsePlaybackPrefs({ backgroundDim: 101, cursorSize: 0.25, audioOffsetMs: -100 }),
    ).toEqual({ ...DEFAULT_PLAYBACK_PREFS, audioOffsetMs: -100 });
  });

  it('adds the switches that ignore the beatmap to playback prefs saved before them', () => {
    const saved = { backgroundDim: 40, cursorSize: 1.5, audioOffsetMs: 10 };
    expect(parsePlaybackPrefs(saved)).toEqual({
      ...saved,
      automaticCursorSize: false,
      ignoreBeatmapHitsounds: false,
      ignoreBeatmapColours: false,
      ignoreBeatmapSkin: false,
      skipIntro: true,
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
      ignoreBeatmapColours: false,
      ignoreBeatmapSkin: true,
      skipIntro: true,
    });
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
