// What one made project stores, written out: a change of a key, of the content of an item or of
// the digest function makes every project stored before it say "Modified".
import { describe, expect, it } from 'vitest';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import type { MadeChanges } from '../src/layout-presets/made-changes.ts';
import { layoutPresetPartsWithAddedOptions } from '../src/stored-looks/added-options.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { RELEASED_TUNING } from './released-tuning.ts';

const CONTEXT = {
  structure: { gameplay: null, scenes: {}, videoEnd: 0 },
  frameMs: 1000 / 60,
  shape: 'horizontal' as const,
};
const tinted = (accent: string) => ({ ...CLASSIC_THEME, accent });
const THEME = tinted('#123456');
const OFF = { enabled: false, duration: 5000 };
const on = (duration: number) => ({ enabled: true, duration });
const FADE = (durationMs: number) => ({ kind: 'fade', durationMs });
const NO_EDGES = { in: null, out: null };

const rules = (made: boolean) => ({
  intro: {
    playerCard: made ? on(4000) : OFF,
    beatmapCard: made ? OFF : on(4000),
    music: made ? 'preview' : 'none',
  },
  outro: { results: on(made ? 12_000 : 9000), music: made ? 'continue' : 'none' },
  failure: {
    effectMs: made ? 3000 : 2500,
    out: made ? FADE(500) : null,
  },
  transitions: { intro: NO_EDGES, results: made ? { in: FADE(300), out: null } : NO_EDGES },
  mix: {
    gameplay: {
      volumeDb: made ? -3 : 0,
      stems: {
        musicDb: made ? -1.5 : 0,
        hitsoundsDb: made ? -2.125 : 0,
        effectsDb: made ? -4 : 0,
      },
    },
    cardMusic: { volumeDb: made ? -6 : 0 },
    master: { volumeDb: made ? -5 : 0, normalize: made, targetLufs: made ? -16 : -14 },
  },
});

const TIMING = { start: { to: 'videoStart', offset: 0 }, end: { duration: 1000 } };

const element = (id: string, more: object) => ({
  id,
  kind: 'element',
  theme: THEME,
  disabled: false,
  replay: null,
  timing: TIMING,
  ...more,
});

const combo = (id: string, x: number) =>
  element(id, { type: 'combo', styleId: 'mine', options: { size: 2 }, transform: { x } });

const track = (id: string, name: string, clips: object[], group: string | null = null) => ({
  id,
  kind: 'video',
  name,
  group,
  disabled: false,
  clips,
});

const board = element('own-1', {
  type: 'leaderboard',
  styleId: 'builtin:leaderboard.classic',
  options: { showMods: true, order: 'pp' },
});

const song = {
  id: 'song',
  kind: 'audio',
  name: 'Music',
  group: null,
  muted: false,
  clips: [
    {
      id: 'song-1',
      kind: 'media',
      name: 'Song',
      disabled: false,
      timing: TIMING,
      source: { asset: { sha256: 'ab'.repeat(32) } },
    },
  ],
};

const tracks = (made: boolean) => ({
  video: [
    { role: 'playfield', id: 'p', ...(made && { transform: { x: 8 } }) },
    track('hud', 'HUD', [combo('hud-1', made ? 40.1256 : 0)]),
    ...(made
      ? [track('own', 'Own', [board], 'folder')]
      : [track('gone', 'Gone', [combo('gone-1', 0)])]),
  ],
  audio: made ? [song] : [],
  groups: made ? [{ id: 'folder', name: 'Folder' }] : [],
  links: [],
});

const look = (styleId: string, size: number, theme: object) => ({
  styleId,
  options: { size },
  theme,
});

