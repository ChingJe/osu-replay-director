/**
 * The beatmap sets of the site pictures (`test-support/site-maps.ts`): the manifest reader's
 * refusals, and a guard that no tracked file names a set of the real manifest.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../../test-support/archives.ts';
import { describeWithLocalData } from '../../test-support/local-data.ts';
import {
  checkSiteMapArchives,
  isInsideFolder,
  readArchiveFile,
  readSiteMaps,
  siteMapsFolder,
} from '../../test-support/site-maps.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let folder: string;

interface DraftSet {
  file: string;
  title: string;
  artist: string;
  creator: string;
  lengthSeconds: number;
  rankedStatus: string;
  difficulties: { name: string; file: string; stars: unknown }[];
  replays?: string[];
}

interface Draft {
  version: number;
  shots: Record<'play' | 'detail', { file: string; difficulty: string; momentMs?: number }>;
  player: { picture: string };
  sets: DraftSet[];
}

/** A manifest with two sets, changed by `change` before it is written. */
function manifestWith(change: (manifest: Draft) => void = () => {}): string {
  const difficulty = (name: string) => ({ name, file: `${name}.osu`, stars: 3.5 });
  const manifest: Draft = {
    version: 1,
    shots: {
      play: { file: 'sets/a.osz', difficulty: 'Hard', momentMs: 20_000 },
      detail: { file: 'sets/b.osz', difficulty: 'Easy' },
    },
    player: { picture: 'player.png' },
    sets: [
      {
        file: 'sets/a.osz',
        title: 'Title A',
        artist: 'Artist A',
        creator: 'Mapper A',
        lengthSeconds: 100,
        rankedStatus: 'ranked',
        difficulties: [difficulty('Easy'), difficulty('Hard')],
        replays: ['play.osr'],
      },
      {
        file: 'sets/b.osz',
        title: 'Title B',
        artist: 'Artist B',
        creator: 'Mapper B',
        lengthSeconds: 90,
        rankedStatus: 'ranked',
        difficulties: [difficulty('Easy')],
      },
    ],
  };
  change(manifest);
  return JSON.stringify(manifest);
}

async function writeManifest(text: string): Promise<void> {
  await writeFile(path.join(folder, 'manifest.json'), text);
}

