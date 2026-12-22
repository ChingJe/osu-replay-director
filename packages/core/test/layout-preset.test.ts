import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VIDEO_SETTINGS } from '../src/export/job.ts';
import { AUTO_CURSOR_DEFAULTS } from '../src/auto/auto-cursor.ts';
import {
  LAYOUT_PRESET_FILE_EXTENSION,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryHash,
  assetEntryName,
} from '../src/layout-presets/archive.ts';
import type { ArchiveEntry } from '../src/archive-entries.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import {
  partsAssetHashes,
  layoutPresetWithParts,
} from '../src/layout-presets/layout-preset-parts.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import { applyBuiltinLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_PARTS,
  layoutPresetOfShape,
  shapeOfLayoutPreset,
} from '../src/layout-presets/layout-preset.ts';
import type { LayoutPreset, LayoutPresetPart } from '../src/layout-presets/layout-preset.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { newElement, newThumbnailDesign } from '../src/edit/thumbnail-edit.ts';
import type { ImageElement } from '../src/thumbnail/design.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { packingBlock, packingBlockText, planPacking } from '../src/layout-presets/packing.ts';
import { transform } from './edit-fixtures.ts';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_E = 'e'.repeat(64);
const HASH_S = '5'.repeat(64);

/** A thumbnail with a rectangle and a picture layer showing a picture of the asset folder. */
function sampleThumb() {
  const design = newThumbnailDesign();
  const face = newElement('image', 'user-2', 'Face') as ImageElement;
  face.source = { sha256: HASH_E, type: 'webp', name: 'face.webp' };
  design.layers = [newElement('rect', 'user-1', 'Panel'), face];
  design.fields = { player: { kind: 'manual', value: 'Someone' }, rank: { kind: 'source' } };
  return design;
}

/** A registry whose image style's file is an option of PNG and WebP files only. */
const REGISTRY = createStyleRegistry([
  ...BUILTIN_STYLES.styles.filter((style) => style.id !== 'builtin:image.plain'),
  {
    id: 'builtin:image.plain',
    type: 'image',
    name: 'Picture',
    needs: [],
    options: [{ key: 'asset', kind: 'asset', label: 'File', default: '', types: ['png', 'webp'] }],
  },
]);

/** Saved tracks: the Showcase preset's, a logo over the play and a voice-over file, linked. */
function sampleTracks(): LayoutPresetTracks {
  const tracks = applyBuiltinLayoutPreset(BUILTIN_LAYOUT_PRESETS[1]!, BUILTIN_STYLES).tracks;
  const track = { name: '', group: null, locked: false };
  const sound = {
    gainDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    volume: [],
    inPoint: 0,
    stream: 0,
    loop: false,
    speed: 1,
    keepPitch: true,
  };
  const timing = { start: { to: 'gameplayStart', offset: 0 }, end: { duration: 4000 } } as const;
  tracks.video.push({
    ...track,
    id: 'logo',
    kind: 'video',
    disabled: false,
    transitions: [],
    clips: [
      {
        id: 'logo-1',
        kind: 'element',
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        type: 'image',
        styleId: 'builtin:image.plain',
        options: { asset: HASH_A },
        theme: CLASSIC_THEME,
        anchor: 'auto',
        replay: null,
        media: { inPoint: 0, speed: 1 },
        transform: transform({ x: 40, y: 40, width: 200, height: 200 }),
        timing,
      },
    ],
  });
  tracks.audio.push({
    ...track,
    id: 'voice',
    kind: 'audio',
    muted: false,
    volumeDb: 0,
    clips: [
      {
        id: 'voice-1',
        kind: 'media',
        disabled: false,
        name: null,
        ...sound,
        source: { kind: 'asset', asset: { sha256: HASH_S, type: 'wav', name: 'voice.wav' } },
        timing,
      },
    ],
  });
  tracks.links.push({ id: 'link-logo-1', clips: ['logo-1', 'voice-1'], fadesLinked: true });
  return tracks;
}

/** The saved video track `id` of a layout preset, and its path. */
function trackOf(preset: LayoutPreset, id: string) {
  const index = preset.parts.tracks!.video.findIndex((entry) => 'id' in entry && entry.id === id);
  const track = preset.parts.tracks!.video[index];
  if (track === undefined || !('clips' in track)) throw new Error(`no track ${id}`);
  return { track, clip: track.clips[0]!, path: `parts.tracks.video[${index}]` };
}

