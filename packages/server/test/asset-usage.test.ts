import { mkdir, readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  TINY_PNG,
  TINY_PNG_SHA256,
  layoutPresetWithAsset,
  sampleLayoutPreset,
} from '../../../test-support/layout-presets.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { assetUsage } from '../src/assets/asset-usage.ts';
import type { AssetUsageSources } from '../src/assets/asset-usage.ts';
import { LayoutPresetService } from '../src/layout-presets/service.ts';
import { ProjectService } from '../src/projects/service.ts';
import { makeTempRoot, removeTempRoot, testStylePacks } from './helpers.ts';

let root: string;
let jobs: string[][];

const HASH = TINY_PNG_SHA256;
const OTHER = 'e'.repeat(64);
const META = {
  name: 'Cut',
  plays: [{ kind: 'replay' as const, hash: 'a'.repeat(32) }],
  title: 'Song [Hard]',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};

beforeEach(async () => {
  root = await makeTempRoot();
  jobs = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function sources() {
  const assets = new AssetLibrary({
    folder: () => path.join(root, 'assets'),
    inUse: async () => [],
  });
  const projects = new ProjectService({
    assets,
    websitePictures: {} as never,
    library: {} as never,
    resolveFile: async () => null,
    appVersion: '0.0.0-test',
    libraryDir: () => root,
    onChange: () => {},
    warn: () => {},
  });
  const layoutPresets = new LayoutPresetService({
    stylePacks: testStylePacks(root),
    assets,
    libraryDir: () => root,
    skins: async () => [],
    ffmpegReady: async () => false,
    onChange: () => {},
    warn: () => {},
  });
  const file = path.join(root, 'logo.png');
  await writeFile(file, TINY_PNG);
  await assets.addFile(file, ['png']);
  const read: AssetUsageSources = {
    projects: () => projects.fileUses(),
    layoutPresets: () => layoutPresets.fileUses(),
    unreadable: async () => [
      ...(await projects.unreadableUses()),
      ...(await layoutPresets.unreadableUses()),
    ],
    queuedJobs: () => jobs,
    places: (kind, id, hashes) =>
      kind === 'project' ? projects.placesOf(id, hashes) : layoutPresets.placesOf(id, hashes),
  };
  return { projects, layoutPresets, read };
}

describe('assetUsage', () => {
  it('names the projects whose files hold the hash, the most recently changed first', async () => {
    const { projects, read } = await sources();
    await projects.save('aaaaaaaaaaaa', { ...META, name: 'Old' }, { media: [HASH] }, true);
    // File times are too coarse to tell two quick saves apart, so the first one is made older.
    const saved = (await readdir(root, { recursive: true })).find((name) =>
      name.endsWith('aaaaaaaaaaaa.json'),
    );
    const past = new Date(Date.now() - 60_000);
    await utimes(path.join(root, saved ?? 'missing'), past, past);
    await projects.save('bbbbbbbbbbbb', { ...META, name: 'New' }, { layout: { file: HASH } }, true);
    await projects.save('cccccccccccc', { ...META, name: 'Without' }, { layout: {} }, true);
    const [usage] = await assetUsage(read, [HASH]);
    expect(usage).toEqual({
      sha256: HASH,
      projects: [
        { id: 'bbbbbbbbbbbb', name: 'New', title: 'Song [Hard]' },
        { id: 'aaaaaaaaaaaa', name: 'Old', title: 'Song [Hard]' },
      ],
      layoutPresets: [],
      queuedJobs: 0,
      unreadable: 0,
    });
  });

  it('names the layout presets that pack or name the file', async () => {
    const { layoutPresets, read } = await sources();
    await layoutPresets.save(null, layoutPresetWithAsset());
    await layoutPresets.save(null, sampleLayoutPreset('Plain'));
    const [usage] = await assetUsage(read, [HASH]);
    expect(usage!.layoutPresets.map((preset) => preset.name)).toEqual(['Look with a logo']);
    expect(usage!.projects).toEqual([]);
  });

  it('tells where in each project the file is used only when asked to', async () => {
    const { projects, read } = await sources();
    await projects.save(
      'aaaaaaaaaaaa',
      { ...META, name: 'Cut' },
      { layout: { elements: [{ name: 'My logo', source: { sha256: HASH } }] } },
      true,
    );
    await projects.save('bbbbbbbbbbbb', { ...META, name: 'Plain' }, { media: [HASH] }, true);
    const [without] = await assetUsage(read, [HASH]);
    expect(without!.projects.every((project) => !('places' in project))).toBe(true);
    const [asked] = await assetUsage(read, [HASH], true);
    const places = Object.fromEntries(
      asked!.projects.map((project) => [project.name, project.places]),
    );
    expect(places).toEqual({ Cut: ['My logo'], Plain: ['The project'] });
  });

  it('tells where in a layout preset the file is used', async () => {
    const { layoutPresets, read } = await sources();
    await layoutPresets.save(null, layoutPresetWithAsset());
    const [usage] = await assetUsage(read, [HASH], true);
    expect(usage!.layoutPresets).toHaveLength(1);
    expect(usage!.layoutPresets[0]!.places!.length).toBeGreaterThan(0);
  });

  it('counts the unfinished jobs of the queue that list the file', async () => {
    const { read } = await sources();
    jobs = [[HASH, OTHER], [OTHER], [HASH]];
    const usage = await assetUsage(read, [HASH, OTHER]);
    expect(usage.map((entry) => entry.queuedJobs)).toEqual([2, 2]);
  });

  it('answers each file asked for, in order, empty for one nothing names', async () => {
    const { read } = await sources();
    expect(await assetUsage(read, [OTHER, HASH])).toEqual([
      { sha256: OTHER, projects: [], layoutPresets: [], queuedJobs: 0, unreadable: 0 },
      { sha256: HASH, projects: [], layoutPresets: [], queuedJobs: 0, unreadable: 0 },
    ]);
    expect(await assetUsage(read, [])).toEqual([]);
  });

  it('with null answers for every file something names, and none for the others', async () => {
    const { projects, layoutPresets, read } = await sources();
    expect(await assetUsage(read, null)).toEqual([]);
    await projects.save('aaaaaaaaaaaa', META, { media: [HASH] }, true);
    await layoutPresets.save(null, layoutPresetWithAsset());
    jobs = [[OTHER]];
    const all = await assetUsage(read, null);
    expect(all.map((entry) => entry.sha256).sort()).toEqual([HASH, OTHER].sort());
    expect(all.find((entry) => entry.sha256 === OTHER)).toMatchObject({
      queuedJobs: 1,
      projects: [],
    });
    expect(all.find((entry) => entry.sha256 === HASH)).toMatchObject({
      projects: [{ id: 'aaaaaaaaaaaa' }],
      layoutPresets: [{ name: 'Look with a logo' }],
    });
  });

  it('leaves out a project file that cannot be read as a project', async () => {
    const { projects, read } = await sources();
    await projects.save('aaaaaaaaaaaa', META, { media: [HASH] }, true);
    await writeFile(path.join(root, 'projects', 'bbbbbbbbbbbb.json'), `{"x":"${HASH}"}\n`);
    const [usage] = await assetUsage(read, [HASH]);
    expect(usage!.projects.map((project) => project.id)).toEqual(['aaaaaaaaaaaa']);
  });

  it('counts the files that cannot be read as a project or layout preset but name the file', async () => {
    const { projects, layoutPresets, read } = await sources();
    await projects.save('aaaaaaaaaaaa', META, { media: [HASH] }, true);
    // A project whose header is damaged, and a layout preset file this version cannot read.
    await writeFile(path.join(root, 'projects', 'bbbbbbbbbbbb.json'), `{"x":"${HASH}"}\n`);
    await mkdir(path.join(root, 'layout-presets'), { recursive: true });
    await writeFile(path.join(root, 'layout-presets', 'broken.json'), `not json ${HASH}`);
    await writeFile(path.join(root, 'projects', 'cccccccccccc.json'), '{"x":"nothing"}\n');
    await layoutPresets.list();
    const [usage] = await assetUsage(read, [HASH]);
    expect(usage!.projects.map((project) => project.id)).toEqual(['aaaaaaaaaaaa']);
    expect(usage!.unreadable).toBe(2);
    const [other] = await assetUsage(read, [OTHER]);
    expect(other!.unreadable).toBe(0);
  });

  it('tells a link by the copies that name the library’s own copy of it', async () => {
    const { read } = await sources();
    const link = `link-${'c'.repeat(32)}`;
    const copy = (name: string) => [{ name, keys: new Set([OTHER]) }];
    const [usage] = await assetUsage(
      {
        ...read,
        alsoNamed: async (key) => (key === link ? [OTHER] : []),
        keptJobs: async () => [{ hashes: [OTHER], copy: 'q.damaged' }],
        copies: async () => ({
          projects: copy('p.damaged'),
          layoutPresets: copy('l.v1-backup'),
          settings: copy('s.damaged'),
        }),
      },
      [link],
    );
    expect(usage).toMatchObject({
      keptJobs: 1,
      keptIn: {
        exports: ['q.damaged'],
        projects: ['p.damaged'],
        layoutPresets: ['l.v1-backup'],
        settings: ['s.damaged'],
      },
    });
  });

  it('reads each project and layout preset once for all the files asked for', async () => {
    const { projects, layoutPresets, read } = await sources();
    await projects.save('aaaaaaaaaaaa', { ...META, name: 'One' }, { media: [HASH, OTHER] }, true);
    await projects.save('bbbbbbbbbbbb', { ...META, name: 'Two' }, { media: [OTHER] }, true);
    await layoutPresets.save(null, layoutPresetWithAsset());
    const asked: string[] = [];
    const counting: AssetUsageSources = {
      ...read,
      places: (kind, id, hashes) => {
        asked.push(`${kind}:${id}`);
        return read.places(kind, id, hashes);
      },
    };
    const usage = await assetUsage(counting, [HASH, OTHER], true);
    expect(asked.filter((entry) => entry === 'project:aaaaaaaaaaaa')).toHaveLength(1);
    expect(asked.filter((entry) => entry === 'project:bbbbbbbbbbbb')).toHaveLength(1);
    expect(usage[0]!.projects.map((project) => project.places)).toEqual([['The project']]);
    expect(usage[1]!.projects.map((project) => project.places)).toEqual([
      ['The project'],
      ['The project'],
    ]);
  });

  it('counts a use of the library copy of a linked file as a use of the link', async () => {
    const { projects, read } = await sources();
    const key = `link-${'a'.repeat(32)}`;
    await projects.save('aaaaaaaaaaaa', META, { media: [OTHER] }, true);
    const withCopy: AssetUsageSources = {
      ...read,
      alsoNamed: async (asked) => (asked === key ? [OTHER] : []),
    };
    const [usage] = await assetUsage(withCopy, [key], true);
    expect(usage!.projects).toEqual([
      { id: 'aaaaaaaaaaaa', name: 'Cut', title: 'Song [Hard]', places: ['The project'] },
    ]);
    expect((await assetUsage(read, [key]))[0]!.projects).toEqual([]);
  });
});

describe('placesOf', () => {
  it('tells, for several files at once, where each is used in a project and a layout preset', async () => {
    const { projects, layoutPresets } = await sources();
    await projects.save(
      'aaaaaaaaaaaa',
      META,
      { layout: { elements: [{ name: 'My logo', source: { sha256: HASH } }] }, media: [OTHER] },
      true,
    );
    const places = await projects.placesOf('aaaaaaaaaaaa', [HASH, OTHER, 'f'.repeat(64)]);
    expect(places.get(HASH)).toEqual(['My logo']);
    expect(places.get(OTHER)).toEqual(['The project']);
    expect(places.get('f'.repeat(64))).toEqual([]);
    const stored = await layoutPresets.save(null, layoutPresetWithAsset());
    const inPreset = await layoutPresets.placesOf(stored.id, [HASH, OTHER]);
    expect(inPreset.get(HASH)!.length).toBeGreaterThan(0);
    expect(inPreset.get(OTHER)).toEqual([]);
    expect([...(await layoutPresets.placesOf('gone', [HASH])).entries()]).toEqual([[HASH, []]]);
  });
});
