/**
 * Layout presets for tests, made up at test time (no real player, skin, picture or path): a
 * layout preset of every part in the Showcase preset's look, and one that also packs a file (a tiny PNG
 * named by an option of a style this version does not have, which a layout preset may carry for a
 * newer version). Their `.ordlayout` files are in `layout-preset-archives.ts`.
 */
import { AUTO_CURSOR_DEFAULTS } from '../packages/core/src/auto/auto-cursor.ts';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  DEFAULT_VIDEO_SETTINGS,
  CLASSIC_THEME,
  applyBuiltinLayoutPreset,
} from '../packages/core/src/index.ts';
import type { LayoutPreset } from '../packages/core/src/index.ts';
import type { ElementClipType } from '../packages/core/src/edit/edit-timeline.ts';
import type {
  LayoutPresetTrackPlace,
  LayoutPresetVideoTrack,
} from '../packages/core/src/edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  kindFields,
} from '../packages/core/src/layout-presets/layout-preset.ts';
import { newElement, newThumbnailDesign } from '../packages/core/src/edit/thumbnail-edit.ts';

/** The accent every clip, card and the thumbnail of {@link sampleLayoutPreset} draws with. */
export const SAMPLE_ACCENT = '#ff5fa2';

/** A complete layout preset of every part (no files), in the Showcase preset's look. */
export function sampleLayoutPreset(name = 'Sample look'): LayoutPreset {
  const showcase = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;
  const applied = applyBuiltinLayoutPreset(showcase, BUILTIN_STYLES);
  const rules = structuredClone(DEFAULT_TIMELINE_RULES);
  for (const entry of applied.tracks.video) {
    if ('clips' in entry) {
      for (const clip of entry.clips) clip.theme = { ...clip.theme, accent: SAMPLE_ACCENT };
    }
  }
  for (const choices of Object.values(applied.scenes)) {
    for (const choice of choices) choice.theme = { ...choice.theme, accent: SAMPLE_ACCENT };
  }
  return {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name,
      author: 'Someone',
      createdAt: '2026-10-29T12:00:00.000Z',
      appVersion: '0.1.0',
      description: null,
      baseLayoutPreset: 'builtin:showcase',
    },
    parts: {
      tracks: applied.tracks,
      scenes: applied.scenes,
      timeline: {
        ...rules,
        intro: {
          ...rules.intro,
          playerCard: { enabled: true, duration: 2000 },
          beatmapCard: { enabled: false, duration: 4000 },
        },
      },
      skin: {
        name: 'Some Skin',
        gameplay: {
          cursorSize: 1.2,
          automaticCursorSize: false,
          hideHit300: true,
          skipIntro: true,
          ignoreBeatmapHitsounds: false,
          ignoreBeatmapColours: true,
          ignoreBeatmapSkin: false,
        },
      },
      cursor: { auto: { ...structuredClone(AUTO_CURSOR_DEFAULTS), style: 'natural', seed: 7 } },
      export: {
        video: { ...structuredClone(DEFAULT_VIDEO_SETTINGS), fps: 30, quality: 'archive' },
        fileNameTemplate: '{player} - {title}',
      },
      thumb: {
        ...newThumbnailDesign(),
        theme: { ...CLASSIC_THEME, accent: SAMPLE_ACCENT },
        layers: [newElement('image', 'user-1', 'Face')],
        fields: { rank: { kind: 'manual', value: '1' } },
      },
      youtube: { title: '{player} | {title}', description: 'Rendered locally.' },
    },
    assets: [],
    stylePacks: [],
  };
}

/** {@link sampleLayoutPreset} for a video of two plays: the second's playfield, sound and skin beside the first's. */
export function samplePairPreset(name = 'Sample pair'): LayoutPreset {
  const preset = sampleLayoutPreset(name);
  const { tracks, skin, timeline } = preset.parts;
  const field = tracks!.video.findIndex((entry) => 'role' in entry && entry.role === 'playfield');
  const { transform } = tracks!.video[field] as LayoutPresetTrackPlace;
  tracks!.video.splice(field + 1, 0, {
    role: 'playfield',
    id: 'playfield-of-2',
    play: 2,
    transform: structuredClone(transform!),
  });
  tracks!.audio.splice(1, 0, { role: 'gameplayAudio', id: 'gameplay-audio-of-2', play: 2 });
  const stems = { musicDb: -60, hitsoundsDb: -60, effectsDb: 0 };
  timeline!.mix = { ...timeline!.mix, others: [{ play: 2, volumeDb: -3, stems }] };
  skin!.others = [{ play: 2, name: 'Other Skin', gameplay: { ...skin!.gameplay, cursorSize: 1 } }];
  return { ...preset, ...kindFields({ shape: 'horizontal', plays: 2 }) };
}

