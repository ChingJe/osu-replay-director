/** The website pictures a `.ordproject` file lists, and the rules its directory and list keep. */
import { describe, expect, it } from 'vitest';
import {
  checkProjectArchive,
  projectArchiveFilesProblem,
  projectArchiveProblem,
  websiteEntryName,
  PROJECT_ARCHIVE_LIMITS,
} from '@ord/core';
import type { ArchiveEntry } from '../src/archive-entries.ts';
import { sampleProjectArchive } from '../../../test-support/project-archives.ts';

const SHA = 'a'.repeat(64);
const PICTURE = { sha256: SHA, type: 'jpeg', bytes: 1000 } as const;
const MB = 1024 * 1024;

const archive = (website: unknown) => ({
  ...sampleProjectArchive(`auto:${'b'.repeat(32)}`),
  website,
});

const hashes = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => index.toString(16).padStart(64, '0'));

const entry = (name: string, size = 10, packedSize = size): ArchiveEntry => ({
  name,
  kind: 'file',
  size,
  packedSize,
});

const directory = (...entries: ArchiveEntry[]) =>
  projectArchiveProblem([entry('project.json'), ...entries]);

describe('the list of website pictures', () => {
  it('names each picture as a file of its kind under website/', () => {
    expect(websiteEntryName(PICTURE)).toBe(`website/${SHA}.jpg`);
  });

  it('is optional, and kept as listed', () => {
    const plain = checkProjectArchive(sampleProjectArchive(`auto:${'b'.repeat(32)}`));
    expect(plain).not.toHaveProperty('problem');
    expect(Object.keys(plain)).not.toContain('website');
    expect(checkProjectArchive(archive([PICTURE]))).toMatchObject({ website: [PICTURE] });
  });

  it.each([
    ['not a list', {}],
    ['an entry with another field', [{ ...PICTURE, name: 'x' }]],
    ['an entry without its size', [{ sha256: SHA, type: 'jpeg' }]],
    ['a hash that is none', [{ ...PICTURE, sha256: '../x' }]],
    ['a kind that is no picture', [{ ...PICTURE, type: 'mp4' }]],
    ['no bytes', [{ ...PICTURE, bytes: 0 }]],
    ['a picture over the limit of one', [{ ...PICTURE, bytes: 4 * MB + 1 }]],
    ['a picture listed twice', [PICTURE, PICTURE]],
    [
      'more than 300 MB in all',
      hashes(76).map((sha256) => ({ ...PICTURE, sha256, bytes: 4 * MB })),
    ],
    ['more pictures than a project keeps', hashes(2001).map((sha256) => ({ ...PICTURE, sha256 }))],
  ])('is refused when it is %s', (_, website) => {
    expect(checkProjectArchive(archive(website))).toHaveProperty(
      'problem',
      expect.stringContaining('website'),
    );
  });
});

describe('the directory of a file with website pictures', () => {
  const name = websiteEntryName(PICTURE);

  it('takes them beside the other files, all a project can keep', () => {
    expect(directory(entry(name))).toBeNull();
    expect(directory(...hashes(2000).map((sha256) => entry(`website/${sha256}.png`)))).toBeNull();
    expect(PROJECT_ARCHIVE_LIMITS.websitePictureBytes).toBe(4 * MB);
    expect(PROJECT_ARCHIVE_LIMITS.websiteBytes).toBe(300 * MB);
  });

  it('refuses a name with no place there', () => {
    for (const bad of [
      'website/',
      `website/${SHA}`,
      `website/../${SHA}.png`,
      `website/x/${SHA}.png`,
      `website/abc.png`,
      `website\\${SHA}.png`,
      `/website/${SHA}.png`,
      `Website/${SHA}.png`,
    ]) {
      expect(directory(entry(bad)), bad).toMatch(/no place/);
    }
  });

  it('refuses a link, a name twice, a picture too large, a bomb and too much in all', () => {
    expect(directory({ ...entry(name), kind: 'symlink' })).toMatch(/not a plain file/);
    expect(directory(entry(name), entry(name))).toMatch(/twice/);
    expect(directory(entry(name, 4 * MB + 1))).toMatch(/larger/);
    expect(directory(entry(name, 4 * MB, 100))).toMatch(/unpacks to more than/);
    expect(directory(...hashes(76).map((sha256) => entry(`website/${sha256}.png`, 4 * MB)))).toBe(
      'its website pictures are larger than they may be',
    );
  });

  it('lets a listed picture be missing, and no other file be there', () => {
    const listed = { assets: [], replay: null, beatmapSet: null, website: [PICTURE] };
    expect(projectArchiveFilesProblem(listed, [])).toBeNull();
    // Other bytes, so maybe another size: the reader leaves such a picture out.
    expect(projectArchiveFilesProblem(listed, [entry(name, 3)])).toBeNull();
    expect(projectArchiveFilesProblem(listed, [entry(`website/${SHA}.png`)])).toMatch(
      /not a file the project lists/,
    );
    const { website: _, ...unlisted } = listed;
    expect(projectArchiveFilesProblem(unlisted, [entry(name)])).toMatch(
      /not a file the project lists/,
    );
  });
});