const scenes = (made: boolean) =>
  made
    ? {
        playerCard: [look('player', 4, tinted('#222222'))],
        beatmapCard: [look('map', 5, tinted('#333333'))],
        results: [
          {
            styleId: 'builtin:results.arc',
            options: { credit: true, topPlays: false },
            theme: THEME,
            skinName: 'Card skin',
            hiddenMods: ['HD'],
            behind: { dim: 0.2, blur: 4 },
          },
          look('other', 3, { ...THEME, baseId: 'mine' }),
        ],
      }
    : {
        playerCard: [look('mine', 1, CLASSIC_THEME)],
        beatmapCard: [look('mine', 1, CLASSIC_THEME)],
        results: [{ ...look('mine', 1, CLASSIC_THEME), behind: { dim: 0, blur: 10 } }],
      };

const gameplay = (made: boolean) => ({
  cursorSize: made ? 1.5 : 1,
  automaticCursorSize: made,
  hideHit300: made,
  skipIntro: made,
  ignoreBeatmapHitsounds: made,
  ignoreBeatmapColours: made,
  ignoreBeatmapSkin: made,
});

/** The parts of the layout preset (`made` false) and of the project made with it (`made` true). */
const stored = (made: boolean) => ({
  scenes: scenes(made),
  timeline: rules(made),
  tracks: tracks(made),
  skin: { name: made ? 'Other skin' : 'Skin', gameplay: gameplay(made) },
  cursor: {
    auto: {
      style: made ? 'dancer' : 'lazer',
      keys: 'hybrid',
      seed: made ? 7 : 1,
      tuning: { ...RELEASED_TUNING, ...(made && { scatter: 0.5 }) },
    },
  },
  export: {
    video: {
      width: made ? 1280 : 1920,
      height: made ? 720 : 1080,
      fps: made ? 30 : 60,
      quality: made ? 'draft' : 'high',
      encoder: made
        ? { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 }
        : { kind: 'webcodecs', codec: 'h264' },
      motionBlur: made
        ? { enabled: true, frames: 4, shutter: 0.5 }
        : { enabled: false, frames: 8, shutter: 1 },
    },
    fileNameTemplate: made ? '{title} tall' : '{title}',
  },
  thumb: {
    styleId: made ? 'other' : 'mine',
    options: { size: made ? 2 : 1 },
    theme: made ? THEME : CLASSIC_THEME,
    styleHidden: made,
    ...(!made && { skinName: 'Skin' }),
    layers: made
      ? [
          { id: 'b', x: 0 },
          { id: 'a', x: 5.6789 },
        ]
      : [
          { id: 'a', x: 0 },
          { id: 'gone', x: 0 },
        ],
  },
  youtube: {
    title: made ? '{title} tall' : '{title}',
    description: made ? 'Tall' : 'Wide',
  },
});

/** As the application compares them: read from a file first. */
const parts = (made: boolean): LayoutPresetParts =>
  layoutPresetPartsWithAddedOptions(stored(made), BUILTIN_STYLES);