/** A track of one image clip of the file `hash` over the play, added to the tracks. */
function addImageTrack(
  preset: LayoutPreset,
  id: string,
  hash: string,
  styleId = 'builtin:image.plain',
) {
  const { track } = trackOf(preset, 'logo');
  const copy = structuredClone(track);
  copy.id = id;
  copy.clips[0]!.id = `${id}-1`;
  copy.clips[0]!.styleId = styleId;
  copy.clips[0]!.options = { asset: hash };
  const places = preset.parts.tracks!.video.length;
  preset.parts.tracks!.video.splice(places, 0, copy);
  return copy;
}

/** A complete layout preset of every part, made up (no real player, file or path). */
function sampleLayoutPreset(): LayoutPreset {
  const applied = applyBuiltinLayoutPreset(BUILTIN_LAYOUT_PRESETS[1]!, BUILTIN_STYLES);
  return {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name: 'Sample look',
      author: 'Someone',
      createdAt: '2026-10-29T12:00:00.000Z',
      appVersion: '0.1.0',
      description: null,
      baseLayoutPreset: 'builtin:showcase',
    },
    parts: {
      scenes: applied.scenes,
      timeline: structuredClone(DEFAULT_TIMELINE_RULES),
      tracks: sampleTracks(),
      skin: {
        name: 'Some Skin',
        gameplay: {
          cursorSize: 1,
          automaticCursorSize: false,
          hideHit300: true,
          skipIntro: true,
          ignoreBeatmapHitsounds: false,
          ignoreBeatmapColours: false,
          ignoreBeatmapSkin: true,
        },
      },
      cursor: { auto: structuredClone(AUTO_CURSOR_DEFAULTS) },
      export: {
        video: structuredClone(DEFAULT_VIDEO_SETTINGS),
        fileNameTemplate: '{player} - {title}',
      },
      thumb: sampleThumb(),
      youtube: { title: '{player} | {title} {acc}%', description: 'Rendered locally.' },
    },
    assets: [
      { sha256: HASH_A, type: 'png', name: 'logo.png', bytes: 1234, packed: true },
      { sha256: HASH_E, type: 'webp', name: 'face.webp', bytes: 99, packed: true },
      { sha256: HASH_S, type: 'wav', name: 'voice.wav', bytes: 5000, packed: true },
    ],
    stylePacks: [],
  };
}

function edited(edit: (layoutPreset: LayoutPreset & Record<string, unknown>) => void): unknown {
  const layoutPreset = sampleLayoutPreset() as LayoutPreset & Record<string, unknown>;
  edit(layoutPreset);
  return layoutPreset;
}

const check = (value: unknown) => checkLayoutPreset(value, REGISTRY);

