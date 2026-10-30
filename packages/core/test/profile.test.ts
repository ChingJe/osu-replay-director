import { describe, expect, it } from 'vitest';
import { DEFAULT_AUDIO_MIX, DEFAULT_VIDEO_SETTINGS } from '../src/export/job.ts';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION } from '../src/export/program.ts';
import { AUTO_CURSOR_DEFAULTS } from '../src/auto/auto-cursor.ts';
import {
  PROFILE_FILE_EXTENSION,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryHash,
  assetEntryName,
} from '../src/profile/archive.ts';
import type { ArchiveEntry } from '../src/profile/archive.ts';
import { BUILTIN_PRESETS } from '../src/profile/builtin-presets.ts';
import { checkProfile } from '../src/profile/check-profile.ts';
import { migrateProfile, readProfileJson } from '../src/profile/migrate-profile.ts';
import { applyPreset } from '../src/profile/presets.ts';
import { PROFILE_FORMAT, PROFILE_FORMAT_VERSION, PROFILE_PARTS } from '../src/profile/profile.ts';
import type { Profile, ProfilePart } from '../src/profile/profile.ts';
import { BUILTIN_STYLES } from '../src/styles/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { templateDesign } from '../src/thumbnail/templates.ts';
import type { ImageElement } from '../src/thumbnail/design.ts';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_E = 'e'.repeat(64);

