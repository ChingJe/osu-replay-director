/**
 * The website data a project keeps, in its `.ordproject` file: what an export packs or leaves
 * out, what an import takes of the pictures, and what it refuses.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_ARCHIVE_LIMITS, newProjectId, websiteEntryName } from '@ord/core';
import type { ArchivedPicture, KeptWebsite, ProjectMeta, ProjectPack } from '@ord/core';
import type { ZipEntry } from '../../../test-support/archives.ts';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { pngChunk, solidPng } from '../../../test-support/images.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { osrFile } from '../../../test-support/osr.ts';
import {
  projectArchiveBytes,
  sampleProjectArchive,
} from '../../../test-support/project-archives.ts';
import { createAppServices } from '../src/app-services.ts';
import type { AppServices } from '../src/app-services.ts';
import { dataPaths } from '../src/data-dir.ts';
import { openZip, readDirectory, readEntryBytes } from '../src/fs/zip.ts';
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

/** A one-bit PNG of the size given, told from others by `mark`. */
function flatPng(width: number, height: number, mark: number, pixels?: Uint8Array): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 1;
  const rows = Buffer.alloc((1 + Math.ceil(width / 8)) * height);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('tEXt', Buffer.from(`mark\0${mark}`)),
    pngChunk('IDAT', pixels ?? deflateSync(rows)),
    pngChunk('IEND', new Uint8Array()),
  ]);
}

/** `count` pictures of 40 million pixels each, the most one picture may have. */
const large = (count: number): Buffer[] =>
  Array.from({ length: count }, (_, index) => flatPng(8000, 5000, index));