describe('checkLayoutPreset', () => {
  it('accepts complete layout presets, and layout presets of only some parts', () => {
    expect(check(sampleLayoutPreset())).toBeNull();
    expect(
      check(
        edited((p) => {
          p.parts = {};
          p.assets = [];
        }),
      ),
    ).toBeNull();
    expect(check(edited((p) => delete p.parts.youtube))).toBeNull();
  });

  it('round-trips through JSON unchanged', () => {
    const json = JSON.stringify(sampleLayoutPreset());
    const read = readLayoutPresetJson(json, REGISTRY);
    expect(read).toEqual({ layoutPreset: sampleLayoutPreset(), upgraded: false });
    expect(JSON.stringify((read as { layoutPreset: LayoutPreset }).layoutPreset)).toBe(json);
  });

  it('has every part on its own: each alone is a layout preset', () => {
    const full = sampleLayoutPreset();
    const parts: LayoutPresetPart[] = [...LAYOUT_PRESET_PARTS];
    expect(Object.keys(full.parts).sort()).toEqual([...parts].sort());
    for (const part of parts) {
      const only = {
        ...full,
        parts: { [part]: full.parts[part] },
        assets:
          part === 'tracks'
            ? [full.assets[0], full.assets[2]]
            : part === 'thumb'
              ? [full.assets[1]]
              : [],
      };
      expect(check(only), part).toBeNull();
    }
  });

  it('accepts styles and options this version does not have, as stored data', () => {
    expect(
      check(
        edited((p) => {
          const skip = trackOf(p, 'skip').clip;
          skip.styleId = 'builtin:skip.neon';
          skip.options = { glow: 3, colour: '#ffffff' };
          // An option a newer version added to a style this one has.
          trackOf(p, 'countdown').clip.options = { warp: true };
        }),
      ),
    ).toBeNull();
  });

  it('refuses hostile and broken data at the first wrong field', () => {
    const cases: [string, unknown][] = [
      ['layoutPreset must be an object', null],
      ['layoutPreset must be an object', [sampleLayoutPreset()]],
      ['layoutPreset must be an object with the fields', edited((p) => (p.extra = 1))],
      ['layoutPreset.format must be', edited((p) => Object.assign(p, { format: 'zip' }))],
      [
        `layoutPreset.version must be ${LAYOUT_PRESET_FORMAT_VERSION}`,
        edited((p) => Object.assign(p, { version: 3 })),
      ],
      [
        'manifest.name must be a text of 1 to 80',
        edited((p) => (p.manifest.name = 'x'.repeat(81))),
      ],
      ['manifest.name must be a text without NUL', edited((p) => (p.manifest.name = 'a\0b'))],
      [
        'manifest.createdAt must be an ISO 8601',
        edited((p) => (p.manifest.createdAt = 'yesterday')),
      ],
      [
        'manifest must be an object with the fields',
        edited((p) => Object.assign(p.manifest, { email: 'x' })),
      ],
      // Paths and secrets have no field to go in.
      [
        'parts.export must be an object with the fields',
        edited((p) => Object.assign(p.parts.export!, { folder: 'C:\\Videos' })),
      ],
      [
        'parts.export must be an object with the fields video, fileNameTemplate',
        edited((p) =>
          Object.assign(p.parts.export!, { audio: { music: 70, effects: 60, normalize: true } }),
        ),
      ],
      [
        'parts.export must be an object with the fields',
        edited((p) => Object.assign(p.parts.export!, { ffmpegPath: '/usr/bin/ffmpeg' })),
      ],
      [
        'parts must be an object with the fields',
        edited((p) => Object.assign(p.parts, { osuApi: { secret: 's' } })),
      ],
      [
        'parts must be an object with the fields',
        edited((p) => Object.assign(p.parts, { segments: [] })),
      ],
      [
        'parts.skin must be an object with the fields',
        edited((p) => Object.assign(p.parts.skin!, { path: '/home/me/skins' })),
      ],
      [
        'parts.tracks.video[',
        edited((p) => (trackOf(p, 'skip').clip.styleId = 'builtin:pp.classic')),
      ],
      [
        '.options must be keyed by option keys',
        edited((p) => (trackOf(p, 'skip').clip.options = JSON.parse('{"__proto__": 1}'))),
      ],
      [
        '.options.x must be a number, true, false or a text',
        edited((p) => (trackOf(p, 'skip').clip.options = { x: [1] } as never)),
      ],
      [
        '.options.fc must be a valid boolean option',
        edited((p) => (trackOf(p, 'pp').clip.options = { fc: 'yes' })),
      ],
      [
        '.transform.rotation.value must be a number',
        edited(
          (p) => (trackOf(p, 'skip').clip.transform.rotation.value = Number.POSITIVE_INFINITY),
        ),
      ],
      [
        'parts.scenes.results[0].theme.fonts.body must be one of',
        edited((p) => (p.parts.scenes!.results[0]!.theme.fonts.body = 'Comic Sans' as never)),
      ],
      [
        'parts.thumb.theme.accent must be a colour',
        edited((p) => (p.parts.thumb!.theme.accent = 'pink')),
      ],
      [
        '.clips[0].theme.accent must be a colour',
        edited((p) => (trackOf(p, 'pp').clip.theme.accent = 'pink')),
      ],
      [
        // A file made by version 1 may still carry the theme as a part of its own.
        'parts.theme.fonts.body must be one of',
        edited(
          (p) =>
            (p.parts.theme = {
              ...CLASSIC_THEME,
              fonts: { ...CLASSIC_THEME.fonts, body: 'Comic Sans' as never },
            }),
        ),
      ],
      [
        'parts.scenes.results[0].styleId must be a style of the results scene',
        edited((p) => (p.parts.scenes!.results[0]!.styleId = 'builtin:playerCard.block')),
      ],
      [
        'parts.scenes.results[0] must be an object with the fields styleId, options',
        edited((p) => Object.assign(p.parts.scenes!.results[0]!, { template: {} })),
      ],
      [
        'parts.scenes.results[0].options.big must be a number, true, false or a text',
        edited((p) => Object.assign(p.parts.scenes!.results[0]!.options, { big: [] })),
      ],
      [
        'parts.timeline.failure.effectMs must be a number from',
        edited((p) => (p.parts.timeline!.failure.effectMs = 99_999)),
      ],
      [
        'parts.youtube.description must be a text of 0 to 10000',
        edited((p) => (p.parts.youtube!.description = 'x'.repeat(10_001))),
      ],
      ['assets[0].sha256 must be a SHA-256', edited((p) => (p.assets[0]!.sha256 = '../../evil'))],
      ['assets[0].bytes must be a number from 1 to', edited((p) => (p.assets[0]!.bytes = 0))],
      [
        'assets[0].type must be a kind of file its option takes',
        edited((p) => (p.assets[0]!.type = 'mp4')),
      ],
      [
        'assets[3] must be a file the parts use',
        edited((p) =>
          p.assets.push({
            sha256: HASH_B,
            type: 'png',
            name: 'unused.png',
            bytes: 1,
            packed: true,
          }),
        ),
      ],
      [
        `assets must be a list with every file the parts use (${HASH_A} is missing)`,
        edited((p) => (p.assets = p.assets.slice(2))),
      ],
      [
        `assets must be a list with every file the parts use (${HASH_E} is missing)`,
        edited((p) => p.assets.splice(1, 1)),
      ],
      [
        'assets[1].type must be a kind of file its option takes',
        edited((p) => (p.assets[1]!.type = 'png')),
      ],
      [
        'parts.thumb.layers[1].source.type must be one of png, jpeg, webp',
        edited((p) => {
          (p.parts.thumb!.layers[1] as ImageElement).source = {
            sha256: HASH_E,
            type: 'mp4',
            name: 'face.mp4',
          };
          p.assets[1]!.type = 'mp4';
        }),
      ],
      [
        'parts.thumb.layers[0].alpha must be a number from 0 to 1',
        edited((p) => Object.assign(p.parts.thumb!.layers[0]!, { alpha: 2 })),
      ],
      [
        'assets[3].sha256 must be a file not listed before',
        edited((p) => p.assets.push({ ...p.assets[0]! })),
      ],
      [
        'assets must be files of at most',
        edited((p) => {
          // Four files of 300 MB each, all used.
          delete p.parts.thumb;
          p.parts.tracks!.audio.pop();
          p.parts.tracks!.links = [];
          p.assets = [HASH_A, HASH_B, 'c'.repeat(64), 'd'.repeat(64)].map((sha256, i) => ({
            sha256,
            type: 'png' as const,
            name: `f${i}.png`,
            bytes: 300 * 1024 * 1024,
            packed: true,
          }));
          for (const [i, hash] of [HASH_B, 'c'.repeat(64), 'd'.repeat(64)].entries()) {
            addImageTrack(p, `extra-${i}`, hash);
          }
        }),
      ],
    ];
    for (const [message, value] of cases) expect(check(value), message).toContain(message);
  });

  it('counts a hash under an option a known style does not have as a file it may use', () => {
    // A newer version added a file option to a style this one has.
    const layoutPreset = edited((p) => {
      const pp = trackOf(p, 'pp').clip;
      pp.options = { ...pp.options, badge: HASH_B };
      p.assets.push({ sha256: HASH_B, type: 'png', name: 'badge.png', bytes: 10, packed: true });
    });
    expect(check(layoutPreset)).toBeNull();
  });

  it('lists a linked file by name only: it can be named but never packed', () => {
    const LINK = `link-${'c'.repeat(32)}`;
    const named = (packed: boolean) =>
      edited((p) => {
        const pp = trackOf(p, 'pp').clip;
        pp.options = { ...pp.options, badge: LINK };
        p.assets.push({ sha256: LINK, type: 'mp4', name: 'clip.mp4', bytes: 99, packed });
      });
    expect(check(named(false))).toBeNull();
    expect(check(named(true))).toContain('assets[3].packed must be false for a linked file');
  });

  it('requires a file named by several options to suit all of them, in any order', () => {
    const narrow = createStyleRegistry([
      ...REGISTRY.styles,
      {
        id: 'builtin:image.narrow',
        type: 'image',
        name: 'Narrow picture',
        needs: [],
        options: [{ key: 'asset', kind: 'asset', label: 'File', default: '', types: ['webp'] }],
      },
    ]);
    for (const order of ['narrow first', 'plain first']) {
      const layoutPreset = edited((p) => {
        const second = addImageTrack(p, 'narrow', HASH_A, 'builtin:image.narrow');
        if (order === 'narrow first') {
          // Before the logo in the tracks.
          const list = p.parts.tracks!.video;
          list.splice(list.indexOf(second), 1);
          list.splice(
            list.findIndex((entry) => 'id' in entry && entry.id === 'logo'),
            0,
            second,
          );
        }
      });
      // The plain picture takes png and webp, the narrow one webp only: png suits one, webp both.
      expect(checkLayoutPreset(layoutPreset, narrow), order).toBe(
        'assets[0].type must be a kind of file its option takes',
      );
      (layoutPreset as LayoutPreset).assets[0]!.type = 'webp';
      expect(checkLayoutPreset(layoutPreset, narrow), order).toBeNull();
    }
  });

  it('counts a hash among the options of an unknown style as a file it may use', () => {
    const layoutPreset = edited((p) => {
      trackOf(p, 'logo').clip.styleId = 'builtin:image.framed';
    });
    expect(check(layoutPreset)).toBeNull();
  });
});