/** The Stats panel thumbnail with its avatar replaced by a picture of the asset folder. */
function sampleThumb() {
  const design = templateDesign('stats-panel');
  const avatar = design.elements.find((element) => element.id === 'avatar') as ImageElement;
  avatar.source = { sha256: HASH_E, type: 'webp', name: 'face.webp' };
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

/** A complete profile of every part, made up (no real player, file or path). */
function sampleProfile(): Profile {
  const applied = applyPreset(BUILTIN_PRESETS[1]!, BUILTIN_STYLES);
  const { segments: _segments, ...program } = structuredClone(DEFAULT_PROGRAM_SETTINGS);
  const layout = applied.layout;
  layout.elements.push({
    ...layout.elements[0]!,
    id: 'custom-1',
    type: 'image',
    styleId: 'builtin:image.plain',
    options: { asset: HASH_A },
    rect: { x: 40, y: 40, width: 200, height: 200 },
    scenes: ['gameplay', 'playerCard'],
  });
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_FORMAT_VERSION,
    manifest: {
      name: 'Sample look',
      author: 'Someone',
      createdAt: '2026-10-29T12:00:00.000Z',
      appVersion: '0.1.0',
      description: null,
      basePreset: 'builtin:showcase',
    },
    parts: {
      layout,
      theme: applied.theme,
      scenes: applied.scenes,
      timeline: { ...program, transition: { ...DEFAULT_TRANSITION } },
      skin: {
        name: 'Some Skin',
        gameplay: {
          backgroundDim: 0.8,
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
        audio: { music: 70, effects: 60, ...DEFAULT_AUDIO_MIX },
        fileNameTemplate: '{player} - {title}',
      },
      thumb: sampleThumb(),
      youtube: { title: '{player} | {title} {acc}%', description: 'Rendered locally.' },
    },
    assets: [
      { sha256: HASH_A, type: 'png', name: 'logo.png', bytes: 1234 },
      { sha256: HASH_E, type: 'webp', name: 'face.webp', bytes: 99 },
    ],
  };
}

function edited(edit: (profile: Profile & Record<string, unknown>) => void): unknown {
  const profile = sampleProfile() as Profile & Record<string, unknown>;
  edit(profile);
  return profile;
}

const check = (value: unknown) => checkProfile(value, REGISTRY);

describe('checkProfile', () => {
  it('accepts complete profiles, and profiles of only some parts', () => {
    expect(check(sampleProfile())).toBeNull();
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
    const json = JSON.stringify(sampleProfile());
    const read = readProfileJson(json, REGISTRY);
    expect(read).toEqual({ profile: sampleProfile() });
    expect(JSON.stringify((read as { profile: Profile }).profile)).toBe(json);
  });

  it('has every part on its own: each alone is a profile', () => {
    const full = sampleProfile();
    const parts: ProfilePart[] = [...PROFILE_PARTS];
    expect(Object.keys(full.parts).sort()).toEqual([...parts].sort());
    for (const part of parts) {
      const only = {
        ...full,
        parts: { [part]: full.parts[part] },
        assets:
          part === 'layout'
            ? full.assets.slice(0, 1)
            : part === 'thumb'
              ? full.assets.slice(1)
              : [],
      };
      expect(check(only), part).toBeNull();
    }
  });

  it('accepts styles and options this version does not have, as stored data', () => {
    expect(
      check(
        edited((p) => {
          p.parts.layout!.elements[1]!.styleId = 'pack:skip.neon';
          p.parts.layout!.elements[1]!.options = { glow: 3, colour: '#ffffff' };
          // An option a newer version added to a style this one has.
          p.parts.layout!.elements[0]!.options = { warp: true };
        }),
      ),
    ).toBeNull();
  });

  it('refuses hostile and broken data at the first wrong field', () => {
    const cases: [string, unknown][] = [
      ['profile must be an object', null],
      ['profile must be an object', [sampleProfile()]],
      ['profile must be an object with the fields', edited((p) => (p.extra = 1))],
      ['profile.format must be', edited((p) => Object.assign(p, { format: 'zip' }))],
      ['profile.version must be 3', edited((p) => Object.assign(p, { version: 4 }))],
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
        edited((p) => Object.assign(p.parts.skin!, { path: '/home/someone/skins' })),
      ],
      [
        'parts.layout.elements[1].styleId must be a style of skip',
        edited((p) => (p.parts.layout!.elements[1]!.styleId = 'builtin:pp.classic')),
      ],
      [
        'parts.layout.elements[1].options must be keyed by option keys',
        edited((p) => (p.parts.layout!.elements[1]!.options = JSON.parse('{"__proto__": 1}'))),
      ],
      [
        'parts.layout.elements[1].options.x must be a number, true, false or a text',
        edited((p) => (p.parts.layout!.elements[1]!.options = { x: [1] } as never)),
      ],
      [
        'parts.layout.elements[3].options.fc must be a valid boolean option',
        edited((p) => {
          const pp = p.parts.layout!.elements.find((e) => e.id === 'pp')!;
          pp.options = { fc: 'yes' };
          p.parts.layout!.elements.splice(p.parts.layout!.elements.indexOf(pp), 1);
          p.parts.layout!.elements.splice(3, 0, pp);
        }),
      ],
      [
        'parts.layout.elements[0].rotation must be a number',
        edited((p) => (p.parts.layout!.elements[0]!.rotation = Number.POSITIVE_INFINITY)),
      ],
      [
        'parts.theme.fonts.body must be one of',
        edited((p) => (p.parts.theme!.fonts.body = 'Comic Sans' as never)),
      ],
      [
        'parts.scenes.results.styleId must be a style of the results scene',
        edited((p) => (p.parts.scenes!.results.styleId = 'builtin:playerCard.left')),
      ],
      [
        'parts.scenes.results.template.elements must be a list of at most 200',
        edited((p) => {
          const template = p.parts.scenes!.results.template;
          template.elements = Array.from({ length: 201 }, (_, i) => ({
            ...template.elements[0]!,
            id: `e${i}`,
          }));
        }),
      ],
      [
        'parts.timeline.transition.speed must be one of',
        edited((p) => (p.parts.timeline!.transition.speed = 64 as never)),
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
        'assets[2] must be a file the parts use',
        edited((p) => p.assets.push({ sha256: HASH_B, type: 'png', name: 'unused.png', bytes: 1 })),
      ],
      [
        `assets must be a list with every file the parts use (${HASH_A} is missing)`,
        edited((p) => (p.assets = [])),
      ],
      [
        `assets must be a list with every file the parts use (${HASH_E} is missing)`,
        edited((p) => p.assets.pop()),
      ],
      [
        'assets[1].type must be a kind of file its option takes',
        edited((p) => (p.assets[1]!.type = 'png')),
      ],
      [
        'parts.thumb.elements[3].source.type must be one of png, jpeg, webp',
        edited((p) => {
          (p.parts.thumb!.elements[3] as ImageElement).source = {
            sha256: HASH_E,
            type: 'mp4',
            name: 'face.mp4',
          };
          p.assets[1]!.type = 'mp4';
        }),
      ],
      [
        'parts.thumb.elements[1].alpha must be a number from 0 to 1',
        edited((p) => Object.assign(p.parts.thumb!.elements[1]!, { alpha: 2 })),
      ],
      [
        'assets[2].sha256 must be a file not listed before',
        edited((p) => p.assets.push({ ...p.assets[0]! })),
      ],
      [
        'assets must be files of at most',
        edited((p) => {
          // Four files of 300 MB each, all used.
          delete p.parts.thumb;
          p.assets = [HASH_A, HASH_B, 'c'.repeat(64), 'd'.repeat(64)].map((sha256, i) => ({
            sha256,
            type: 'png' as const,
            name: `f${i}.png`,
            bytes: 300 * 1024 * 1024,
          }));
          const image = p.parts.layout!.elements.at(-1)!;
          p.parts.layout!.elements.push(
            ...[HASH_B, 'c'.repeat(64), 'd'.repeat(64)].map((hash, i) => ({
              ...image,
              id: `custom-${i + 2}`,
              options: { asset: hash },
            })),
          );
        }),
      ],
    ];
    for (const [message, value] of cases) expect(check(value), message).toContain(message);
  });

  it('counts a hash under an option a known style does not have as a file it may use', () => {
    // A newer version added a file option to a style this one has.
    const profile = edited((p) => {
      const pp = p.parts.layout!.elements.find((element) => element.id === 'pp')!;
      pp.options = { ...pp.options, badge: HASH_B };
      p.assets.push({ sha256: HASH_B, type: 'png', name: 'badge.png', bytes: 10 });
    });
    expect(check(profile)).toBeNull();
  });

  it('requires a file named by several options to suit all of them, in any order', () => {
    const narrow = createStyleRegistry([
      ...REGISTRY.styles.filter((style) => style.id !== 'builtin:logo.picture'),
      {
        id: 'builtin:logo.picture',
        type: 'logo',
        name: 'Picture logo',
        needs: [],
        options: [{ key: 'asset', kind: 'asset', label: 'File', default: '', types: ['webp'] }],
      },
    ]);
    for (const order of ['logo first', 'image first']) {
      const profile = edited((p) => {
        const image = p.parts.layout!.elements.at(-1)!;
        const logo = {
          ...image,
          id: 'custom-2',
          type: 'logo' as const,
          styleId: 'builtin:logo.picture',
        };
        if (order === 'logo first') p.parts.layout!.elements.splice(1, 0, logo);
        else p.parts.layout!.elements.push(logo);
      });
      // The image takes png and webp, the logo webp only: png suits one, webp both.
      expect(checkProfile(profile, narrow), order).toBe(
        'assets[0].type must be a kind of file its option takes',
      );
      (profile as Profile).assets[0]!.type = 'webp';
      expect(checkProfile(profile, narrow), order).toBeNull();
    }
  });

  it('counts a hash among the options of an unknown style as a file it may use', () => {
    const profile = edited((p) => {
      p.parts.layout!.elements.at(-1)!.styleId = 'pack:image.framed';
    });
    expect(check(profile)).toBeNull();
  });
});