const STORED: MadeChanges = {
  'scenes:playerCard:0:style': 'c276af66f48b80c5',
  'scenes:playerCard:0:options': '2c06c923633fbc7a',
  'scenes:playerCard:0:theme': 'cc39a1fce5905b2d',
  'scenes:beatmapCard:0:style': '4e8d1d4952c9e0ac',
  'scenes:beatmapCard:0:options': '4db9d13522248cba',
  'scenes:beatmapCard:0:theme': '3f512de2e7a21607',
  'scenes:results:0:style': '88091d10aca41f0d',
  'scenes:results:0:options': '37615fe8bea5d0bf',
  'scenes:results:0:theme': '7aa1c061ecffa7dc',
  'scenes:results:0:icons': 'a8dba376e89d5e57',
  'scenes:results:0:hidden': 'ae510d9518ee0f66',
  'scenes:results:0:behind': 'cc8afd22e9929157',
  'scenes:results:1:style': 'e5600e5564a3e660',
  'scenes:results:1:options': '2341df5363f88a68',
  'scenes:results:1:theme': '6236c8124627f89d',
  'timeline:playerCard': 'd49e09f1aff87176',
  'timeline:beatmapCard': '77074ba4ad78d753',
  'timeline:results': '2f50453effaad38b',
  'timeline:introMusic': '6185058f61295522',
  'timeline:outroMusic': 'f9985e72930c7ad9',
  'timeline:failureTiming': '78f939c87d090b8f',
  'timeline:cardTransitions': 'f21d83459d35a3b4',
  'timeline:gameplayVolume': '16cd0d5105dd813a',
  'timeline:cardMusicVolume': '19cd120a02dd7c81',
  'timeline:musicVolume': '1be98f5ee974b0a1',
  'timeline:hitSoundsVolume': '3ffdb4b20f01c051',
  'timeline:effectsVolume': '17cd0ee400dd795b',
  'timeline:masterVolume': '18cd1077ffdd77c8',
  'timeline:normalizeLoudness': '4db211e55ff3801e',
  'timeline:targetLoudness': 'dbc6eba737ad8f86',
  'tracks:track:hud': '7c1d78ed8dfe081e',
  'tracks:track:own': '56a4e91f2fe722dc',
  'tracks:track:song': '8c755ed0415712fb',
  'tracks:track:gone': '77074ba4ad78d753',
  'tracks:playfield': 'dc3a236babb38842',
  'skin:name': '5605df4c09f691d3',
  'skin:cursorSize': 'e84217394de667e0',
  'skin:automaticCursorSize': '4db211e55ff3801e',
  'skin:hideHit300': '4db211e55ff3801e',
  'skin:skipIntro': '4db211e55ff3801e',
  'skin:ignoreBeatmapHitsounds': '4db211e55ff3801e',
  'skin:ignoreBeatmapColours': '4db211e55ff3801e',
  'skin:ignoreBeatmapSkin': '4db211e55ff3801e',
  'cursor:style': '8785a778f3a03257',
  'cursor:options': '6bbc1692ec283327',
  'export:resolution': '054d7dfe2d6b5f43',
  'export:frameRate': '87f051767092f4f9',
  'export:quality': 'aa09694a85b7f203',
  'export:encoder': '3a529821b2331778',
  'export:encoderOptions': '559f9a126c6feea3',
  'export:motionBlur': '310ca2630bc87ed2',
  'export:motionBlurOptions': '66b75192647a10eb',
  'export:fileName': 'b29c4a10d3680b1f',
  'thumb:style': 'e5600e5564a3e660',
  'thumb:styleOptions': 'b4483164d0763c57',
  'thumb:theme': '7aa1c061ecffa7dc',
  'thumb:modIcons': '77074ba4ad78d753',
  'thumb:styleHidden': '4db211e55ff3801e',
  'thumb:layer:a': '7e58703669993105',
  'thumb:layer:b': '7032aea2747b2b7d',
  'thumb:layer:gone': '77074ba4ad78d753',
  'youtube:title': 'b29c4a10d3680b1f',
  'youtube:description': '892da09c4a87de8f',
  'tracks:order': ['p', 'hud', 'own', 'song'],
  'thumb:order': ['b', 'a'],
};

describe('the record of a made project', () => {
  it('has these keys and digests', () => {
    expect(madeChangesOf(parts(false), parts(true), CONTEXT)).toEqual(STORED);
  });

  it('lists nothing of the project it was made of, and everything without it', () => {
    const [saved, now] = [parts(false), parts(true)];
    expect(layoutPresetChanges(saved, now, CONTEXT, undefined, STORED)).toEqual([]);
    // Projects of 0.4.0 and earlier also recorded the style of the failure effect.
    const older = { ...STORED, 'timeline:failureScreen': '0a0130e067091b8b' };
    expect(layoutPresetChanges(saved, now, CONTEXT, undefined, older)).toEqual([]);
    expect(layoutPresetChanges(saved, now, CONTEXT)).not.toEqual([]);
  });
});