describe('the tracks part', () => {
  it('is checked against the registry’s styles and the files', () => {
    const cases: [string, unknown][] = [
      [
        '.type must be',
        edited((p) => ((trackOf(p, 'logo').clip as { type: string }).type = 'playfield')),
      ],
      [
        "parts.tracks.audio[2].clips[0].source.asset must be a file of the job's assets",
        edited((p) => {
          p.assets = p.assets.slice(0, 2);
        }),
      ],
      [
        'assets[2] must be a file the parts use',
        edited((p) => {
          const sound = p.parts.tracks!.audio[2] as { clips: unknown[] };
          sound.clips = [];
          p.parts.tracks!.links = [];
        }),
      ],
      [
        "parts.tracks.audio[2].clips[0].source.asset must be a file of the job's assets",
        edited((p) => (p.assets[2]!.type = 'mp3')),
      ],
      [
        'parts.tracks must be an object with the fields',
        edited((p) => Object.assign(p.parts.tracks!, { extra: 1 })),
      ],
    ];
    for (const [message, value] of cases) expect(check(value)).toContain(message);
  });

  it('puts the sound files of the tracks among the files a part uses', () => {
    const layoutPreset = sampleLayoutPreset();
    expect(partsAssetHashes(layoutPreset.parts).has(HASH_S)).toBe(true);
    expect(layoutPresetWithParts(layoutPreset, ['tracks']).assets.map((a) => a.sha256)).toEqual([
      HASH_A,
      HASH_S,
    ]);
    // Without the tracks there is nothing to show: no file of theirs is packed.
    const without = layoutPresetWithParts(layoutPreset, ['scenes']);
    expect(without.assets).toEqual([]);
    expect(check(without)).toBeNull();
  });
});