describe('reading profile JSON', () => {
  it('refuses newer versions, other files and oversized JSON before checking them', () => {
    expect(migrateProfile({ ...sampleProfile(), version: 4 })).toEqual({
      error: 'This profile was made by a newer version of osu-replay-director.',
    });
    expect(migrateProfile({ ...sampleProfile(), version: 0 })).toEqual({
      error: 'This profile has no format version this version can read.',
    });
    expect(migrateProfile({ format: 'something else' })).toEqual({
      error: 'This is not an osu-replay-director profile.',
    });
    expect(readProfileJson('{', REGISTRY)).toEqual({ error: 'profile.json is not valid JSON' });
    // Longer than the limit in UTF-16 code units: refused without counting its bytes.
    expect(readProfileJson(' '.repeat(4 * 1024 * 1024 + 1), REGISTRY)).toEqual({
      error: 'profile.json must be at most 4194304 bytes',
    });
    // 4 MB counted in UTF-8: two million two-byte characters plus a little more.
    const big = JSON.stringify({ ...sampleProfile(), padding: 'é'.repeat(2_100_000) });
    expect(readProfileJson(big, REGISTRY)).toEqual({
      error: 'profile.json must be at most 4194304 bytes',
    });
    expect(
      readProfileJson(JSON.stringify({ ...sampleProfile(), padding: 1 }), REGISTRY),
    ).toMatchObject({
      error: expect.stringMatching(/^profile must be an object with the fields/),
    });
  });

  it('reads a version 1 profile kept as a sample of the format', () => {
    // A synthetic profile of format version 1 (see the format's notes); it must stay readable.
    const sample = {
      format: 'osu-replay-director/profile',
      version: 1,
      manifest: {
        name: 'Version 1 sample',
        author: '',
        createdAt: '2026-10-29T00:00:00Z',
        appVersion: '0.1.0',
        description: 'Only a theme and YouTube text.',
        basePreset: null,
      },
      parts: {
        theme: BUILTIN_PRESETS[0]!.theme,
        youtube: { title: '{player} | {artist} - {title}', description: '' },
      },
      assets: [],
    };
    expect(readProfileJson(JSON.stringify(sample))).toEqual({
      profile: { ...sample, version: PROFILE_FORMAT_VERSION },
    });
  });

  it('reads a version 2 profile, which has no thumbnail part', () => {
    const { thumb: _thumb, ...parts } = sampleProfile().parts;
    const v2 = {
      ...sampleProfile(),
      version: 2,
      parts,
      assets: sampleProfile().assets.slice(0, 1),
    };
    expect(readProfileJson(JSON.stringify(v2), REGISTRY)).toEqual({
      profile: { ...v2, version: 3 },
    });
    // A version 2 profile cannot have the version 3 part.
    expect(migrateProfile({ ...sampleProfile(), version: 2 })).toEqual({
      error: 'parts.thumb is not a part of a version 2 profile',
    });
  });

  it("migrates a version 1 skin part to the beatmap's skin elements used", () => {
    const current = sampleProfile();
    const { ignoreBeatmapSkin: _added, ...gameplay } = current.parts.skin!.gameplay;
    const v1 = {
      ...current,
      version: 1,
      parts: { skin: { name: 'Some Skin', gameplay } },
      assets: [],
    };
    const read = readProfileJson(JSON.stringify(v1), REGISTRY);
    expect(read).toEqual({
      profile: {
        ...v1,
        version: 3,
        parts: { skin: { name: 'Some Skin', gameplay: { ...gameplay, ignoreBeatmapSkin: false } } },
      },
    });
    // A version 1 profile cannot have the version 2 field.
    const named = structuredClone(v1);
    Object.assign(named.parts.skin.gameplay, { ignoreBeatmapSkin: true });
    expect(readProfileJson(JSON.stringify(named), REGISTRY)).toEqual({
      error: 'parts.skin.gameplay.ignoreBeatmapSkin is not a field of a version 1 profile',
    });
    // A version 1 profile without a skin part is only renumbered.
    const { skin: _skin, ...noSkin } = v1.parts;
    expect(migrateProfile({ ...v1, parts: noSkin })).toEqual({
      profile: { ...v1, parts: noSkin, version: 3 },
    });
    // The version 2 field is required from version 2 on.
    expect(readProfileJson(JSON.stringify({ ...v1, version: 2 }), REGISTRY)).toMatchObject({
      error: 'parts.skin.gameplay.ignoreBeatmapSkin must be present',
    });
  });
});

