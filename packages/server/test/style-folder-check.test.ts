import { mkdir, symlink, truncate, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS, CLASSIC_THEME } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { STYLE_FOLDER_FORMAT, STYLE_FOLDER_FORMAT_VERSION } from '@ord/core/style-folders';
import {
  exampleManifest,
  framedPack,
  paddedStyleJson,
  stylePackZip,
} from '../../../test-support/style-packs.ts';
import { sampleLayoutPreset, samplePairPreset } from '../../../test-support/layout-presets.ts';
import { checkStyleTarget, folderProblemText } from '../src/index.ts';
import { writeLayoutPresetArchive } from '../src/layout-presets/archive.ts';
import { readStylePackArchive } from '../src/style-packs/archive.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(async () => {
  await removeTempRoot(root);
});

/** Writes `files` (name to bytes or text) under `folder`. */
async function put(folder: string, files: Record<string, string | Uint8Array>): Promise<void> {
  for (const [name, data] of Object.entries(files)) {
    const target = path.join(folder, ...name.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }
}

/** A style folder's files: the framed example pack. */
function framedFiles(): Record<string, string | Uint8Array> {
  const { manifest, files } = framedPack();
  return {
    'style.json': JSON.stringify(manifest, null, 2),
    ...Object.fromEntries(files.map((entry) => [entry.name, entry.data])),
  };
}

describe('checking a layout preset file', () => {
  it('refuses one for videos of two plays, and says why', async () => {
    const problemsOf = async (preset: LayoutPreset) => {
      const file = path.join(root, 'look.ordlayout');
      await writeLayoutPresetArchive(file, { ...preset, assets: [], stylePacks: [] }, () => '');
      const { kind, problems } = await checkStyleTarget(file);
      expect(kind).toBe('layout file');
      return problems.map(({ message }) => message);
    };
    const said =
      'This layout preset is for videos of two plays, and a style folder is for one play.';
    expect(await problemsOf(samplePairPreset())).toEqual([said]);
    expect(await problemsOf(sampleLayoutPreset())).not.toContain(said);
  });
});

describe('checking a style folder', () => {
  it('passes a sound folder and lists its style', async () => {
    const folder = path.join(root, 'framed');
    await put(folder, framedFiles());
    const check = await checkStyleTarget(folder);
    expect(check.problems).toEqual([]);
    expect(check.kind).toBe('style folder');
    expect(check.styles.map((style) => style.id)).toEqual(['example:score.framed']);
  });

  it('is not troubled by the files made for the editor (guide, values, schemas)', async () => {
    const folder = path.join(root, 'framed');
    await put(folder, {
      ...framedFiles(),
      'GUIDE.md': '# guide',
      'VALUES.md': '# values',
      'schema/style.schema.json': '{}',
    });
    expect((await checkStyleTarget(folder)).problems).toEqual([]);
  });

  it('checks the files that have a place even when another file has none', async () => {
    const folder = path.join(root, 'both');
    const manifest = exampleManifest('health-avatar');
    (manifest as unknown as { name: string }).name = '';
    await put(folder, { 'style.json': JSON.stringify(manifest), 'notes.txt': 'x' });
    const check = await checkStyleTarget(folder);
    expect(check.problems.map((problem) => problem.file).sort()).toEqual([
      'notes.txt',
      'style.json',
    ]);
  });

  it('says the same as the installer, and lists every problem, not the first 20', async () => {
    const manifest = exampleManifest('health-avatar');
    const root0 = (manifest as unknown as { root: Record<string, unknown>[] }).root;
    // Thirty nodes that break the same rule: each is a problem with a place of its own.
    manifest.root = Array.from({ length: 30 }, (_, index) => ({
      ...root0[0]!,
      id: `n${index}`,
      fill: 'not-a-colour',
    })) as never;
    const json = JSON.stringify(manifest, null, 2);
    const folder = path.join(root, 'broken');
    await put(folder, { 'style.json': json });
    const archive = path.join(root, 'broken.ordstyle');
    await put(root, { 'broken.ordstyle': stylePackZip(manifest, [], json) });

    const fromFolder = await checkStyleTarget(folder);
    const installed = await readStylePackArchive(archive, null);
    expect(installed.ok).toBe(false);
    if (installed.ok) return;
    expect(installed.errors).toHaveLength(STYLE_PACK_LIMITS.errors);
    expect(fromFolder.problems.length).toBeGreaterThan(STYLE_PACK_LIMITS.errors);
    // The first 20 are the installer's, word for word.
    expect(
      fromFolder.problems.slice(0, STYLE_PACK_LIMITS.errors).map((p) => [p.path, p.message]),
    ).toEqual(installed.errors.map((e) => [e.path, e.message]));
    expect(fromFolder.problems.every((p) => p.file === 'style.json')).toBe(true);
    // And the same check of the archive made with no limit gives every problem as well.
    const all = await checkStyleTarget(archive);
    expect(all.problems.map((p) => [p.path, p.message])).toEqual(
      fromFolder.problems.map((p) => [p.path, p.message]),
    );
  });

  it('puts the file of a picture or a font in front of its problem', async () => {
    const folder = path.join(root, 'bad-files');
    await put(folder, {
      ...framedFiles(),
      'images/frame.png': 'not a picture',
      'fonts/headline.woff2': 'not a font',
    });
    const text = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    expect(text.some((line) => line.startsWith('images/frame.png: '))).toBe(true);
    expect(
      text.some((line) => line.startsWith('fonts/headline.woff2: is not a woff2 font file')),
    ).toBe(true);
  });

  it('names every file that has no place', async () => {
    const folder = path.join(root, 'extra');
    await put(folder, {
      ...framedFiles(),
      'notes.txt': 'hi',
      'images/Other.PNG': 'x',
      'deep/er/file.png': 'x',
    });
    const lines = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    expect(lines).toContain('notes.txt: has no place in a style pack');
    expect(lines).toContain('images/Other.PNG: has no place in a style pack');
    expect(lines).toContain('deep/er/file.png: has no place in a style pack');
  });

  it('refuses a link, whether it points inside the folder or out of it', async () => {
    const folder = path.join(root, 'links');
    await put(folder, framedFiles());
    await put(root, { 'outside.png': 'x' });
    try {
      await symlink(path.join(root, 'outside.png'), path.join(folder, 'images', 'link.png'));
    } catch {
      return; // creating a link is not allowed here (Windows without the right)
    }
    const lines = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    expect(lines).toContain('images/link.png: is not a plain file');
  });

  it('refuses a folder with more files than a style may have', async () => {
    const folder = path.join(root, 'many');
    const files = framedFiles();
    for (let index = 0; index <= STYLE_PACK_LIMITS.entries; index++)
      files[`images/extra-${index}.png`] = 'x';
    await put(folder, files);
    const lines = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    expect(lines.join('\n')).toMatch(/more than \d+ entries|images/);
  });

  it('says so when there is no style.json', async () => {
    const folder = path.join(root, 'empty');
    await put(folder, { 'README.txt': 'x' });
    const lines = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    expect(lines).toContain('style.json: is missing');
  });

  it('answers NOT_FOUND for a path that is not there', async () => {
    await expect(checkStyleTarget(path.join(root, 'nope'))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('checking a look folder', () => {
  const layout = {
    format: STYLE_FOLDER_FORMAT,
    formatVersion: STYLE_FOLDER_FORMAT_VERSION,
    name: 'Mine',
    author: '',
    description: '',
    theme: CLASSIC_THEME,
    elements: { health: { style: 'folder' }, combo: { style: 'builtin:combo.arc' } },
    cards: {},
  };

  function healthFiles(): Record<string, string> {
    const manifest = exampleManifest('health-avatar');
    return { 'styles/health/style.json': JSON.stringify(manifest, null, 2) };
  }

  it('passes a sound look', async () => {
    const folder = path.join(root, 'look');
    await put(folder, { 'layout.json': JSON.stringify(layout), ...healthFiles() });
    const check = await checkStyleTarget(folder);
    expect(check.problems.map(folderProblemText)).toEqual([]);
    expect(check.kind).toBe('look folder');
    expect(check.styles.map((style) => style.where)).toEqual(['styles/health']);
  });

  it('puts the path of the file in front of a problem of a style in it', async () => {
    const folder = path.join(root, 'look');
    const manifest = exampleManifest('health-avatar') as Record<string, unknown>;
    manifest.name = '';
    await put(folder, {
      'layout.json': JSON.stringify(layout),
      'styles/health/style.json': JSON.stringify(manifest),
    });
    const lines = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => line.startsWith('styles/health/style.json: '))).toBe(true);
  });

  it('reports a layout that disagrees with the folders', async () => {
    const folder = path.join(root, 'look');
    const bad = {
      ...layout,
      elements: {
        health: { style: 'folder', options: { nope: 1 } },
        score: { style: 'folder' },
        combo: { style: 'builtin:pp.classic' },
      },
    };
    await put(folder, {
      'layout.json': JSON.stringify(bad),
      ...healthFiles(),
      'styles/stars/style.json': '{}',
      'styles/unknown/style.json': '{}',
    });
    const lines = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    const text = lines.join('\n');
    expect(text).toContain(
      'layout.json: elements.health.options.nope: is not an option of this style',
    );
    expect(text).toContain(
      'layout.json: elements.score.style: says "folder" but there is no styles/score/style.json',
    );
    expect(text).toContain('layout.json: elements.combo.style: builtin:pp.classic is of type pp');
    expect(text).toContain('styles/unknown: has no place in a look folder');
  });

  it('reports every place of layout.json that is wrong in its form', async () => {
    const folder = path.join(root, 'look');
    const bad = {
      ...layout,
      formatVersion: 0,
      name: '',
      elements: {
        bogus: {},
        combo: { style: 'x', box: { x: 0, y: 0, width: 0, height: 5 }, extra: 1 },
      },
      cards: { playerCard: { options: [] }, nonsense: {} },
    };
    await put(folder, { 'layout.json': JSON.stringify(bad) });
    const lines = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    const text = lines.join('\n');
    expect(text).toContain('layout.json: formatVersion: must be 1');
    expect(text).toContain('layout.json: name: must be a text of 1 to 80 characters');
    expect(text).toContain('layout.json: elements.bogus: is not an element type');
    expect(text).toContain(
      'layout.json: elements.combo.style: must be "folder" or the id of a built-in style',
    );
    expect(text).toContain('layout.json: elements.combo.box.width: must be');
    expect(text).toContain('layout.json: cards.nonsense: is not a card');
    expect(lines.length).toBeGreaterThanOrEqual(7);

    await put(folder, { 'layout.json': JSON.stringify({ ...bad, formatVersion: 2 }) });
    const newer = (await checkStyleTarget(folder)).problems.map(folderProblemText);
    expect(newer.filter((line) => line.startsWith('layout.json'))).toEqual([
      'layout.json: formatVersion: This layout needs a newer version of osu-replay-director',
    ]);
  });
});

describe('what a folder of styles may hold', () => {
  it('leaves names that start with a dot out without a word (version control)', async () => {
    const folder = path.join(root, 'versioned');
    await put(folder, framedFiles());
    for (let index = 0; index < 90; index += 1) {
      await put(folder, { [`.git/objects/${index}`]: 'x' });
    }
    await put(folder, { '.gitignore': 'x', 'images/.DS_Store': 'x' });
    const check = await checkStyleTarget(folder);
    expect(check.problems).toEqual([]);
  });

  it('says once, on the file, that a file is too big, and nothing else about it', async () => {
    const folder = path.join(root, 'big');
    await put(folder, framedFiles());
    await put(folder, { 'images/big.png': '' });
    await truncate(path.join(folder, 'images', 'big.png'), 9 * 1024 * 1024);
    const check = await checkStyleTarget(folder);
    const about = check.problems.filter((problem) => problem.file.includes('big.png'));
    expect(about).toHaveLength(1);
    expect(about[0]!.message).toMatch(/is larger than 8388608 bytes/);
    expect(check.problems.some((problem) => /changed while/.test(problem.message))).toBe(false);
  });

  it('holds style.json to 512 KB in version 6 and to 256 KB in a version before it', async () => {
    const { jsonBytes, jsonBytesBefore6 } = STYLE_PACK_LIMITS;
    for (const [formatVersion, most] of [
      [5, jsonBytesBefore6],
      [6, jsonBytes],
    ] as const) {
      const manifest = { ...exampleManifest('combo-pop'), formatVersion };
      const folder = path.join(root, `v${formatVersion}`);
      await put(folder, { 'style.json': paddedStyleJson(manifest, most) });
      expect((await checkStyleTarget(folder)).problems).toEqual([]);
      await put(folder, { 'style.json': paddedStyleJson(manifest, most + 1) });
      expect((await checkStyleTarget(folder)).problems[0]).toEqual({
        file: 'style.json',
        path: null,
        message: `is larger than ${most} bytes`,
      });
    }
  });

  it('refuses a style that is too large before reading its files', async () => {
    const folder = path.join(root, 'huge');
    await put(folder, framedFiles());
    for (let index = 0; index < 20; index += 1) {
      const file = path.join(folder, 'images', `p${index}.png`);
      await put(folder, { [`images/p${index}.png`]: '' });
      await truncate(file, 7 * 1024 * 1024);
    }
    const check = await checkStyleTarget(folder);
    expect(check.problems.map((problem) => problem.message)).toContain(
      'the files are larger than a style pack may be',
    );
    expect(check.problems.some((problem) => /changed while/.test(problem.message))).toBe(false);
  });

  it('names a folder that has no place at the root of a look, and a deep folder as a folder', async () => {
    const folder = path.join(root, 'look-stray');
    await put(folder, { 'style.json': '{}', 'thumnail/style.json': '{}', 'layout.json': '{}' });
    const check = await checkStyleTarget(folder);
    const files = check.problems.map((problem) => problem.file);
    expect(files).toContain('style.json');
    expect(files).toContain('thumnail');
    const deep = path.join(root, 'deep');
    await put(deep, { ...framedFiles(), 'images/a/b/c/d/x.png': 'x' });
    const message = (await checkStyleTarget(deep)).problems
      .map((problem) => problem.message)
      .join('\n');
    expect(message).toMatch(/is a folder; a style has no folders other than images\/ and fonts\//);
  });
});