describe('files that are only named', () => {
  const big = 400 * 1024 * 1024;

  it('may be of any size, and are not counted against the limits', () => {
    const layoutPreset = edited((p) => {
      p.assets[2] = { ...p.assets[2]!, bytes: big, packed: false };
    });
    expect(check(layoutPreset)).toBeNull();
    const packed = edited((p) => {
      p.assets[2] = { ...p.assets[2]!, bytes: big, packed: true };
    });
    expect(check(packed)).toContain('assets[2].bytes must be a number from 1 to');
    expect(check(edited((p) => Object.assign(p.assets[0]!, { packed: 'yes' })))).toBe(
      'assets[0].packed must be true or false',
    );
  });

  it('are not expected in the archive, and one that is there is refused', () => {
    const json: ArchiveEntry = {
      name: 'layout-preset.json',
      kind: 'file',
      size: 2000,
      packedSize: 800,
    };
    const logo: ArchiveEntry = {
      name: assetEntryName({ sha256: HASH_A, type: 'png' }),
      kind: 'file',
      size: 1234,
      packedSize: 1234,
    };
    const { thumb: _thumb, tracks: _tracks, ...parts } = sampleLayoutPreset().parts;
    const named = {
      ...sampleLayoutPreset(),
      parts,
      assets: [{ ...sampleLayoutPreset().assets[0]!, packed: false }],
    };
    expect(archiveAssetsProblem(named, [json])).toBeNull();
    expect(archiveAssetsProblem(named, [json, logo])).toBe(
      `assets/${HASH_A}.png is not a file the layout preset lists`,
    );
  });

  it('are chosen smallest first, within a file and the total', () => {
    const file = (sha256: string, mb: number) => ({ sha256, bytes: mb * 1024 * 1024 });
    const plan = planPacking([
      file('a', 300),
      file('b', 300),
      file('c', 300),
      file('d', 200),
      file('e', 301),
      file('f', 10),
    ]);
    // 10 + 200 + 300 + 300 = 810 MB; the third 300 MB file would pass 1 GB; 301 MB is too large.
    expect([...plan.packed].sort()).toEqual(['a', 'b', 'd', 'f']);
    expect([...plan.named].sort()).toEqual(['c', 'e']);
    expect(planPacking([])).toEqual({ packed: new Set(), named: new Set() });
  });

  it('leave out what the user chose not to pack, which then takes no room', () => {
    const file = (sha256: string, mb: number) => ({ sha256, bytes: mb * 1024 * 1024 });
    const files = [file('a', 300), file('b', 300), file('c', 300), file('d', 200)];
    // Alone, 300 + 300 + 200 = 800 MB are packed and the third 300 MB file does not fit.
    expect([...planPacking(files).named]).toEqual(['c']);
    // Leaving 'a' out makes room for 'c', and 'a' is only named.
    const plan = planPacking(files, { exclude: new Set(['a']) });
    expect([...plan.packed].sort()).toEqual(['b', 'c', 'd']);
    expect([...plan.named]).toEqual(['a']);
    // Leaving everything out packs nothing; a hash that is not a file changes nothing.
    expect(planPacking(files, { exclude: new Set(['a', 'b', 'c', 'd', 'z']) }).packed.size).toBe(0);
  });

  it('say why a file cannot be ticked: too large for one file, or no room left in the total', () => {
    const mb = 1024 * 1024;
    expect(packingBlock(300 * mb, 0)).toBeNull();
    expect(packingBlock(301 * mb, 0)).toBe('too-large');
    expect(packingBlock(300 * mb, 724 * mb)).toBeNull();
    expect(packingBlock(300 * mb, 725 * mb)).toBe('no-room');
    expect(packingBlockText('too-large')).toMatch(/300 MB/);
    expect(packingBlockText('no-room')).toMatch(/1 GB/);
  });

  it('never pack a linked file, whatever its size, and take no room for it', () => {
    const link = `link-${'a'.repeat(32)}`;
    expect(packingBlock(1024, 0, link)).toBe('linked');
    expect(packingBlock(1024, 0, 'a'.repeat(64))).toBeNull();
    expect(packingBlockText('linked')).toMatch(/Linked file/);
    const files = [
      { sha256: link, bytes: 10 },
      { sha256: 'b'.repeat(64), bytes: 300 * 1024 * 1024 },
      { sha256: 'c'.repeat(64), bytes: 300 * 1024 * 1024 },
      { sha256: 'd'.repeat(64), bytes: 300 * 1024 * 1024 },
    ];
    const plan = planPacking(files);
    expect([...plan.named]).toEqual([link]);
    expect(plan.packed.size).toBe(3);
  });
});