describe('the .ordprofile archive', () => {
  const json: ArchiveEntry = { name: 'profile.json', kind: 'file', size: 2000, packedSize: 800 };
  const logo: ArchiveEntry = {
    name: assetEntryName({ sha256: HASH_A, type: 'png' }),
    kind: 'file',
    size: 1234,
    packedSize: 1234,
  };

  it('is a file of its own extension', () => {
    expect(PROFILE_FILE_EXTENSION).toBe('.ordprofile');
  });

  it('names packed files by their hash and kind', () => {
    expect(logo.name).toBe(`assets/${HASH_A}.png`);
    expect(assetEntryName({ sha256: HASH_B, type: 'jpeg' })).toBe(`assets/${HASH_B}.jpg`);
    expect(assetEntryHash(logo.name)).toBe(HASH_A);
    expect(assetEntryHash('assets/../profile.json')).toBeNull();
  });

  it('accepts only profile.json and packed files, as plain files within the limits', () => {
    expect(archiveProblem([json, logo])).toBeNull();
    const cases: [string, ArchiveEntry[]][] = [
      ['the file has no profile.json', [logo]],
      ['profile.json is listed twice', [json, json]],
      ['../profile.json has no place in a profile', [json, { ...logo, name: '../profile.json' }]],
      ['/etc/passwd has no place in a profile', [json, { ...logo, name: '/etc/passwd' }]],
      ['assets\\aaaa.png has no place in a profile', [json, { ...logo, name: 'assets\\aaaa.png' }]],
      ['assets/ is not a plain file', [json, { ...logo, name: 'assets/', kind: 'directory' }]],
      [`${logo.name} is not a plain file`, [json, { ...logo, kind: 'symlink' }]],
      [
        `assets/${HASH_A}.svg has no place in a profile`,
        [json, { ...logo, name: `assets/${HASH_A}.svg` }],
      ],
      ['notes.txt has no place in a profile', [json, { ...logo, name: 'notes.txt' }]],
      [
        'profile.json is larger than 4194304 bytes',
        [{ ...json, size: 5 * 1024 * 1024, packedSize: 5 * 1024 * 1024 }],
      ],
      [
        `${logo.name} unpacks to more than 100 times its size`,
        [json, { ...logo, size: 10_000_000, packedSize: 1000 }],
      ],
      ['the file has more than 101 entries', Array.from({ length: 102 }, () => json)],
      [
        `${logo.name} has no packed size`,
        [json, { ...logo, size: 10_000_000, packedSize: Number.NaN }],
      ],
      [`${logo.name} has no packed size`, [json, { ...logo, packedSize: -1 }]],
    ];
    for (const [message, entries] of cases) expect(archiveProblem(entries)).toBe(message);
  });

  it('matches the packed files to the profile', () => {
    const { thumb: _thumb, ...parts } = sampleProfile().parts;
    const profile = { ...sampleProfile(), parts, assets: sampleProfile().assets.slice(0, 1) };
    expect(archiveAssetsProblem(profile, [json, logo])).toBeNull();
    expect(archiveAssetsProblem(profile, [json])).toBe('the file logo.png is missing');
    expect(archiveAssetsProblem(profile, [json, { ...logo, size: 1 }])).toBe(
      'the file logo.png is not the size listed',
    );
    const extra = { ...logo, name: `assets/${HASH_B}.png` };
    expect(archiveAssetsProblem(profile, [json, logo, extra])).toBe(
      `assets/${HASH_B}.png is not a file the profile lists`,
    );
  });
});