const avatarsOf = (pictures: readonly Uint8Array[]) =>
  pictures.map((bytes, index) => ({ userId: index + 1, sha256: sha256Hex(bytes) }));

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

  it('are taken up to 400 million pixels in one file, and no more', async () => {
    const b = await start('b');
    const fileOf = (pictures: readonly Uint8Array[]) => {
      const list = pictures.map((bytes) => listed(bytes));
      return fileWith(
        list,
        pictures.map((bytes, index) => entryOf(list[index]!, bytes)),
        { boards: [], avatars: avatarsOf(pictures), pictures: [] },
      );
    };
    await b.projects.previewImport(await fileOn(fileOf(large(10))));

    // The picture over the bound is refused for its size before its pixels are looked at.
    const over = [...large(10), flatPng(8000, 5000, 10, Buffer.from('not inflated'))];
    const bytes = fileOf(over);
    const file = await fileOn(bytes);
    const refusal = {
      code: 'INVALID_ARCHIVE',
      message: expect.stringMatching(/more pixels than they may/),
    };
    await expect(b.projects.previewImport(file)).rejects.toMatchObject(refusal);
    await expect(b.projects.import(file, sha256Hex(bytes))).rejects.toMatchObject(refusal);
    expect(await namesIn(picturesOf('b'))).toEqual([]);
  });

  it('are taken back when the asset files cannot be kept', async () => {
    const b = await start('b');
    const logo = solidPng(4, 4, [9, 9, 9, 255]);
    // A folder with something in it where the asset file would take its name.
    const assets = dataPaths(path.join(root, 'b', 'library')).assets;
    await mkdir(path.join(assets, `${sha256Hex(logo)}.png`, 'in the way'), { recursive: true });
    const archive = sampleProjectArchive(AUTO, {
      project: { website: KEPT },
      website: [listed(FACE)],
      assets: [{ ...listed(logo), name: 'logo.png', packed: true }],
    });
    const file = await fileOn(
      projectArchiveBytes(archive, { assets: new Map([[sha256Hex(logo), logo]]) }, [
        entryOf(listed(FACE), FACE),
      ]),
    );
    const preview = await b.projects.previewImport(file);
    await expect(b.projects.import(file, preview.sha256)).rejects.toThrow();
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

const META: ProjectMeta = {
  name: 'Made Up Song [Easy]',
  plays: [{ kind: 'auto', md5: 'a'.repeat(32) }],
  title: 'Made Up Song [Easy]',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 60_000,
  mediaCount: 0,
  createdAt: 1_700_000_000_000,
};

const LOGO = solidPng(4, 4, [9, 9, 9, 255]);
const LOGO_SHA = sha256Hex(LOGO);
/** What the user typed and added: it goes with the project whatever is ticked. */
const OWN = { layout: { typed: 'Typed By Hand', picture: LOGO_SHA } };
const ROWS = { ...KEPT, topPlays: { value: null, fetchedAt: 1_600_000_000_000 } };

/** A computer with a project that keeps `website`, and the files its pictures are. */
async function keeping(website: unknown = ROWS) {
  const computer = await start('a');
  await mkdir(picturesOf('a'), { recursive: true });
  await writeFile(path.join(picturesOf('a'), `${FACE_SHA}.png`), FACE);
  await writeFile(path.join(picturesOf('a'), `${BADGE_SHA}.png`), BADGE);
  const logo = path.join(root, 'logo.png');
  await writeFile(logo, LOGO);
  await computer.assets.addFile(logo, ['png']);
  // The same bytes as a picture of the website, in the user's folder for another project.
  const face = path.join(root, 'face.png');
  await writeFile(face, FACE);
  await computer.assets.addFile(face, ['png']);
  const id = newProjectId();
  const project = website === null ? OWN : { ...OWN, website };
  await computer.projects.save(id, META, project, true);
  return { computer, id };
}

const pack = (website: boolean): ProjectPack => ({
  assets: [LOGO_SHA],
  replay: false,
  beatmapSet: false,
  website,
});

/** Every entry of the archive `file`, unpacked. */
async function unpacked(file: string): Promise<Map<string, Buffer>> {
  const zip = await openZip(file);
  const refused = (problem: string) => {
    throw new Error(problem);
  };
  try {
    const { byName } = await readDirectory(zip, 100, refused);
    const found = new Map<string, Buffer>();
    for (const [name, entry] of byName) {
      found.set(name, await readEntryBytes(zip, entry, 1024 * 1024, refused));
    }
    return found;
  } finally {
    zip.close();
  }
}

const projectJson = async (file: string) =>
  JSON.parse((await unpacked(file)).get('project.json')!.toString()) as Record<string, unknown>;

const out = (name = 'out') => path.join(root, `${name}.ordproject`);

describe('what an export tells of the website data a project keeps', () => {
  it('is when its oldest part was had, and its size with the pictures there are', async () => {
    const { computer, id } = await keeping();
    const pictureBytes = FACE.length + BADGE.length;
    expect((await computer.projects.exportPlan(id)).website).toEqual({
      fetchedAt: 1_600_000_000_000,
      bytes: Buffer.byteLength(JSON.stringify(ROWS)) + pictureBytes,
      pictureBytes,
      picturePixels: 2 * 4 * 4,
    });
  });

  it('counts what it keeps of the player of the second play', async () => {
    const topPlays = { value: null, fetchedAt: 1_500_000_000_000 };
    const { computer, id } = await keeping({ ...ROWS, others: [{ play: 2, topPlays }] });
    const { website } = await computer.projects.exportPlan(id);
    expect(website?.fetchedAt).toBe(topPlays.fetchedAt);
  });

  it('is nothing for a project that keeps none, or one that cannot be read', async () => {
    const { computer, id } = await keeping({ boards: 'gone' });
    expect((await computer.projects.exportPlan(id)).website).toBeNull();
    await computer.projects.save(id, META, OWN, false);
    expect((await computer.projects.exportPlan(id)).website).toBeNull();
  });

  it('lists no file of the user for a picture only that data names', async () => {
    const { computer, id } = await keeping();
    const plan = await computer.projects.exportPlan(id);
    expect(plan.assets.map((asset) => asset.sha256)).toEqual([LOGO_SHA]);
  });
});

describe('the website data in an exported project', () => {
  it('arrives in an empty library with its pictures', async () => {
    const { computer, id } = await keeping();
    const result = await computer.projects.exportFile(id, pack(true), out());
    expect(result.notices).toEqual([]);
    const json = await projectJson(out());
    expect(json.website).toEqual([listed(FACE), listed(BADGE)]);
    expect([...(await unpacked(out())).keys()]).toContain(websiteEntryName(listed(FACE)));

    const b = await start('b');
    const { project } = await imported(b, out());
    expect(project).toEqual({ ...OWN, website: ROWS });
    for (const [sha256, bytes] of [
      [FACE_SHA, FACE],
      [BADGE_SHA, BADGE],
    ] as const) {
      expect(await readFile(path.join(picturesOf('b'), `${sha256}.png`))).toEqual(
        Buffer.from(bytes),
      );
    }
    expect((await b.assets.list()).map((asset) => asset.sha256)).toEqual([LOGO_SHA]);
  });

  it('is left out whole when not ticked: no player of a board anywhere in the file', async () => {
    const { computer, id } = await keeping();
    await computer.projects.exportFile(id, pack(false), out());
    const entries = await unpacked(out());
    expect([...entries.keys()].sort()).toEqual([`assets/${LOGO_SHA}.png`, 'project.json']);
    const everything = Buffer.concat([...entries.values()]);
    for (const trace of [
      'Invented Rival',
      '771001',
      FACE_ADDRESS,
      FACE_SHA,
      BADGE_ADDRESS,
      BADGE_SHA,
    ]) {
      expect(everything.includes(trace), trace).toBe(false);
    }
    expect(everything.includes(Buffer.from(FACE))).toBe(false);
    expect(everything.includes('Typed By Hand')).toBe(true);
    expect((await projectJson(out())).project).toEqual(OWN);
  });

  it('makes no difference to a file made without it, byte for byte', async () => {
    const { computer, id } = await keeping(null);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await computer.projects.exportFile(id, pack(false), out('never'));
      await computer.projects.exportFile(id, pack(true), out('asked'));
      await computer.projects.save(id, META, { ...OWN, website: ROWS }, false);
      await computer.projects.exportFile(id, pack(false), out('unticked'));
    } finally {
      vi.useRealTimers();
    }
    const never = await readFile(out('never'));
    expect(await readFile(out('asked'))).toEqual(never);
    expect(await readFile(out('unticked'))).toEqual(never);
    expect(Object.keys(await projectJson(out('never')))).toEqual([
      'format',
      'version',
      'createdAt',
      'appVersion',
      'meta',
      'project',
      'assets',
      'replay',
      'beatmapSet',
    ]);
  });

  it('is left out and said so when it cannot be read, in one export and in several', async () => {
    const damaged = { ...KEPT, boards: 'gone' };
    const { computer, id } = await keeping(damaged);
    const notices = [
      'The website data the project keeps could not be read, so it is not in the file.',
    ];
    for (const website of [true, false]) {
      const alone = await computer.projects.exportFile(id, pack(website), out('alone'));
      expect(alone.notices).toEqual(notices);
      const folder = path.join(root, `several-${String(website)}`);
      await mkdir(folder);
      const among = await computer.projects.exportInto(id, pack(website), folder, 'Among');
      expect(among.notices).toEqual(notices);
      for (const file of [out('alone'), path.join(folder, among.fileName)]) {
        const entries = await unpacked(file);
        const everything = Buffer.concat([...entries.values()]);
        expect(everything.includes('Invented Rival')).toBe(false);
        expect((await projectJson(file)).project).toEqual(OWN);
      }
    }
  });

  it('says a picture could not be read, and takes the others', async () => {
    const { computer, id } = await keeping();
    await writeFile(path.join(picturesOf('a'), `${BADGE_SHA}.png`), 'cut short');
    const result = await computer.projects.exportFile(id, pack(true), out());
    expect(result.notices).toEqual([
      'Some website pictures could not be read, so they are not in the file.',
    ]);
    expect((await projectJson(out())).website).toEqual([listed(FACE)]);
    await rm(path.join(picturesOf('a'), `${FACE_SHA}.png`));
    await computer.projects.exportFile(id, pack(true), out('none'));
    const none = await projectJson(out('none'));
    expect(Object.keys(none)).not.toContain('website');
    expect(none.project).toEqual({ ...OWN, website: ROWS });
  });

  it('is refused with more than 400 million pixels of pictures, and nothing is written', async () => {
    const pictures = large(11);
    const kept = (count: number) => ({
      boards: [],
      avatars: avatarsOf(pictures.slice(0, count)),
      pictures: [],
    });
    const { computer, id } = await keeping(kept(11));
    for (const bytes of pictures) {
      await writeFile(path.join(picturesOf('a'), `${sha256Hex(bytes)}.png`), bytes);
    }
    expect((await computer.projects.exportPlan(id)).website!.picturePixels).toBe(440_000_000);
    await expect(computer.projects.exportFile(id, pack(true), out())).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'The website pictures have more pixels than a project file may hold; export without the website data.',
    });
    expect(existsSync(out())).toBe(false);

    await computer.projects.save(id, META, { ...OWN, website: kept(10) }, false);
    await computer.projects.exportFile(id, pack(true), out());
    expect((await projectJson(out())).website).toHaveLength(10);
  });

  it('is refused with more than 300 MB of pictures, and nothing is written', async () => {
    const avatars = Array.from({ length: 76 }, (_, index) => ({
      userId: index + 1,
      sha256: sha256Hex(String(index)),
    }));
    const { computer, id } = await keeping({ ...KEPT, avatars, pictures: [] });
    vi.spyOn(computer.websitePictures, 'bytes').mockResolvedValue({
      type: 'png',
      bytes: Buffer.alloc(4 * 1024 * 1024),
      file: path.join(picturesOf('a'), `${FACE_SHA}.png`),
    });
    expect((await computer.projects.exportPlan(id)).website!.pictureBytes).toBe(304 * 1024 * 1024);
    await expect(computer.projects.exportFile(id, pack(true), out())).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'The website pictures are larger than a project file may hold; export without the website data.',
    });
    expect(existsSync(out())).toBe(false);
  });
});
