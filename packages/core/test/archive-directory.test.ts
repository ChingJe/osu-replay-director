import { describe, expect, it } from 'vitest';
import {
  LAYOUT_PRESET_LIMITS,
  MAX_ASSETS,
  PROJECT_ARCHIVE_LIMITS,
  STYLE_PACK_LIMITS,
  archiveProblem,
  projectArchiveProblem,
  styleArchiveProblem,
} from '../src/index.ts';
import type { ArchiveEntry } from '../src/index.ts';

const HASH = 'a'.repeat(64);

function file(name: string, size = 10, packedSize = size): ArchiveEntry {
  return { name, kind: 'file', size, packedSize };
}

interface Format {
  name: string;
  problem: (entries: readonly ArchiveEntry[]) => string | null;
  manifest: string;
  /** A name the format takes besides its manifest, and the limit of that kind of entry. */
  other: string;
  otherLimit: number;
  /** The most entries the format takes. */
  most: number;
  noPlace: string;
}

const FORMATS: Format[] = [
  {
    name: 'layout preset',
    problem: archiveProblem,
    manifest: 'layout-preset.json',
    other: `assets/${HASH}.png`,
    otherLimit: LAYOUT_PRESET_LIMITS.assetBytes,
    most: 1 + MAX_ASSETS + LAYOUT_PRESET_LIMITS.stylePacks,
    noPlace: 'a layout preset',
  },
  {
    name: 'project',
    problem: projectArchiveProblem,
    manifest: 'project.json',
    other: `assets/${HASH}.png`,
    otherLimit: PROJECT_ARCHIVE_LIMITS.assetBytes,
    most: 3 + MAX_ASSETS + 2000,
    noPlace: 'a project',
  },
  {
    name: 'style pack',
    problem: styleArchiveProblem,
    manifest: 'style.json',
    other: 'images/a.png',
    otherLimit: STYLE_PACK_LIMITS.imageBytes,
    most: STYLE_PACK_LIMITS.entries,
    noPlace: 'a style pack',
  },
];

describe.each(FORMATS)('the directory check of a $name archive', (format) => {
  const { problem, manifest } = format;

  it('accepts a manifest and a file of its kind', () => {
    expect(problem([file(manifest), file(format.other)])).toBeNull();
  });

  it('refuses more entries than the format can need', () => {
    const entries = Array.from({ length: format.most + 1 }, (_, i) => file(`x${i}`));
    expect(problem(entries)).toBe(`the file has more than ${format.most} entries`);
  });

  it.each(['directory', 'symlink', 'other'] as const)('refuses an entry of kind %s', (kind) => {
    expect(problem([file(manifest), { ...file(format.other), kind }])).toBe(
      `${format.other} is not a plain file`,
    );
  });

  it('refuses a name listed twice', () => {
    expect(problem([file(manifest), file(manifest)])).toBe(`${manifest} is listed twice`);
  });

  it.each(['../evil.png', '/etc/passwd', 'a\\b.png', 'readme.txt', 'assets/', 'x/../y'])(
    'refuses the name %s',
    (name) => {
      expect(problem([file(manifest), file(name)])).toBe(
        `${name} has no place in ${format.noPlace}`,
      );
    },
  );

  it('shows a name without control characters and cut when long', () => {
    expect(problem([file(manifest), file(`a\u0007b${'c'.repeat(200)}`)])).toBe(
      `ab${'c'.repeat(97)}… has no place in ${format.noPlace}`,
    );
  });

  it('refuses a file larger than its limit, and a size that is not a size', () => {
    const tooBig = file(format.other, format.otherLimit + 1, format.otherLimit + 1);
    expect(problem([file(manifest), tooBig])).toBe(
      `${format.other} is larger than ${format.otherLimit} bytes`,
    );
    for (const size of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(problem([file(manifest), file(format.other, size, 1)])).toBe(
        `${format.other} is larger than ${format.otherLimit} bytes`,
      );
    }
    expect(
      problem([file(manifest), file(format.other, format.otherLimit, format.otherLimit)]),
    ).toBeNull();
  });

  it('refuses a packed size that is not a size', () => {
    for (const packed of [-1, 1.5, Number.NaN]) {
      expect(problem([file(manifest), file(format.other, 10, packed)])).toBe(
        `${format.other} has no packed size`,
      );
    }
  });

  it('refuses an entry that unpacks to more than 100 times its packed size', () => {
    expect(problem([file(manifest), file(format.other, 1001, 10)])).toBe(
      `${format.other} unpacks to more than 100 times its size`,
    );
    expect(problem([file(manifest), file(format.other, 1000, 10)])).toBeNull();
    // A packed size of zero counts as one.
    expect(problem([file(manifest), file(format.other, 101, 0)])).toBe(
      `${format.other} unpacks to more than 100 times its size`,
    );
    expect(problem([file(manifest), file(format.other, 100, 0)])).toBeNull();
  });

  it('refuses an archive without its manifest', () => {
    expect(problem([file(format.other)])).toBe(`the file has no ${manifest}`);
    expect(problem([])).toBe(`the file has no ${manifest}`);
  });

  it('names the first problem of the entries, in their order', () => {
    expect(problem([file('x.txt'), { ...file('y'), kind: 'symlink' }])).toBe(
      `x.txt has no place in ${format.noPlace}`,
    );
    expect(problem([{ ...file(manifest), kind: 'symlink' }, file(manifest)])).toBe(
      `${manifest} is not a plain file`,
    );
  });
});

