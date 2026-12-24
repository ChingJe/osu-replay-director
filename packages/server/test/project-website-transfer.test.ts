/**
 * The website data a project keeps, in its `.ordproject` file: what an import takes of the
 * pictures, and what it refuses.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROJECT_ARCHIVE_LIMITS, websiteEntryName } from '@ord/core';
import type { ArchivedPicture, KeptWebsite } from '@ord/core';
import type { ZipEntry } from '../../../test-support/archives.ts';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { solidPng } from '../../../test-support/images.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { osrFile } from '../../../test-support/osr.ts';
import {
  projectArchiveBytes,
  sampleProjectArchive,
} from '../../../test-support/project-archives.ts';
import { createAppServices } from '../src/app-services.ts';
import type { AppServices } from '../src/app-services.ts';
import { dataPaths } from '../src/data-dir.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import { makeTempRoot, noKeychain, removeTempRoot } from './helpers.ts';

/** Every player, address and score here is made up. */
const FACE = solidPng(4, 4, [200, 40, 40, 255]);
const BADGE = solidPng(4, 4, [40, 40, 200, 255]);
const FACE_SHA = sha256Hex(FACE);
const BADGE_SHA = sha256Hex(BADGE);
const FACE_ADDRESS = 'https://a.ppy.sh/771001?1700000000.png';
const BADGE_ADDRESS = 'https://assets.ppy.sh/profile-badges/made-up-badge.png';

const KEPT: KeptWebsite = {
  boards: [
    {
      mods: [],
      scores: [
        {
          scoreId: 880001,
          legacyScoreId: null,
          user: {
            userId: 771001,
            username: 'Invented Rival',
            countryCode: 'FI',
            avatarUrl: FACE_ADDRESS,
          },
          beatmapId: 9001,
          mods: [],
          statistics: {
            great: 1,
            ok: 0,
            meh: 0,
            miss: 0,
            largeTickHit: 0,
            largeTickMiss: 0,
            sliderTailHit: 0,
            smallTickHit: 0,
            smallTickMiss: 0,
          },
          totalScore: 1000,
          legacyTotalScore: null,
          accuracy: 1,
          maxCombo: 1,
          rank: 'X',
          pp: 100,
          passed: true,
          endedAt: 1_700_000_000_000,
          hasReplay: false,
        },
      ],
      fetchedAt: 1_700_000_000_000,
    },
  ],
  avatars: [{ userId: 771001, sha256: FACE_SHA }],
  pictures: [{ url: BADGE_ADDRESS, sha256: BADGE_SHA }],
};

const listed = (bytes: Uint8Array, over: Partial<ArchivedPicture> = {}): ArchivedPicture => ({
  sha256: sha256Hex(bytes),
  type: 'png',
  bytes: bytes.length,
  ...over,
});

const entryOf = (picture: ArchivedPicture, data: Uint8Array): ZipEntry => ({
  name: websiteEntryName(picture),
  data,
});

const AUTO = `auto:${'a'.repeat(32)}`;

/** A file of a project that keeps `website`, listing `pictures` and holding `entries`. */
function fileWith(
  pictures: ArchivedPicture[] | undefined,
  entries: ZipEntry[],
  website: unknown = KEPT,
): Buffer {
  const archive = sampleProjectArchive(AUTO, {
    project: { layout: { note: 'a project' }, website },
    ...(pictures === undefined ? {} : { website: pictures }),
  });
  return projectArchiveBytes(archive, {}, entries);
}

const WHOLE = () =>
  fileWith(
    [listed(FACE), listed(BADGE)],
    [entryOf(listed(FACE), FACE), entryOf(listed(BADGE), BADGE)],
  );

let root: string;
const services: AppServices[] = [];