describe('reading layout preset JSON', () => {
  const read = (value: unknown) => readLayoutPresetJson(JSON.stringify(value), REGISTRY);

  it('reads a layout preset of the current version', () => {
    const layoutPreset = sampleLayoutPreset();
    expect(read(layoutPreset)).toEqual({ layoutPreset, upgraded: false });
  });

  it('refuses a layout preset of a newer version, saying so', () => {
    for (const version of [3, 99]) {
      expect(read({ ...sampleLayoutPreset(), version })).toEqual({
        error:
          'This layout preset was made by a newer version of osu-replay-director. Update the app to open it.',
        newer: true,
      });
    }
    // Whatever else it holds, a layout preset of another version is not read, not even to say what is wrong with it.
    expect(read({ ...sampleLayoutPreset(), version: 3, parts: { skin: 7 } })).toEqual({
      error:
        'This layout preset was made by a newer version of osu-replay-director. Update the app to open it.',
      newer: true,
    });
  });

  it('refuses newer versions, other files and oversized JSON before checking them', () => {
    for (const version of [0, 1.5, '4', null]) {
      expect(read({ ...sampleLayoutPreset(), version })).toEqual({
        error: 'This layout preset has no format version this version can read.',
      });
    }
    expect(read({ format: 'something else' })).toEqual({
      error: 'This is not an osu-replay-director layout preset.',
    });
    expect(readLayoutPresetJson('{', REGISTRY)).toEqual({
      error: 'layout-preset.json is not valid JSON',
    });
    // Longer than the limit in UTF-16 code units: refused without counting its bytes.
    expect(readLayoutPresetJson(' '.repeat(24 * 1024 * 1024 + 1), REGISTRY)).toEqual({
      error: 'layout-preset.json must be at most 25165824 bytes',
    });
    // 24 MB counted in UTF-8: twelve million two-byte characters plus a little more.
    const big = JSON.stringify({ ...sampleLayoutPreset(), padding: 'é'.repeat(12_700_000) });
    expect(readLayoutPresetJson(big, REGISTRY)).toEqual({
      error: 'layout-preset.json must be at most 25165824 bytes',
    });
    expect(
      readLayoutPresetJson(JSON.stringify({ ...sampleLayoutPreset(), padding: 1 }), REGISTRY),
    ).toMatchObject({
      error: expect.stringMatching(/^layoutPreset must be an object with the fields/),
    });
  });

  it('refuses the time line part of an older format by its fields', () => {
    const older = sampleLayoutPreset() as unknown as { parts: Record<string, unknown> };
    // The rules of a new time line before the tracks: a flat list of lengths.
    older.parts.timeline = { introSeconds: 5, outroSeconds: 9, failureStyle: 'freeze' };
    expect(read(older)).toEqual({
      error: expect.stringMatching(/^parts\.timeline must be an object with the fields/),
    });
  });

  it('requires the fields of the current version', () => {
    const layoutPreset = sampleLayoutPreset();
    const { ignoreBeatmapSkin: _gone, ...gameplay } = layoutPreset.parts.skin!.gameplay;
    const skin = { name: 'Some Skin', gameplay };
    expect(read({ ...layoutPreset, parts: { skin }, assets: [] })).toMatchObject({
      error: 'parts.skin.gameplay.ignoreBeatmapSkin must be present',
    });
  });
});