/** A 1×1 PNG of one opaque colour (`solidPng(1, 1, [32, 96, 255, 255])` of `images.ts`). */
export const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x10, 0x49, 0x44, 0x41, 0x54, 0x78, 0x01, 0x01, 0x05, 0x00, 0xfa, 0xff,
  0x00, 0x20, 0x60, 0xff, 0xff, 0x04, 0xa2, 0x02, 0x7f, 0xee, 0xc6, 0x35, 0xc0, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/** The SHA-256 of {@link TINY_PNG}. */
export const TINY_PNG_SHA256 = '368156c0513296f9235eb6e11a6813b423b95d72dbe7c4de2543f1f5dc476ff4';

/**
 * {@link sampleLayoutPreset} with an element of a style this version does not have, whose option
 * names `file` (whose SHA-256 is `hash`), packed with it.
 */
export function layoutPresetWithAsset(
  file: Uint8Array = TINY_PNG,
  hash: string = TINY_PNG_SHA256,
): LayoutPreset {
  const layoutPreset = sampleLayoutPreset('Look with a logo');
  addElementTrack(layoutPreset, 'logo', 'image', 'builtin:image.logo', { picture: hash });
  layoutPreset.assets = [
    { sha256: hash, type: 'png', name: 'logo.png', bytes: file.length, packed: true },
  ];
  return layoutPreset;
}

/** Adds to the layout preset's tracks one track with one element clip of the given look. */
function addElementTrack(
  layoutPreset: LayoutPreset,
  id: string,
  type: ElementClipType,
  styleId: string,
  options: Record<string, number | string | boolean>,
): void {
  const tracks = layoutPreset.parts.tracks!;
  const source = tracks.video.find((entry) => 'clips' in entry)!;
  const base = structuredClone(source) as LayoutPresetVideoTrack;
  const reads = type !== 'image' && type !== 'video';
  const clip = {
    ...base.clips[0]!,
    id: `${id}-1`,
    type,
    styleId,
    options,
    replay: reads ? base.clips[0]!.replay : null,
  };
  const track: LayoutPresetVideoTrack = { ...base, id, name: id, group: null, clips: [clip] };
  const cards = tracks.video.findIndex((entry) => 'role' in entry && entry.role === 'cards');
  tracks.video.splice(cards, 0, track);
}

/**
 * {@link sampleLayoutPreset} with a combo element in the style of the pack `id` (`version`, the
 * file whose SHA-256 is `sha256`), whose options are `options`.
 */
export function layoutPresetWithPack(
  pack: { id: string; version: string; sha256: string },
  options: Record<string, number | string | boolean> = {},
  name = 'Look with a pack',
): LayoutPreset {
  const layoutPreset = sampleLayoutPreset(name);
  addElementTrack(layoutPreset, 'pack', 'combo', pack.id, options);
  layoutPreset.stylePacks = [{ ...pack }];
  return layoutPreset;
}

/**
 * {@link sampleLayoutPreset} with its results scene in the style of the pack `id` (`version`, the
 * file whose SHA-256 is `sha256`), whose options are `options`.
 */
export function layoutPresetWithScenePack(
  pack: { id: string; version: string; sha256: string },
  options: Record<string, number | string | boolean> = {},
  name = 'Look with a card pack',
): LayoutPreset {
  const layoutPreset = sampleLayoutPreset(name);
  layoutPreset.parts.scenes!.results = [
    { styleId: pack.id, options, theme: { ...CLASSIC_THEME, accent: SAMPLE_ACCENT } },
  ];
  layoutPreset.stylePacks = [{ ...pack }];
  return layoutPreset;
}

/** The most clips a time line may have; {@link crowdedLayoutPreset} holds this many on its own. */
const CROWD_CLIPS = 2000;
const CROWD_TRACKS = 61;
const CROWD_PER_TRACK = 33;

/**
 * A layout preset (valid on its own, as the library keeps it) whose tracks hold as many clips as a
 * time line may have, before the project's own: applying it to a project leaves some out.
 */
export function crowdedLayoutPreset(name = 'Too many clips'): LayoutPreset {
  const layoutPreset = sampleLayoutPreset(name);
  const { video, audio } = layoutPreset.parts.tracks!;
  const places = video.filter((entry) => 'role' in entry);
  const skip = video.find((entry) => 'clips' in entry && entry.id === 'skip');
  if (skip === undefined || !('clips' in skip)) throw new Error('The sample has no Skip track');
  const crowd = Array.from({ length: CROWD_TRACKS }, (_, track) => {
    // The last track takes what is left of the clips.
    const count =
      track < CROWD_TRACKS - 1
        ? CROWD_PER_TRACK
        : CROWD_CLIPS - CROWD_PER_TRACK * (CROWD_TRACKS - 1);
    return {
      ...structuredClone(skip),
      id: `crowd-${track}`,
      group: null,
      clips: Array.from({ length: count }, (_, clip) => ({
        ...structuredClone(skip.clips[0]!),
        id: `crowd-${track}-${clip}`,
      })),
    };
  });
  layoutPreset.parts = {
    tracks: { video: [places[0]!, places[1]!, ...crowd, places[2]!], audio, links: [], groups: [] },
  };
  layoutPreset.assets = [];
  return layoutPreset;
}