async function start(name: string): Promise<AppServices> {
  const base = path.join(root, name);
  await mkdir(path.join(base, 'builtin'), { recursive: true });
  const started = await createAppServices({
    dataDir: path.join(base, 'library'),
    cacheDir: path.join(base, 'cache'),
    settingsDir: path.join(base, 'settings'),
    helperExecutable: null,
    builtinSkins: path.join(base, 'builtin'),
    pathOverrides: false,
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: noKeychain,
    defaultVideoFolder: path.join(base, 'Videos'),
    fetch: async () => {
      throw new Error('No network in tests.');
    },
    emit: () => {},
    log: { info: () => {}, note: () => {}, warn: () => {}, error: () => {} },
  });
  services.push(started);
  return started;
}

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  for (const started of services.splice(0)) await started.close();
  await removeTempRoot(root);
});

const picturesOf = (computer: string) =>
  dataPaths(path.join(root, computer, 'library')).websitePictures;

const namesIn = async (folder: string): Promise<string[]> =>
  existsSync(folder) ? (await readdir(folder)).sort() : [];

async function fileOn(bytes: Uint8Array): Promise<string> {
  const file = path.join(root, 'in.ordproject');
  await writeFile(file, bytes);
  return file;
}

async function imported(computer: AppServices, file: string) {
  const preview = await computer.projects.previewImport(file);
  const result = await computer.projects.import(file, preview.sha256);
  const stored = await computer.projects.get(result.id);
  if (stored.status !== 'ok') throw new Error('the project cannot be read');
  return { result, project: stored.project as { website?: unknown } };
}