describe('the shape of a layout preset', () => {
  const vertical = (): LayoutPreset => ({ ...sampleLayoutPreset(), shape: 'vertical' });

  it('is horizontal where the file says nothing, and nothing is written for it', () => {
    const stored = sampleLayoutPreset();
    expect(shapeOfLayoutPreset(stored)).toBe('horizontal');
    const read = readLayoutPresetJson(JSON.stringify(stored), REGISTRY);
    expect(read).toEqual({ layoutPreset: stored, upgraded: false });
    expect(JSON.stringify((read as { layoutPreset: LayoutPreset }).layoutPreset)).toBe(
      JSON.stringify(stored),
    );
    expect(layoutPresetWithParts(stored, LAYOUT_PRESET_PARTS, REGISTRY)).not.toHaveProperty(
      'shape',
    );
  });

  it('is read from the file and stays with the parts taken out of it', () => {
    const read = readLayoutPresetJson(JSON.stringify(vertical()), REGISTRY);
    expect(read).toEqual({ layoutPreset: vertical(), upgraded: false });
    expect(shapeOfLayoutPreset(vertical())).toBe('vertical');
    expect(shapeOfLayoutPreset(layoutPresetWithParts(vertical(), ['tracks'], REGISTRY))).toBe(
      'vertical',
    );
  });

  it('is only ever written as vertical', () => {
    for (const shape of ['horizontal', 'square', null, undefined, 1]) {
      expect(check({ ...sampleLayoutPreset(), shape }), String(shape)).toBe(
        'layoutPreset.shape must be "vertical", or left out for a horizontal video; any other shape needs a newer osu-replay-director',
      );
    }
  });

  it('may say that the backgrounds are in the middle, or nothing of it', () => {
    const given = (horizontalPicture: unknown) => {
      const preset = vertical();
      Object.assign(preset.parts.tracks!, { horizontalPicture });
      return preset;
    };
    expect(check(vertical())).toBeNull();
    expect(check(given(true))).toBeNull();
    expect(check(given(false))).toBe('parts.tracks.horizontalPicture must be one of true');
    expect(readLayoutPresetJson(JSON.stringify(given(true)), REGISTRY)).toEqual({
      layoutPreset: given(true),
      upgraded: false,
    });
  });

  it('is given and taken away without touching the rest', () => {
    const horizontal = sampleLayoutPreset();
    expect(layoutPresetOfShape(horizontal, 'vertical')).toEqual(vertical());
    expect(layoutPresetOfShape(vertical(), 'horizontal')).toStrictEqual(horizontal);
  });
});