describe('what only some formats check', () => {
  it('lets a project.json and a layout-preset.json compress as far as they do, a style.json not', () => {
    expect(projectArchiveProblem([file('project.json', 100_000, 1)])).toBeNull();
    expect(archiveProblem([file('layout-preset.json', 100_000, 1)])).toBeNull();
    // What replaces the ratio for a layout preset: its size limit.
    expect(
      archiveProblem([file('layout-preset.json', LAYOUT_PRESET_LIMITS.jsonBytes + 1, 1)]),
    ).toBe(`layout-preset.json is larger than ${LAYOUT_PRESET_LIMITS.jsonBytes} bytes`);
    expect(styleArchiveProblem([file('style.json', 100_000, 1)])).toBe(
      'style.json unpacks to more than 100 times its size',
    );
  });

  it('limits each kind of entry of a project, a layout preset and a style pack by name', () => {
    expect(
      projectArchiveProblem([file('project.json', PROJECT_ARCHIVE_LIMITS.jsonBytes + 1)]),
    ).toBe(`project.json is larger than ${PROJECT_ARCHIVE_LIMITS.jsonBytes} bytes`);
    expect(
      projectArchiveProblem([
        file('project.json'),
        file('replay.osr', PROJECT_ARCHIVE_LIMITS.replayBytes + 1, 1e9),
      ]),
    ).toBe(`replay.osr is larger than ${PROJECT_ARCHIVE_LIMITS.replayBytes} bytes`);
    expect(
      projectArchiveProblem([
        file('project.json'),
        file('beatmapset.osz', PROJECT_ARCHIVE_LIMITS.beatmapSetBytes + 1, 1e9),
      ]),
    ).toBe(`beatmapset.osz is larger than ${PROJECT_ARCHIVE_LIMITS.beatmapSetBytes} bytes`);
    expect(archiveProblem([file('layout-preset.json', LAYOUT_PRESET_LIMITS.jsonBytes + 1)])).toBe(
      `layout-preset.json is larger than ${LAYOUT_PRESET_LIMITS.jsonBytes} bytes`,
    );
    expect(
      archiveProblem([
        file('layout-preset.json'),
        file(`styles/${HASH}.ordstyle`, LAYOUT_PRESET_LIMITS.stylePackBytes + 1, 1e9),
      ]),
    ).toBe(`styles/${HASH}.ordstyle is larger than ${LAYOUT_PRESET_LIMITS.stylePackBytes} bytes`);
    expect(
      styleArchiveProblem([
        file('style.json'),
        file('fonts/a.ttf', STYLE_PACK_LIMITS.fontBytes + 1, 1e9),
      ]),
    ).toBe(`fonts/a.ttf is larger than ${STYLE_PACK_LIMITS.fontBytes} bytes`);
  });

  it('refuses all the files of a layout preset together larger than it may be', () => {
    const each = LAYOUT_PRESET_LIMITS.assetBytes;
    const count = Math.floor(LAYOUT_PRESET_LIMITS.totalBytes / each) + 1;
    const entries = [
      file('layout-preset.json'),
      ...Array.from({ length: count }, (_, i) =>
        file(`assets/${i.toString(16).padStart(64, '0')}.png`, each, each),
      ),
    ];
    expect(archiveProblem(entries)).toBe('the files are larger than a layout preset may be');
  });

  it('refuses the assets of a project together larger than they may be, after every entry', () => {
    const each = PROJECT_ARCHIVE_LIMITS.assetBytes;
    const count = Math.floor(PROJECT_ARCHIVE_LIMITS.assetsTotalBytes / each) + 1;
    const assets = Array.from({ length: count }, (_, i) =>
      file(`assets/${i.toString(16).padStart(64, '0')}.png`, each, each),
    );
    expect(projectArchiveProblem([file('project.json'), ...assets])).toBe(
      'its files are larger than they may be',
    );
    // The total is judged once all entries passed: a missing manifest is not named first.
    expect(projectArchiveProblem(assets)).toBe('its files are larger than they may be');
  });

  it('refuses all the files of a style pack together larger than it may be', () => {
    const each = STYLE_PACK_LIMITS.imageBytes;
    const count = Math.floor(STYLE_PACK_LIMITS.unpackedBytes / each) + 1;
    const entries = [
      file('style.json'),
      ...Array.from({ length: count }, (_, i) => file(`images/p${i}.png`, each, each)),
    ];
    expect(styleArchiveProblem(entries)).toBe('the files are larger than a style pack may be');
  });

  it('refuses more images and more fonts than a style pack may have', () => {
    const images = Array.from({ length: STYLE_PACK_LIMITS.images + 1 }, (_, i) =>
      file(`images/p${i}.png`, 1, 1),
    );
    expect(styleArchiveProblem([file('style.json'), ...images])).toBe(
      `the file has more than ${STYLE_PACK_LIMITS.images} images`,
    );
    const fonts = Array.from({ length: STYLE_PACK_LIMITS.fonts + 1 }, (_, i) =>
      file(`fonts/f${i}.ttf`, 1, 1),
    );
    expect(styleArchiveProblem([file('style.json'), ...fonts])).toBe(
      `the file has more than ${STYLE_PACK_LIMITS.fonts} fonts`,
    );
  });

  it('refuses the names Windows reserves, in a style pack', () => {
    for (const name of ['images/con.png', 'fonts/com1.ttf', 'images/nul.webp']) {
      expect(styleArchiveProblem([file('style.json'), file(name)])).toBe(
        `${name} has no place in a style pack`,
      );
    }
  });

  it('takes only the names of each format', () => {
    expect(
      archiveProblem([file('layout-preset.json'), file(`styles/${HASH}.ordstyle`)]),
    ).toBeNull();
    expect(
      projectArchiveProblem([
        file('project.json'),
        file('replay.osr'),
        file('beatmapset.osz'),
        file(`assets/${HASH}.mp4`),
      ]),
    ).toBeNull();
    expect(projectArchiveProblem([file('project.json'), file(`styles/${HASH}.ordstyle`)])).toBe(
      `styles/${HASH}.ordstyle has no place in a project`,
    );
    expect(
      styleArchiveProblem([file('style.json'), file('LICENSE.txt'), file('preview.png')]),
    ).toBeNull();
  });
});