describe('the pictures of the website data a project file brings', () => {
  it('go to the library’s website pictures, not to the user’s files', async () => {
    const b = await start('b');
    const file = await fileOn(WHOLE());
    await b.projects.previewImport(file);
    expect(await namesIn(picturesOf('b'))).toEqual([]);
    const { result, project } = await imported(b, file);
    expect(result).toMatchObject({ assets: { added: 0, missing: 0 }, notices: [] });
    expect(project.website).toEqual(KEPT);
    expect(await namesIn(picturesOf('b'))).toEqual([`${FACE_SHA}.png`, `${BADGE_SHA}.png`].sort());
    expect(await b.assets.list()).toEqual([]);
    expect(await resolveOrdUrl(`ord://picture/${FACE_SHA}`, b.roots)).toMatchObject({ ok: true });
  });

  it('are left out when missing or other bytes than their hash, and the project imported', async () => {
    const b = await start('b');
    const missing = fileWith([listed(FACE), listed(BADGE)], [entryOf(listed(BADGE), BADGE)]);
    await imported(b, await fileOn(missing));
    expect(await namesIn(picturesOf('b'))).toEqual([`${BADGE_SHA}.png`]);

    const c = await start('c');
    const other = fileWith(
      [listed(FACE), listed(BADGE)],
      [entryOf(listed(FACE), Buffer.from('changed on the way')), entryOf(listed(BADGE), BADGE)],
    );
    const { project } = await imported(c, await fileOn(other));
    expect(project.website).toEqual(KEPT);
    expect(await namesIn(picturesOf('c'))).toEqual([`${BADGE_SHA}.png`]);
  });

  it('are only those the data names', async () => {
    const b = await start('b');
    const extra = solidPng(4, 4, [1, 2, 3, 255]);
    const file = fileWith(
      [listed(FACE), listed(extra)],
      [entryOf(listed(FACE), FACE), entryOf(listed(extra), extra)],
    );
    await imported(b, await fileOn(file));
    expect(await namesIn(picturesOf('b'))).toEqual([`${FACE_SHA}.png`]);
  });

  it('are none of a damaged data, which stays as it came for the page to drop', async () => {
    const b = await start('b');
    const damaged = { ...KEPT, boards: 'gone' };
    const file = fileWith([listed(FACE)], [entryOf(listed(FACE), FACE)], damaged);
    const { project } = await imported(b, await fileOn(file));
    expect(project).toEqual({ layout: { note: 'a project' }, website: damaged });
    expect(await namesIn(picturesOf('b'))).toEqual([]);
  });

  it.each([
    [
      'a size the list lies about',
      () => fileWith([listed(FACE, { bytes: FACE.length + 1 })], [entryOf(listed(FACE), FACE)]),
      /size/,
    ],
    [
      'no picture at all',
      () => {
        const text = Buffer.from('this is not a picture at all');
        return fileWith([listed(text)], [entryOf(listed(text), text)]);
      },
      /cannot be used/,
    ],
    [
      'another kind than listed',
      () => {
        const picture = listed(FACE, { type: 'jpeg' });
        return fileWith([picture], [entryOf(picture, FACE)]);
      },
      /not a jpeg/,
    ],
    [
      'larger than a picture may be',
      () => {
        const large = Buffer.alloc(PROJECT_ARCHIVE_LIMITS.websitePictureBytes + 1);
        const picture = listed(large, { bytes: 10 });
        return fileWith([picture], [entryOf(picture, large)]);
      },
      /larger/,
    ],
    [
      'a bomb',
      () => {
        const zeros = Buffer.alloc(3 * 1024 * 1024);
        return fileWith([listed(zeros)], [{ ...entryOf(listed(zeros), zeros), deflate: true }]);
      },
      /unpacks to more than/,
    ],
    [
      'an entry that lies about its size',
      () => fileWith([listed(FACE)], [{ ...entryOf(listed(FACE), FACE), declaredSize: 4 }]),
      /usable project file/,
    ],
    [
      'a symbolic link',
      () =>
        fileWith(
          [listed(FACE)],
          [{ ...entryOf(listed(FACE), FACE), externalAttributes: (0o120777 << 16) >>> 0 }],
        ),
      /not a plain file/,
    ],
    [
      'a path out of the archive',
      () => fileWith([listed(FACE)], [{ name: `website/../${FACE_SHA}.png`, data: FACE }]),
      /no place/,
    ],
    [
      'a picture the list does not name',
      () => fileWith(undefined, [entryOf(listed(FACE), FACE)]),
      /not a file the project lists/,
    ],
  ])('refuse the whole file when one is %s', async (_, bytes, why) => {
    const b = await start('b');
    const file = await fileOn(bytes());
    const refusal = { code: 'INVALID_ARCHIVE', message: expect.stringMatching(why) };
    await expect(b.projects.previewImport(file)).rejects.toMatchObject(refusal);
    await expect(b.projects.import(file, sha256Hex(bytes()))).rejects.toMatchObject(refusal);
    expect(await b.projects.list()).toEqual([]);
    expect(await namesIn(picturesOf('b'))).toEqual([]);
  });

  it('that cannot be written leave nothing of the import behind', async () => {
    const b = await start('b');
    const library = path.join(root, 'b', 'library');
    await mkdir(library, { recursive: true });
    await writeFile(picturesOf('b'), 'a file where the folder would be');
    const replay = osrFile({
      beatmapMd5: 'c'.repeat(32),
      playerName: 'somebody',
      counts: { n300: 1, n100: 0, n50: 0, miss: 0 },
    });
    const logo = solidPng(4, 4, [9, 9, 9, 255]);
    const archive = sampleProjectArchive(`replay:${sha256Hex(replay).slice(0, 32)}`, {
      project: { website: KEPT },
      website: [listed(FACE)],
      assets: [{ ...listed(logo), name: 'logo.png', packed: true }],
      replay: { bytes: replay.length, sha256: sha256Hex(replay) },
    });
    const file = await fileOn(
      projectArchiveBytes(archive, { assets: new Map([[sha256Hex(logo), logo]]), replay }, [
        entryOf(listed(FACE), FACE),
      ]),
    );
    const preview = await b.projects.previewImport(file);
    await expect(b.projects.import(file, preview.sha256)).rejects.toThrow();
    expect(await b.projects.list()).toEqual([]);
    expect(await b.library.listReplays()).toEqual([]);
    expect(await b.assets.list()).toEqual([]);
    expect(await namesIn(dataPaths(library).assets)).toEqual([]);
  });
});
