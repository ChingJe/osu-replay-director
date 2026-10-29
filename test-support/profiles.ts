/**
 * Style profiles and `.ordprofile` files for tests, made up at test time (no real player, skin,
 * picture or path): a profile of every part in the Showcase preset's look, one that also packs a
 * file (a tiny PNG named by an option of a style this version does not have, which a profile may
 * carry for a newer version), and the archive of a profile.
 */
import { createHash } from 'node:crypto';
import { AUTO_CURSOR_DEFAULTS } from '../packages/core/src/auto/auto-cursor.ts';
import {
  BUILTIN_PRESETS,
  BUILTIN_STYLES,
  DEFAULT_AUDIO_MIX,
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  DEFAULT_VIDEO_SETTINGS,
  applyPreset,
  assetEntryName,
} from '../packages/core/src/index.ts';
import type { Profile } from '../packages/core/src/index.ts';
import { PROFILE_FORMAT, PROFILE_FORMAT_VERSION } from '../packages/core/src/profile/profile.ts';
import { makeZip } from './archives.ts';
import type { ZipEntry } from './archives.ts';

/** A complete profile of every part (no files), in the Showcase preset's look. */
export function sampleProfile(name = 'Sample look'): Profile {
  const showcase = BUILTIN_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;
  const applied = applyPreset(showcase, BUILTIN_STYLES);
  const { segments: _segments, ...program } = structuredClone(DEFAULT_PROGRAM_SETTINGS);
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_FORMAT_VERSION,
    manifest: {
      name,
      author: 'Someone',
      createdAt: '2026-10-29T12:00:00.000Z',
      appVersion: '0.1.0',
      description: null,
      basePreset: 'builtin:showcase',
    },
    parts: {
      layout: applied.layout,
      theme: { ...applied.theme, accent: '#ff5fa2' },
      scenes: applied.scenes,
      timeline: {
        ...program,
        intro: {
          ...program.intro,
          playerCard: { enabled: true, durationMs: 3000 },
          beatmapCard: { enabled: false, durationMs: 4000 },
        },
        transition: { ...DEFAULT_TRANSITION },
      },
      skin: {
        name: 'Some Skin',
        gameplay: {
          backgroundDim: 0.8,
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
        audio: { music: 70, effects: 60, ...DEFAULT_AUDIO_MIX },
        fileNameTemplate: '{player} - {title}',
      },
      youtube: { title: '{player} | {title}', description: 'Rendered locally.' },
    },
    assets: [],
  };
}

/** A 1×1 PNG (any bytes after the signature do: only the signature is read). */
export const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * {@link sampleProfile} with an element of a style this version does not have, whose option
 * names `file` (a PNG), packed with it.
 */
export function profileWithAsset(file: Uint8Array = TINY_PNG): Profile {
  const profile = sampleProfile('Look with a logo');
  const hash = sha256Hex(file);
  const first = profile.parts.layout!.elements[0]!;
  profile.parts.layout!.elements.push({
    ...structuredClone(first),
    id: 'logo-1',
    type: 'image',
    styleId: 'future:image.logo',
    options: { picture: hash },
    rect: { x: 40, y: 40, width: 200, height: 200 },
    scenes: ['gameplay'],
  });
  profile.assets = [{ sha256: hash, type: 'png', name: 'logo.png', bytes: file.length }];
  return profile;
}

/** The `.ordprofile` bytes of `profile` and its files (by hash), plus any `extra` entries. */
export function profileArchive(
  profile: unknown,
  files: ReadonlyMap<string, Uint8Array> = new Map(),
  extra: readonly ZipEntry[] = [],
): Buffer {
  const entries: ZipEntry[] = [
    { name: 'profile.json', data: JSON.stringify(profile), deflate: true },
  ];
  for (const asset of (profile as Profile).assets ?? []) {
    const data = files.get(asset.sha256);
    if (data !== undefined) entries.push({ name: assetEntryName(asset), data });
  }
  return makeZip([...entries, ...extra]);
}
