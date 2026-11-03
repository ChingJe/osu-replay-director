import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_ASSETS, PROFILE_PARTS, checkProfile, profileWithParts } from '@ord/core';
import type { Profile, ProfilePart, SkinInfo } from '@ord/core';
import { SVG_FILE, makePng } from '../../../test-support/images.ts';
import { makeMp4, mp4Head, mp4Sample } from '../../../test-support/videos.ts';
import { profileArchive, sha256Hex } from '../../../test-support/profile-archives.ts';
import { TINY_PNG, profileWithAsset, sampleProfile } from '../../../test-support/profiles.ts';
import { readProfileArchive, writeProfileArchive } from '../src/profiles/archive.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { ProfileService } from '../src/profiles/service.ts';
import { makeTempRoot, makeZip, removeTempRoot } from './helpers.ts';

let root: string;
let library: string;
let changes: number;
let warnings: string[];
let skins: SkinInfo[];
/** The current format version. */
const PROFILE_FORMAT_VERSION = sampleProfile().version;

function service(): ProfileService {
  return new ProfileService({
    libraryDir: () => library,
    skins: async () => skins,
    ffmpegReady: async () => false,
    onChange: () => changes++,
    warn: (message) => warnings.push(message),
  });
}

/** Every file below the library folder, relative to it. */
async function libraryFiles(): Promise<string[]> {
  return (await readdir(library, { recursive: true })).sort();
}

/** The SHA-256 of `file`, as a preview gives it. */
async function fileHash(file: string): Promise<string> {
  return sha256Hex(await readFile(file));
}

async function writeArchive(name: string, bytes: Uint8Array): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, bytes);
  return file;
}