beforeAll(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-site-maps-'));
  await mkdir(path.join(folder, 'sets'));
  await writeFile(path.join(folder, 'play.osr'), 'a replay');
  await writeFile(path.join(folder, 'player.png'), 'a picture');
  const osu = (version: string, lastMs = 60_000) =>
    `[Metadata]\nVersion:${version}\n\n[HitObjects]\n100,100,1000,1,0,0:0:0:0:\n200,100,${lastMs},1,0,0:0:0:0:\n`;
  await writeFile(
    path.join(folder, 'sets', 'a.osz'),
    makeZip([
      { name: 'Hard.osu', data: osu('Hard') },
      { name: 'Easy.osu', data: osu('Easy') },
    ]),
  );
  await writeFile(
    path.join(folder, 'sets', 'short.osz'),
    makeZip([{ name: 'Hard.osu', data: osu('Hard', 20_000) }]),
  );
  await writeFile(
    path.join(folder, 'sets', 'b.osz'),
    makeZip([{ name: 'Easy.osu', data: osu('Easy') }]),
  );
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('the site maps manifest reader', () => {
  it('reads a manifest and resolves the sets and the picked difficulties', async () => {
    await writeManifest(manifestWith());
    const maps = readSiteMaps(folder);
    expect(maps.sets.map((set) => set.title)).toEqual(['Title A', 'Title B']);
    expect(maps.sets[0]!.archive).toBe(path.join(folder, 'sets', 'a.osz'));
    expect(maps.sets[0]!.replays).toEqual([path.join(folder, 'play.osr')]);
    expect(maps.sets[1]!.replays).toEqual([]);
    expect(maps.playerPicture).toBe(path.join(folder, 'player.png'));
    expect(maps.play.set).toBe(maps.sets[0]);
    expect(maps.play.difficulty.name).toBe('Hard');
    expect(maps.playMomentMs).toBe(20_000);
    expect(maps.detail.set).toBe(maps.sets[1]);
  });

  it('refuses a folder that is missing, and says so', () => {
    expect(() => readSiteMaps(path.join(folder, 'nothing'))).toThrow(/folder does not exist/);
  });

  it('refuses a folder without a manifest', async () => {
    const empty = await mkdtemp(path.join(os.tmpdir(), 'ord-site-maps-empty-'));
    try {
      expect(() => readSiteMaps(empty)).toThrow(/manifest\.json is missing/);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });

  it('refuses a manifest that is not JSON', async () => {
    await writeManifest('{ not json');
    expect(() => readSiteMaps(folder)).toThrow(/not valid JSON/);
  });

  it('refuses a set whose archive is missing', async () => {
    await writeManifest(
      manifestWith((manifest) => {
        manifest.sets[1]!.file = 'sets/gone.osz';
        manifest.shots.detail.file = 'sets/gone.osz';
      }),
    );
    expect(() => readSiteMaps(folder)).toThrow(/sets\[1\]\.file sets\/gone\.osz is missing/);
  });

  it('refuses an archive path that leaves the folder', async () => {
    await writeManifest(
      manifestWith((manifest) => {
        manifest.sets[0]!.file = '../outside.osz';
      }),
    );
    expect(() => readSiteMaps(folder)).toThrow(/leaves the folder/);
  });

  it.each([
    ['a title that is empty', (m: Draft) => (m.sets[0]!.title = ''), /sets\[0\]\.title/],
    ['a set that is not ranked', (m: Draft) => (m.sets[1]!.rankedStatus = 'loved'), /rankedStatus/],
    [
      'stars that are not a number',
      (m: Draft) => (m.sets[0]!.difficulties[0]!.stars = '3'),
      /stars/,
    ],
    [
      'a set without difficulties',
      (m: Draft) => (m.sets[1]!.difficulties = []),
      /difficulties is empty/,
    ],
    [
      'an entry that is not an object',
      (m: Draft) => (m.sets[0] = 'x' as never),
      /sets\[0\] must be an object/,
    ],
    [
      'a replay that is missing',
      (m: Draft) => (m.sets[0]!.replays = ['gone.osr']),
      /sets\[0\]\.replays\[0\] gone\.osr is missing/,
    ],
    [
      'a replay outside the folder',
      (m: Draft) => (m.sets[0]!.replays = ['../play.osr']),
      /sets\[0\]\.replays\[0\] leaves the folder/,
    ],
    [
      'a play without a moment',
      (m: Draft) => delete m.shots.play.momentMs,
      /shots\.play\.momentMs must be a positive number/,
    ],
    [
      'a player without a picture',
      (m: Draft) => (m.player.picture = 'gone.png'),
      /player\.picture gone\.png is missing/,
    ],
    [
      'a set with the title of another',
      (m: Draft) => (m.sets[1]!.title = 'Title A'),
      /has the archive or title of sets\[0\]/,
    ],
    [
      'two sets with one archive',
      (m: Draft) => {
        m.sets[1]!.file = 'sets/a.osz';
      },
      /has the archive or title of sets\[0\]/,
    ],
    [
      'an absolute archive path',
      (m: Draft) => (m.sets[0]!.file = path.join(os.tmpdir(), 'a.osz')),
      /leaves the folder/,
    ],
    ['a missing length', (m: Draft) => (m.sets[1]!.lengthSeconds = 0), /lengthSeconds/],
    ['no sets', (m: Draft) => (m.sets = []), /sets is empty/],
    ['another version', (m: Draft) => (m.version = 2), /version/],
    [
      'a play map that is not in the sets',
      (m: Draft) => (m.shots.play.file = 'sets/c.osz'),
      /shots\.play\.file is not one of the sets/,
    ],
    [
      'a detail difficulty the set lacks',
      (m: Draft) => (m.shots.detail.difficulty = 'Hard'),
      /shots\.detail\.difficulty/,
    ],
  ])('refuses %s', async (_name, change, message) => {
    await writeManifest(manifestWith(change));
    expect(() => readSiteMaps(folder)).toThrow(message);
  });

  it('names the fix in its message: no fallback to made-up beatmaps', () => {
    expect(() => readSiteMaps(path.join(folder, 'nothing'))).toThrow(/never taken with made-up/);
  });
});

describe('which archive paths are inside the folder', () => {
  it('refuses absolute paths, paths above and paths on another drive', () => {
    expect(isInsideFolder('/data/maps', '/etc/a.osz')).toBe(false);
    expect(isInsideFolder('/data/maps', '../a.osz')).toBe(false);
    expect(isInsideFolder('/data/maps', 'sets/../../a.osz')).toBe(false);
    expect(isInsideFolder('/data/maps', '..')).toBe(false);
    expect(isInsideFolder('C:\\maps', 'D:\\sets\\a.osz', path.win32)).toBe(false);
    expect(isInsideFolder('C:\\maps', 'D:a.osz', path.win32)).toBe(false);
    expect(isInsideFolder('C:\\maps', '..\\a.osz', path.win32)).toBe(false);
  });

  it('accepts a name that merely starts with two dots', () => {
    expect(isInsideFolder('/data/maps', '..foo.osz')).toBe(true);
    expect(isInsideFolder('/data/maps', 'sets/a.osz')).toBe(true);
    expect(isInsideFolder('C:\\maps', 'sets\\..foo.osz', path.win32)).toBe(true);
  });
});

describe('checking the archives of the picked difficulties', () => {
  it('accepts names that match the files', async () => {
    await writeManifest(manifestWith());
    await expect(checkSiteMapArchives(readSiteMaps(folder))).resolves.toBeUndefined();
  });

  it('refuses a difficulty whose file is not in the archive', async () => {
    await writeManifest(
      manifestWith((m) => {
        m.sets[1]!.difficulties[0]!.file = 'Gone.osu';
      }),
    );
    await expect(checkSiteMapArchives(readSiteMaps(folder))).rejects.toThrow(
      /Gone\.osu is not in b\.osz/,
    );
  });

  it('refuses a difficulty whose Version line differs from the manifest name', async () => {
    await writeManifest(
      manifestWith((m) => {
        m.sets[1]!.difficulties[0]!.name = 'Normal';
        m.shots.detail.difficulty = 'Normal';
      }),
    );
    await expect(checkSiteMapArchives(readSiteMaps(folder))).rejects.toThrow(
      /has the version "Easy", not "Normal"/,
    );
  });

  it('refuses a played difficulty that ends before 30 seconds, whatever its set holds', async () => {
    await writeManifest(
      manifestWith((m) => {
        m.sets[0]!.file = 'sets/short.osz';
        m.shots.play.file = 'sets/short.osz';
        m.sets[0]!.lengthSeconds = 300;
      }),
    );
    await expect(checkSiteMapArchives(readSiteMaps(folder))).rejects.toThrow(
      /last hit object at 20\.0 s; it must last at least 30 s/,
    );
  });

  it('keeps the cause of an archive that cannot be read', async () => {
    await writeFile(path.join(folder, 'sets', 'broken.osz'), 'not a zip');
    await writeManifest(
      manifestWith((m) => {
        m.sets[1]!.file = 'sets/broken.osz';
        m.shots.detail.file = 'sets/broken.osz';
      }),
    );
    await expect(checkSiteMapArchives(readSiteMaps(folder))).rejects.toThrow(
      /cannot be read from broken\.osz \(.+\)/,
    );
  });
});

describe('reading a file out of a set archive', () => {
  it('answers the bytes of the named file', async () => {
    const bytes = await readArchiveFile(path.join(folder, 'sets', 'a.osz'), 'Hard.osu');
    expect(bytes.toString('utf8')).toContain('Version:Hard');
  });

  it('rejects a file that is not in the archive', async () => {
    await expect(readArchiveFile(path.join(folder, 'sets', 'a.osz'), 'Nope.osu')).rejects.toThrow(
      /Nope\.osu is not in a\.osz/,
    );
  });
});

const manifestFile = path.join(siteMapsFolder(), 'manifest.json');

describeWithLocalData(
  'the real site maps',
  [
    {
      path: existsSync(manifestFile) ? manifestFile : null,
      description: 'site-maps/manifest.json of the local data folder',
      optional: false,
    },
  ],
  () => {
    const maps = readSiteMaps();
    const raw = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
      sets: { setId: number; lengthSeconds: number; faTrack?: unknown; faArtistId?: unknown }[];
    };

    it('has the sets, with a spread of star ratings and more than one length', () => {
      expect(maps.sets.length).toBeGreaterThanOrEqual(20);
      expect(maps.sets.length).toBeLessThanOrEqual(30);
      const stars = maps.sets.flatMap((set) => set.difficulties.map((d) => d.stars));
      expect(Math.min(...stars)).toBeLessThan(3);
      expect(Math.max(...stars)).toBeGreaterThan(6);
      const lengths = new Set(raw.sets.map((set) => set.lengthSeconds));
      expect(lengths.size).toBeGreaterThan(1);
    });

    it('has the song of every set checked against its Featured Artist page', () => {
      for (const set of raw.sets) {
        expect(set.faTrack, `set ${set.setId}`).toBe(true);
        expect(typeof set.faArtistId, `set ${set.setId}`).toBe('number');
      }
    });

    it('is named by no tracked file: no title, artist or set id', () => {
      const files = execFileSync('git', ['ls-files', '-z'], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        windowsHide: true,
      })
        .split('\0')
        .filter((file) => file !== '' && existsSync(path.join(ROOT, file)));
      const texts = files.flatMap((file) => {
        const bytes = readFileSync(path.join(ROOT, file));
        // Fonts and images hold any letters by chance.
        return bytes.includes(0) ? [] : [{ file, text: bytes.toString('utf8').toLowerCase() }];
      });
      // Terms under 4 characters would match ordinary words, so they are not looked for.
      const terms = [
        ...maps.sets.flatMap((set) => [set.title, set.artist]),
        ...raw.sets.map((set) => String(set.setId)),
      ].filter((term) => term.length >= 4);
      const hits: string[] = [];
      for (const term of terms) {
        const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const word = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'u');
        for (const { file, text } of texts) {
          if (word.test(text)) hits.push(`${file}: ${term}`);
        }
      }
      expect(hits).toEqual([]);
    });
  },
);