describe('the .ordlayout archive', () => {
  const json: ArchiveEntry = {
    name: 'layout-preset.json',
    kind: 'file',
    size: 2000,
    packedSize: 800,
  };
  const logo: ArchiveEntry = {
    name: assetEntryName({ sha256: HASH_A, type: 'png' }),
    kind: 'file',
    size: 1234,
    packedSize: 1234,
  };

  it('is a file of its own extension', () => {
    expect(LAYOUT_PRESET_FILE_EXTENSION).toBe('.ordlayout');
  });

  it('names packed files by their hash and kind', () => {
    expect(logo.name).toBe(`assets/${HASH_A}.png`);
    expect(assetEntryName({ sha256: HASH_B, type: 'jpeg' })).toBe(`assets/${HASH_B}.jpg`);
    expect(assetEntryHash(logo.name)).toBe(HASH_A);
    expect(assetEntryHash('assets/../layout-preset.json')).toBeNull();
  });

  it('accepts only layout-preset.json and packed files, as plain files within the limits', () => {
    expect(archiveProblem([json, logo])).toBeNull();
    const cases: [string, ArchiveEntry[]][] = [
      ['the file has no layout-preset.json', [logo]],
      ['layout-preset.json is listed twice', [json, json]],
      [
        '../layout-preset.json has no place in a layout preset',
        [json, { ...logo, name: '../layout-preset.json' }],
      ],
      ['/etc/passwd has no place in a layout preset', [json, { ...logo, name: '/etc/passwd' }]],
      [
        'assets\\aaaa.png has no place in a layout preset',
        [json, { ...logo, name: 'assets\\aaaa.png' }],
      ],
      ['assets/ is not a plain file', [json, { ...logo, name: 'assets/', kind: 'directory' }]],
      [`${logo.name} is not a plain file`, [json, { ...logo, kind: 'symlink' }]],
      [
        `assets/${HASH_A}.svg has no place in a layout preset`,
        [json, { ...logo, name: `assets/${HASH_A}.svg` }],
      ],
      ['notes.txt has no place in a layout preset', [json, { ...logo, name: 'notes.txt' }]],
      [
        'layout-preset.json is larger than 25165824 bytes',
        [{ ...json, size: 25 * 1024 * 1024, packedSize: 25 * 1024 * 1024 }],
      ],
      [
        `${logo.name} unpacks to more than 100 times its size`,
        [json, { ...logo, size: 10_000_000, packedSize: 1000 }],
      ],
      ['the file has more than 165 entries', Array.from({ length: 166 }, () => json)],
      [
        `${logo.name} has no packed size`,
        [json, { ...logo, size: 10_000_000, packedSize: Number.NaN }],
      ],
      [`${logo.name} has no packed size`, [json, { ...logo, packedSize: -1 }]],
    ];
    for (const [message, entries] of cases) expect(archiveProblem(entries)).toBe(message);
  });

  it('matches the packed files to the layout preset', () => {
    const { thumb: _thumb, ...parts } = sampleLayoutPreset().parts;
    const layoutPreset = {
      ...sampleLayoutPreset(),
      parts,
      assets: sampleLayoutPreset().assets.slice(0, 1),
    };
    expect(archiveAssetsProblem(layoutPreset, [json, logo])).toBeNull();
    expect(archiveAssetsProblem(layoutPreset, [json])).toBe('the file logo.png is missing');
    expect(archiveAssetsProblem(layoutPreset, [json, { ...logo, size: 1 }])).toBe(
      'the file logo.png is not the size listed',
    );
    const extra = { ...logo, name: `assets/${HASH_B}.png` };
    expect(archiveAssetsProblem(layoutPreset, [json, logo, extra])).toBe(
      `assets/${HASH_B}.png is not a file the layout preset lists`,
    );
  });
});

describe('the skin of a saved clip’s mod icons', () => {
  /** The first saved element clip of the sample layout preset. */
  const firstClip = (layoutPreset: LayoutPreset): Record<string, unknown> => {
    const entry = layoutPreset.parts.tracks!.video.find((track) => 'clips' in track)!;
    return (entry as { clips: Record<string, unknown>[] }).clips[0]!;
  };

  it('is kept by its name', () => {
    expect(check(edited((p) => (firstClip(p).skinName = 'Some skin')))).toBeNull();
    expect(check(edited((p) => (firstClip(p).skinName = 'x'.repeat(255))))).toBeNull();
  });

  it('is not a library id, an empty name or a name too long', () => {
    expect(check(edited((p) => (firstClip(p).skinId = 'imported:Some skin')))).not.toBeNull();
    expect(check(edited((p) => (firstClip(p).skinName = '')))).toContain('skinName');
    expect(check(edited((p) => (firstClip(p).skinName = 'x'.repeat(256))))).toContain('skinName');
    expect(check(edited((p) => (firstClip(p).skinName = 5)))).toContain('skinName');
  });

  it('is absent from a layout preset saved before there was a choice', () => {
    const json = JSON.stringify(sampleLayoutPreset());
    expect(json).not.toContain('skinName');
    expect(json).not.toContain('skinId');
  });
});