beforeEach(async () => {
  root = await makeTempRoot();
  library = path.join(root, 'library');
  await mkdir(library);
  changes = 0;
  warnings = [];
  skins = [{ id: 'builtin:clean', name: 'Some Skin', author: '', builtin: true }];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('the profile store', () => {
  it('saves, lists by name, renames, duplicates and deletes profiles', async () => {
    const profiles = service();
    const b = await profiles.save(null, sampleProfile('beta'));
    const a = await profiles.save(null, sampleProfile('Alpha'));
    expect(b.id).toMatch(/^[a-f0-9]{12}$/);
    expect((await profiles.list()).map((entry) => entry.profile.manifest.name)).toEqual([
      'Alpha',
      'beta',
    ]);
    expect((await profiles.get(a.id)).profile).toEqual(sampleProfile('Alpha'));
    const renamed = await profiles.rename(a.id, '  Gamma ');
    expect(renamed.profile.manifest.name).toBe('Gamma');
    const copy = await profiles.duplicate(b.id);
    expect(copy.id).not.toBe(b.id);
    expect(copy.profile.manifest.name).toBe('beta copy');
    expect(copy.profile.parts).toEqual(sampleProfile().parts);
    const trashed: string[] = [];
    await profiles.delete(b.id, async (file) => {
      trashed.push(path.relative(library, file));
    });
    expect(trashed).toEqual([path.join('profiles', `${b.id}.json`)]);
    expect(changes).toBe(5);
    await expect(profiles.get('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('saves in place under the id given, and only valid profiles with their files here', async () => {
    const profiles = service();
    const first = await profiles.save(null, sampleProfile('One'));
    const again = await profiles.save(first.id, sampleProfile('One, again'));
    expect(again.id).toBe(first.id);
    expect(await profiles.list()).toHaveLength(1);
    const broken = { ...sampleProfile(), extra: 1 } as unknown as Profile;
    await expect(profiles.save(null, broken)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // A profile that packs a file the library does not have.
    await expect(profiles.save(null, profileWithAsset())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('leaves out files that are not readable profiles, and profiles of other versions', async () => {
    const profiles = service();
    const folder = path.join(library, 'profiles');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'broken.json'), '{');
    await writeFile(path.join(folder, 'notes.txt'), 'x');
    await writeFile(path.join(folder, 'current.json'), JSON.stringify(sampleProfile()));
    await writeFile(
      path.join(folder, 'old.json'),
      JSON.stringify({ ...sampleProfile(), version: PROFILE_FORMAT_VERSION + 1 }),
    );
    const listed = await profiles.list();
    expect(listed.map((entry) => entry.id)).toEqual(['current']);
    expect(warnings.some((message) => message.includes('broken'))).toBe(true);
    expect(
      warnings.some((message) => message.includes('old') && message.includes('another version')),
    ).toBe(true);
  });
});

describe('.ordprofile files', () => {
  it('give back every part as written, and only the parts chosen', async () => {
    const profiles = service();
    const profile = profileWithAsset();
    const logo = path.join(root, 'logo.png');
    await writeFile(logo, TINY_PNG);
    const file = path.join(root, 'out.ordprofile');
    await writeProfileArchive(file, profile, () => logo);
    expect(await readProfileArchive(file)).toEqual(profile);
    const unpacked = path.join(root, 'unpacked.png');
    await readProfileArchive(file, () => unpacked);
    expect(new Uint8Array(await readFile(unpacked))).toEqual(TINY_PNG);
    // The same profile gives the same bytes, and the temporary file is gone.
    const second = path.join(root, 'again.ordprofile');
    await writeProfileArchive(second, profile, () => logo);
    expect(await readFile(second)).toEqual(await readFile(file));
    expect((await readdir(root)).filter((name) => name.includes('.ord-tmp-'))).toEqual([]);
    // Each part on its own makes the trip unchanged.
    for (const part of PROFILE_PARTS) {
      const preview = await profiles.previewImport(file);
      expect(preview.profile.parts[part]).toEqual(profile.parts[part]);
      const result = await profiles.import(file, await fileHash(file), [part], `Only ${part}`);
      expect(result.stored!.profile.parts).toEqual({ [part]: profile.parts[part] });
      expect(checkProfile(result.stored!.profile)).toBeNull();
    }
  });

  it('leave out a file the profile only names, which is then missing where it is imported', async () => {
    const profiles = service();
    const profile = profileWithAsset();
    profile.assets[0]!.packed = false;
    const source = () => {
      throw new Error('a named file is not read');
    };
    const file = path.join(root, 'named.ordprofile');
    await writeProfileArchive(file, profile, source);
    const asset = profile.assets[0]!;
    expect(
      (await readdir(root, { recursive: true })).some((name) => name.includes(asset.sha256)),
    ).toBe(false);
    const written: string[] = [];
    const take = (named: { sha256: string }): null => {
      written.push(named.sha256);
      return null;
    };
    expect(await readProfileArchive(file, take)).toEqual(profile);
    expect(written).toEqual([]);
    // Imported, the profile is kept without the file; saving it again does not need it.
    const result = await profiles.import(file, await fileHash(file), ['layout'], 'Named');
    expect(result.stored!.profile.assets).toEqual([asset]);
    expect(await libraryFiles()).not.toContain(path.join('assets', `${asset.sha256}.png`));
    const again = await profiles.save(result.stored!.id, result.stored!.profile);
    expect(again.profile.assets).toEqual([asset]);
  });

  it('export only the chosen parts, by the author given, with the files they use', async () => {
    const profiles = service();
    const profile = profileWithAsset();
    const source = await writeArchive(
      'in.ordprofile',
      profileArchive(profile, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    const { stored } = await profiles.import(
      source,
      await fileHash(source),
      [...PROFILE_PARTS],
      'Mine',
    );
    const out = path.join(root, 'out.ordprofile');
    await profiles.exportFile(stored!.id, ['theme', 'skin'], ' Me ', out);
    const themeOnly = await readProfileArchive(out);
    expect(Object.keys(themeOnly.parts)).toEqual(['theme', 'skin']);
    expect(themeOnly.assets).toEqual([]);
    expect(themeOnly.manifest.author).toBe('Me');
    await profiles.exportFile(stored!.id, ['layout'], '', out);
    const withLayout = await readProfileArchive(out);
    expect(withLayout.assets).toEqual(profile.assets);
    const unpacked = path.join(root, 'unpacked.png');
    await readProfileArchive(out, () => unpacked);
    expect(new Uint8Array(await readFile(unpacked))).toEqual(TINY_PNG);
    // A file the profile packs that the library lost: refused, and the target left as it was.
    const before = await readFile(out);
    await rm(path.join(library, 'assets'), { recursive: true });
    await expect(profiles.exportFile(stored!.id, ['layout'], '', out)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await readFile(out)).toEqual(before);
    expect((await readdir(root)).filter((name) => name.includes('.ord-tmp-'))).toEqual([]);
    // An author the profile check refuses: no file is written that could not be imported.
    const refused = path.join(root, 'refused.ordprofile');
    await expect(profiles.exportFile(stored!.id, ['theme'], 'a\0b', refused)).rejects.toMatchObject(
      { code: 'BAD_REQUEST', message: expect.stringMatching(/cannot be exported/) },
    );
    expect((await readdir(root)).filter((name) => name.startsWith('refused'))).toEqual([]);
  });

  it('preview what a file holds without writing anything', async () => {
    const profiles = service();
    skins = [];
    const profile = profileWithAsset();
    const file = await writeArchive(
      'Look.ordprofile',
      profileArchive(profile, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    const preview = await profiles.previewImport(file);
    expect(preview).toMatchObject({
      fileName: 'Look.ordprofile',
      missingSkin: 'Some Skin',
      ffmpegReady: false,
      unknownStyles: ['future:image.logo'],
    });
    expect(preview.bytes).toBe((await readFile(file)).length);
    expect(preview.sha256).toBe(await fileHash(file));
    expect(preview.profile).toEqual(profile);
    expect(await libraryFiles()).toEqual([]);
    expect(changes).toBe(0);
  });

  it('import only the parts chosen, and leave the others out', async () => {
    const profiles = service();
    const profile = profileWithAsset();
    const file = await writeArchive(
      'in.ordprofile',
      profileArchive(profile, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    const parts: ProfilePart[] = ['theme', 'timeline', 'export'];
    const { stored } = await profiles.import(file, await fileHash(file), parts, 'Some parts');
    expect(stored!.profile).toEqual({
      ...profileWithParts(profile, parts),
      manifest: { ...profile.manifest, name: 'Some parts' },
    });
    // Without the layout, the file it packs is not copied.
    expect(await libraryFiles()).toEqual(['profiles', path.join('profiles', `${stored!.id}.json`)]);
    // Applied only: the files the parts use are kept, no profile is written.
    const applied = await profiles.import(file, await fileHash(file), ['layout'], null);
    expect(applied.stored).toBeNull();
    expect(applied.profile.parts).toEqual({ layout: profile.parts.layout });
    expect(await libraryFiles()).toContain(path.join('assets', `${profile.assets[0]!.sha256}.png`));
    expect(await profiles.list()).toHaveLength(1);
  });

  it('never lose a file to a removal of unused files that runs while it is imported', async () => {
    let later = 60 * 60 * 1000;
    const assets: AssetLibrary = new AssetLibrary({
      folder: () => path.join(library, 'assets'),
      inUse: () => profiles.assetHashes(),
      now: () => Date.now() + later,
    });
    const profiles = new ProfileService({
      assets,
      libraryDir: () => library,
      skins: async () => skins,
      ffmpegReady: async () => false,
      onChange: () => changes++,
      warn: (message) => warnings.push(message),
    });
    const profile = profileWithAsset();
    const entry = path.join('assets', `${profile.assets[0]!.sha256}.png`);
    const file = await writeArchive(
      'in.ordprofile',
      profileArchive(profile, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    const sha256 = await fileHash(file);
    // Removals asked for at every moment of an import that writes a profile.
    const importing = profiles.import(file, sha256, ['layout'], 'Kept');
    const removals = [assets.removeUnused([]), assets.removeUnused([])];
    const { stored } = await importing;
    expect(await Promise.all(removals)).toEqual([0, 0]);
    expect(await libraryFiles()).toContain(entry);
    // Applied only: the page refers to the file a moment later; it is kept meanwhile.
    await profiles.delete(stored!.id, async (trashed) => rm(trashed));
    later = 0;
    await profiles.import(file, sha256, ['layout'], null);
    expect(await assets.removeUnused([])).toBe(0);
    expect(await libraryFiles()).toContain(entry);
    later = 60 * 60 * 1000;
    expect(await assets.removeUnused([])).toBe(1);
  });

  it('refuse a file that changed after its preview, writing nothing', async () => {
    const profiles = service();
    const profile = profileWithAsset();
    const file = await writeArchive(
      'in.ordprofile',
      profileArchive(profile, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    const { sha256 } = await profiles.previewImport(file);
    // Another valid profile in its place (with the same packed file): not the file previewed.
    const swapped = { ...profile, manifest: { ...profile.manifest, name: 'Swapped' } };
    await writeFile(
      file,
      profileArchive(swapped, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    await expect(profiles.import(file, sha256, [...PROFILE_PARTS], 'Mine')).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringMatching(/changed after it was previewed/),
    });
    expect(await libraryFiles()).toEqual([]);
    expect(changes).toBe(0);
  });

  it('refuse a file of another format version, saying which', async () => {
    const profiles = service();
    for (const version of [PROFILE_FORMAT_VERSION + 1, PROFILE_FORMAT_VERSION + 2]) {
      const old = { ...sampleProfile(), version } as unknown as Profile;
      const file = await writeArchive(`v${version}.ordprofile`, profileArchive(old));
      await expect(profiles.previewImport(file)).rejects.toMatchObject({
        code: 'INVALID_ARCHIVE',
        message: `This is not a usable style profile: This profile was made by another version (format ${version}); this version reads format ${PROFILE_FORMAT_VERSION}.`,
      });
    }
    expect(await libraryFiles()).toEqual([]);
  });
});

/** A valid profile with a packed file, as entries to break one way or another. */
function validParts() {
  const profile = profileWithAsset();
  const hash = profile.assets[0]!.sha256;
  return { profile, hash, entry: `assets/${hash}.png` };
}

describe('a malicious or broken .ordprofile', () => {
  const cases: [string, () => Uint8Array, RegExp][] = [
    [
      'a path out of the archive',
      () => {
        const { profile, hash } = validParts();
        return profileArchive(profile, new Map([[hash, TINY_PNG]]), [
          { name: '../evil.json', data: '{}' },
        ]);
      },
      /has no place in a profile/,
    ],
    [
      'an absolute path',
      () => profileArchive(sampleProfile(), new Map(), [{ name: '/etc/passwd', data: 'x' }]),
      /has no place/,
    ],
    [
      'a backslash path',
      () =>
        profileArchive(sampleProfile(), new Map(), [{ name: 'assets\\..\\..\\x.png', data: 'x' }]),
      /has no place/,
    ],
    [
      'a symbolic link',
      () => {
        const { profile, entry } = validParts();
        return makeZip([
          { name: 'profile.json', data: JSON.stringify(profile) },
          { name: entry, data: '/etc/passwd', externalAttributes: (0o120777 << 16) >>> 0 },
        ]);
      },
      /is not a plain file/,
    ],
    [
      'a folder',
      () => profileArchive(sampleProfile(), new Map(), [{ name: 'assets/', data: '' }]),
      /is not a plain file/,
    ],
    [
      'an extra file',
      () => profileArchive(sampleProfile(), new Map(), [{ name: 'readme.txt', data: 'hi' }]),
      /has no place in a profile/,
    ],
    [
      'an extra packed file the profile does not list',
      () => {
        const other = new Uint8Array([...TINY_PNG, 1]);
        return profileArchive(sampleProfile(), new Map(), [
          { name: `assets/${sha256Hex(other)}.png`, data: other },
        ]);
      },
      /is not a file the profile lists/,
    ],
    [
      'a name listed twice',
      () =>
        makeZip([
          { name: 'profile.json', data: JSON.stringify(sampleProfile()) },
          { name: 'profile.json', data: JSON.stringify(sampleProfile()) },
        ]),
      /listed twice/,
    ],
    [
      'a file whose hash is not its name',
      () => {
        const { profile, entry } = validParts();
        const other = new Uint8Array([...TINY_PNG]);
        other[20] = 9;
        return makeZip([
          { name: 'profile.json', data: JSON.stringify(profile) },
          { name: entry, data: other },
        ]);
      },
      /is not the file its name says/,
    ],
    [
      'a file that is not of its kind',
      () => {
        const fake = new TextEncoder().encode('GIF89a not a png at all.....');
        const profile = profileWithAsset(fake, sha256Hex(fake));
        return profileArchive(profile, new Map([[profile.assets[0]!.sha256, fake]]));
      },
      /is not a png file/,
    ],
    [
      'a picture whose pixels are damaged',
      () => {
        // A PNG of the right kind and hash whose pixels inflate to fewer rows than it has.
        const broken = makePng(4, 4, () => [0, 0, 0, 255], { raw: new Uint8Array(17) });
        const profile = profileWithAsset(broken, sha256Hex(broken));
        return profileArchive(profile, new Map([[profile.assets[0]!.sha256, broken]]));
      },
      /logo\.png cannot be used \(The picture file is damaged \(pixels are missing\)\)/,
    ],
    [
      'a video whose container is damaged',
      () => {
        // An MP4 of the right kind and hash whose frames are not where its table says.
        const video = makeMp4({ samples: [{ size: 30, duration: 40, key: true }] });
        const broken = video.subarray(0, video.length - 10);
        const profile = profileWithAsset(broken, sha256Hex(broken));
        profile.assets[0]!.type = 'mp4';
        profile.assets[0]!.name = 'clip.mp4';
        return profileArchive(profile, new Map([[profile.assets[0]!.sha256, broken]]));
      },
      /clip\.mp4 cannot be used \(The video file is damaged \(the box "mdat" does not fit\)\)/,
    ],
    [
      'a video of a codec not taken',
      () => {
        const video = makeMp4({ codec: 'hvc1', samples: [{ size: 30, duration: 40, key: true }] });
        const profile = profileWithAsset(video, sha256Hex(video));
        profile.assets[0]!.type = 'mp4';
        return profileArchive(profile, new Map([[profile.assets[0]!.sha256, video]]));
      },
      /codec \(hvc1\) is not supported/,
    ],
    [
      'an SVG named as a PNG',
      () => {
        const profile = profileWithAsset(SVG_FILE, sha256Hex(SVG_FILE));
        return profileArchive(profile, new Map([[profile.assets[0]!.sha256, SVG_FILE]]));
      },
      /is not a png file/,
    ],
    [
      'a file larger than its header claims',
      () => {
        const { profile, entry } = validParts();
        return makeZip([
          { name: 'profile.json', data: JSON.stringify(profile) },
          {
            name: entry,
            data: new Uint8Array([...TINY_PNG, ...TINY_PNG]),
            declaredSize: TINY_PNG.length,
            deflate: true,
          },
        ]);
      },
      // The zip reader's own size check finds it, before any byte is counted.
      /damaged/,
    ],
    [
      'a file smaller than its header claims',
      () => {
        // The profile and the header both say twice the data's size: the zip reader's size check
        // alone finds it.
        const file = new Uint8Array(TINY_PNG.length * 2);
        file.set(TINY_PNG);
        const profile = profileWithAsset(file, sha256Hex(file));
        return makeZip([
          { name: 'profile.json', data: JSON.stringify(profile) },
          {
            name: `assets/${sha256Hex(file)}.png`,
            data: TINY_PNG,
            declaredSize: TINY_PNG.length * 2,
            deflate: true,
          },
        ]);
      },
      /damaged/,
    ],
    [
      'an encrypted entry',
      () =>
        makeZip([
          { name: 'profile.json', data: JSON.stringify(sampleProfile()), deflate: true, flags: 1 },
        ]),
      /is encrypted/,
    ],
    [
      'a name that is not UTF-8',
      () =>
        profileArchive(sampleProfile(), new Map(), [
          { name: '', nameBytes: new Uint8Array([0x61, 0xff, 0xfe, 0x2e, 0x70]), data: 'x' },
        ]),
      /not UTF-8/,
    ],
    [
      'an unsupported compression method',
      () => makeZip([{ name: 'profile.json', data: JSON.stringify(sampleProfile()), method: 12 }]),
      /damaged/,
    ],
    [
      'profile.json in another case',
      () => makeZip([{ name: 'PROFILE.JSON', data: JSON.stringify(sampleProfile()) }]),
      /PROFILE\.JSON has no place in a profile/,
    ],
    [
      'a name with control and direction characters',
      () =>
        profileArchive(sampleProfile(), new Map(), [
          { name: `evil\u202egnp.exe\u0007${'x'.repeat(200)}`, data: 'x' },
        ]),
      /^This is not a usable style profile: evilgnp\.exex+… has no place in a profile\.$/,
    ],
    [
      'a profile.json larger than its header claims (unpacked bytes are counted)',
      () =>
        makeZip([
          {
            name: 'profile.json',
            data: JSON.stringify(sampleProfile()),
            deflate: true,
            declaredSize: 100,
          },
        ]),
      /damaged|larger/,
    ],
    [
      'a zip bomb',
      () =>
        makeZip([
          { name: 'profile.json', data: JSON.stringify(sampleProfile()) },
          {
            name: `assets/${'c'.repeat(64)}.png`,
            data: new Uint8Array(5 * 1024 * 1024),
            deflate: true,
          },
        ]),
      /unpacks to more than/,
    ],
    [
      'more entries than a profile can have',
      () =>
        makeZip([
          { name: 'profile.json', data: JSON.stringify(sampleProfile()) },
          ...Array.from({ length: MAX_ASSETS + 1 }, (_, index) => ({
            name: `assets/${index.toString(16).padStart(64, '0')}.png`,
            data: TINY_PNG,
          })),
        ]),
      /more than \d+ entries/,
    ],
    [
      'no profile.json',
      () => makeZip([{ name: `assets/${'d'.repeat(64)}.png`, data: TINY_PNG }]),
      /has no place|no profile\.json|is not a file the profile lists/,
    ],
    ['an extra JSON key', () => profileArchive({ ...sampleProfile(), extra: true }), /profile/],
    [
      'a number out of range',
      () => {
        const profile = sampleProfile();
        profile.parts.skin!.gameplay.backgroundDim = 7;
        return profileArchive(profile);
      },
      /parts\.skin\.gameplay\.backgroundDim/,
    ],
    [
      'a packed file no part uses',
      () => {
        const profile = sampleProfile();
        const hash = sha256Hex(TINY_PNG);
        profile.assets = [
          { sha256: hash, type: 'png', name: 'x.png', bytes: TINY_PNG.length, packed: true },
        ];
        return profileArchive(profile, new Map([[hash, TINY_PNG]]));
      },
      /assets\[0\]/,
    ],
    [
      'a newer format version',
      () => profileArchive({ ...sampleProfile(), version: PROFILE_FORMAT_VERSION + 1 }),
      /another version \(format \d+\); this version reads format \d+/,
    ],
    ['not JSON', () => makeZip([{ name: 'profile.json', data: '{"format":' }]), /not valid JSON/],
    ['not a zip', () => new TextEncoder().encode('just text'), /not a zip archive/],
  ];

  for (const [what, make, message] of cases) {
    it(`is refused, and nothing is written: ${what}`, async () => {
      const profiles = service();
      const file = await writeArchive('bad.ordprofile', make());
      await expect(profiles.previewImport(file)).rejects.toMatchObject({
        code: 'INVALID_ARCHIVE',
        message: expect.stringMatching(message),
      });
      await expect(
        profiles.import(file, await fileHash(file), [...PROFILE_PARTS], 'Bad'),
      ).rejects.toMatchObject({
        code: 'INVALID_ARCHIVE',
      });
      expect(await libraryFiles()).toEqual([]);
      expect(changes).toBe(0);
    });
  }

  it('never names a path in its messages', async () => {
    const profiles = service();
    const file = await writeArchive('bad.ordprofile', new TextEncoder().encode('x'));
    const error = await profiles.previewImport(file).catch((caught: unknown) => caught);
    expect((error as Error).message).not.toContain(root);
  });
});

describe('a large .ordprofile', () => {
  it('is read, imported and written a part at a time', { timeout: 120_000 }, async () => {
    // A video's size (pictures are much smaller): an MP4 file of 128 frames of 1 MB.
    const FRAME = 1024 * 1024;
    const head = mp4Head({
      samples: Array.from({ length: 128 }, (_, index) => ({
        size: FRAME,
        duration: 40,
        key: index % 25 === 0,
      })),
    });
    const SIZE = head.length + 128 * FRAME;
    const big = path.join(root, 'big.mp4');
    const hash = createHash('sha256');
    const handle = await open(big, 'w');
    try {
      hash.update(head);
      await handle.write(head);
      for (let frame = 0; frame < 128; frame++) {
        const chunk = mp4Sample('avc1', { size: FRAME, duration: 40, key: frame % 25 === 0 }, 0x2a);
        hash.update(chunk);
        await handle.write(chunk);
      }
    } finally {
      await handle.close();
    }
    const sha256 = hash.digest('hex');
    const profile = profileWithAsset(TINY_PNG, sha256);
    profile.assets[0]!.bytes = SIZE;
    profile.assets[0]!.type = 'mp4';
    const file = path.join(root, 'big.ordprofile');

    // The memory outside the JavaScript heap (where file data is held), at its highest.
    let peak = 0;
    const sample = (): void => {
      peak = Math.max(peak, process.memoryUsage().arrayBuffers);
    };
    const measured = async (run: () => Promise<unknown>): Promise<number> => {
      const before = process.memoryUsage().arrayBuffers;
      peak = before;
      const timer = setInterval(sample, 5);
      try {
        await run();
      } finally {
        clearInterval(timer);
        sample();
      }
      return peak - before;
    };
    // Holding the file needs all of its size; chunks waiting for the collector stay well below.
    const bounded = SIZE / 2;

    expect(await measured(() => writeProfileArchive(file, profile, () => big))).toBeLessThan(
      bounded,
    );
    const profiles = service();
    let previewed = '';
    expect(
      await measured(async () => {
        previewed = (await profiles.previewImport(file)).sha256;
      }),
    ).toBeLessThan(bounded);
    expect(
      await measured(() => profiles.import(file, previewed, [...PROFILE_PARTS], 'Big')),
    ).toBeLessThan(bounded);
    expect((await libraryFiles()).filter((name) => name.startsWith('assets'))).toEqual([
      'assets',
      path.join('assets', `${sha256}.mp4`),
      path.join('assets', 'names.json'),
    ]);
  });
});

describe('the command line', () => {
  it('finds a profile by name or by file, and adds the files a file packs', async () => {
    const profiles = service();
    await profiles.save(null, sampleProfile('Channel Look'));
    expect((await profiles.forCommandLine('channel look')).manifest.name).toBe('Channel Look');
    await expect(profiles.forCommandLine('Nothing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await profiles.save(null, sampleProfile('channel look'));
    expect((await profiles.forCommandLine('channel look')).manifest.name).toBe('channel look');
    await profiles.save(null, sampleProfile('Twice'));
    await profiles.save(null, sampleProfile('Twice'));
    await expect(profiles.forCommandLine('Twice')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    const profile = profileWithAsset();
    const file = await writeArchive(
      'logo.ordprofile',
      profileArchive(profile, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    expect(await profiles.forCommandLine(file)).toEqual(profile);
    expect(await libraryFiles()).toContain(path.join('assets', `${profile.assets[0]!.sha256}.png`));
  });

  it('let the caller refuse a profile before any of its files is added', async () => {
    const profiles = service();
    const profile = profileWithAsset();
    const file = await writeArchive(
      'logo.ordprofile',
      profileArchive(profile, new Map([[profile.assets[0]!.sha256, TINY_PNG]])),
    );
    const seen: Profile[] = [];
    await expect(
      profiles.forCommandLine(file, (read) => {
        seen.push(read);
        throw new Error('no such skin');
      }),
    ).rejects.toThrow('no such skin');
    expect(seen).toEqual([profile]);
    expect(await libraryFiles()).toEqual([]);
    await expect(
      profiles.forCommandLine(path.join(root, 'missing.ordprofile')),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringMatching(/not found/) });
  });
});
