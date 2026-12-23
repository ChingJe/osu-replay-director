/**
 * A link to a whole look (a folder with `layout.json`): the same polling, waiting and versions as
 * for one style, on a real look folder made the way `--style-new` makes one. What is checked here
 * is what a look adds: a version holds the draft of each place and the text of `layout.json`, one
 * bad file means no new version, a place whose content did not change keeps its draft, writing a
 * version back and saving only `layout.json` keep the guarantees of the writer, and what the page
 * applied last is kept beside the drafts.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftHashOf } from '@ord/core';
import type { StyleFolderState } from '@ord/core';
import { newFolder, newFolderFromPreset } from '@ord/core/style-commands';
import { BUILTIN_LAYOUT_PRESETS, builtinAsLayoutPreset } from '@ord/core';
import { quietFor, until } from '../../../test-support/timing.ts';
import {
  DraftStore,
  StyleLinkService,
  checkStyleTarget,
  folderProblemText,
  prepareLookFolder,
  writeStyleFolder,
} from '../src/index.ts';
import { AppliedStore } from '../src/style-folders/applied-store.ts';
import { sweepDrafts, UNUSED_KEPT_MS } from '../src/style-folders/draft-sweep.ts';
import { readLayoutPresetArchive } from '../src/layout-presets/archive.ts';
import { FakeLinkClock } from './link-clock.ts';
import { writeStyleFiles, comboManifest } from './style-folder-helpers.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let clock: FakeLinkClock;
let events: StyleFolderState[];
let warnings: string[];
let drafts: DraftStore;
let applied: AppliedStore;
let service: StyleLinkService;

const library = (): string => path.join(root, 'library', 'style-drafts');

function newService(): StyleLinkService {
  return new StyleLinkService({
    drafts,
    applied,
    appVersion: '9.9.9',
    emit: (state) => events.push(state),
    clock,
    warn: (message) => warnings.push(message),
  });
}

beforeEach(async () => {
  root = await makeTempRoot();
  clock = new FakeLinkClock();
  events = [];
  warnings = [];
  drafts = new DraftStore({ folder: library, warn: (message) => warnings.push(message) });
  applied = new AppliedStore({ folder: library, warn: (message) => warnings.push(message) });
  service = newService();
});

afterEach(async () => {
  await service.close();
  await removeTempRoot(root);
});

const folder = (): string => path.join(root, 'mine-look');
const exists = (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    () => false,
  );
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Makes the look folder of a built-in look in `folder()`. */
async function makeLook(name = 'arc'): Promise<void> {
  const made = newFolder(name);
  if ('error' in made) throw new Error(made.error);
  const written = await writeStyleFolder(folder(), { files: made.files, copies: new Map() });
  expect(written.problems.map(folderProblemText)).toEqual([]);
}

async function reach(condition: () => boolean | Promise<boolean>, what: string): Promise<void> {
  await until(
    async () => {
      clock.advance(600);
      return condition();
    },
    { what, intervalMs: 5, timeoutMs: 30_000 },
  );
}

async function link(project: string | null = null): Promise<StyleFolderState> {
  const outcome = await service.open(folder(), 'look');
  if (outcome.status !== 'linked') {
    throw new Error(`Not linked: ${JSON.stringify(outcome)} for ${project}`);
  }
  return outcome.state;
}

const latest = (id: string): StyleFolderState => service.stateOf(id);
const newest = (state: StyleFolderState) => state.versions[state.versions.length - 1]!;

/** The files of the folder with their hashes, the guide and schemas left out. */
async function snapshot(): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const visit = async (directory: string, prefix: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (prefix === '' && ['GUIDE.md', 'VALUES.md', 'schema'].includes(entry.name)) continue;
      if (entry.isDirectory())
        await visit(path.join(directory, entry.name), `${prefix}${entry.name}/`);
      else
        found.set(`${prefix}${entry.name}`, sha(await readFile(path.join(directory, entry.name))));
    }
  };
  await visit(folder(), '');
  return found;
}

/** Edits the `layout.json` of the folder: `change` is given its parsed text. */
async function editLayout(change: (layout: Record<string, unknown>) => void): Promise<void> {
  const file = path.join(folder(), 'layout.json');
  const layout = JSON.parse((await readFile(file, 'utf-8')).replace(/^\uFEFF/, '')) as Record<
    string,
    unknown
  >;
  change(layout);
  await writeFile(file, `${JSON.stringify(layout, null, 2)}\n`);
}

describe('linking a look', () => {
  it('keeps the first version: a draft for each place and the layout as written', async () => {
    await makeLook();
    const state = await link();
    expect(state).toMatchObject({ kind: 'look', type: null, shown: 1, problems: [], omitted: 0 });
    const first = newest(state);
    // Each element, card and the thumbnail the look holds a style of is a place of its own.
    const places = Object.keys(first.styles).sort();
    expect(places).toContain('styles/combo');
    expect(places).toContain('cards/results');
    expect(places).toContain('thumbnail');
    for (const [place, id] of Object.entries(first.styles)) {
      expect(id, place).toMatch(/^draft-[0-9a-f]{16}:/);
      expect(state.families[place]).toEqual([id]);
    }
    const text = await readFile(path.join(folder(), 'layout.json'), 'utf-8');
    expect(state.shownLayout).toBe(text);
    expect(first.layout).toBe(sha(Buffer.from(text)));
    expect(await drafts.hashes()).toHaveLength(places.length);
    // The state holds no path.
    expect(JSON.stringify(state)).not.toContain(root);
  });

  it('refuses a folder of one style where a look is expected, and the other way round, saying what to use', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const one = await service.open(folder(), 'look');
    expect(one).toMatchObject({
      status: 'refused',
      problems: [expect.stringMatching(/one style.*Open style folder.*Style section/)],
    });
    await rm(folder(), { recursive: true });
    await makeLook();
    const whole = await service.open(folder(), 'combo');
    expect(whole).toMatchObject({
      status: 'refused',
      problems: [expect.stringMatching(/whole look.*Open style folder.*Layouts tab/)],
    });
    expect(service.states()).toEqual([]);
    expect(await drafts.hashes()).toEqual([]);
    // A look that is linked is not linked again as a style.
    await link();
    expect(await service.open(folder(), 'combo')).toMatchObject({ status: 'refused' });
  });

  it('refuses a look with a bad file, and lists every problem', async () => {
    await makeLook();
    await writeFile(path.join(folder(), 'styles', 'combo', 'style.json'), '{ not json');
    const refused = await service.open(folder(), 'look');
    const check = await checkStyleTarget(folder());
    expect(refused).toEqual({
      status: 'refused',
      name: 'mine-look',
      problems: check.problems.map(folderProblemText),
      omitted: 0,
    });
    expect(service.states()).toEqual([]);
  });
});

describe('the versions of a look', () => {
  it('makes a version when only layout.json changed, and stores nothing again', async () => {
    await makeLook();
    const first = await link();
    const stored = await drafts.hashes();
    const keeps = vi.spyOn(drafts, 'keep');
    await editLayout((layout) => {
      (layout.theme as Record<string, unknown>).accent = '#ff00aa';
    });
    await reach(() => latest(first.link).versions.length === 2, 'the second version');
    const [before, after] = latest(first.link).versions;
    expect(after!.styles).toEqual(before!.styles);
    expect(after!.layout).not.toBe(before!.layout);
    expect(await drafts.hashes()).toEqual(stored);
    // No style was stored again, not even to find out it was kept already.
    expect(keeps).not.toHaveBeenCalled();
    expect(latest(first.link).shownLayout).toContain('#ff00aa');
    for (const ids of Object.values(latest(first.link).families)) expect(ids).toHaveLength(1);
  });

  it('changes only the draft of the place whose style changed', async () => {
    await makeLook();
    const first = await link();
    const keeps = vi.spyOn(drafts, 'keep');
    const file = path.join(folder(), 'styles', 'pp', 'style.json');
    const manifest = JSON.parse(await readFile(file, 'utf-8')) as Record<string, unknown>;
    manifest.version = '9.0.0';
    await writeFile(file, JSON.stringify(manifest, null, 2));
    await reach(() => latest(first.link).versions.length === 2, 'the second version');
    const [before, after] = latest(first.link).versions;
    const changed = Object.keys(after!.styles).filter(
      (place) => after!.styles[place] !== before!.styles[place],
    );
    expect(changed).toEqual(['styles/pp']);
    expect(after!.layout).toBe(before!.layout);
    // Only the style that changed was stored.
    expect(keeps).toHaveBeenCalledTimes(1);
    expect(await drafts.hashes()).toHaveLength(Object.keys(before!.styles).length + 1);
  });

  it('makes no version while one file of the look is bad, and lists the problem; mending it makes one', async () => {
    await makeLook();
    const first = await link();
    const bad = path.join(folder(), 'cards', 'results', 'style.json');
    const original = await readFile(bad);
    await writeFile(bad, '{ "broken": ');
    // layout.json is good and every other style is too: still no version.
    await editLayout((layout) => {
      (layout.theme as Record<string, unknown>).accent = '#112233';
    });
    await reach(() => latest(first.link).problems.length > 0, 'the problem');
    expect(latest(first.link).versions).toHaveLength(1);
    expect(latest(first.link).problems.join('\n')).toContain('cards/results/style.json');
    const check = await checkStyleTarget(folder());
    expect(latest(first.link).problems).toEqual(check.problems.map(folderProblemText));
    await writeFile(bad, original);
    await reach(() => latest(first.link).problems.length === 0, 'the problem is gone');
    await reach(() => latest(first.link).versions.length === 2, 'the version');
    expect(latest(first.link).shownLayout).toContain('#112233');
  });

  it('makes no version for a layout.json written in two halves', async () => {
    await makeLook();
    const first = await link();
    const file = path.join(folder(), 'layout.json');
    const whole = await readFile(file, 'utf-8');
    await writeFile(file, whole.slice(0, Math.floor(whole.length / 2)));
    await reach(() => latest(first.link).problems.length > 0, 'the problem');
    expect(latest(first.link).versions).toHaveLength(1);
    expect(latest(first.link).problems.join('\n')).toContain('layout.json');
    await writeFile(file, whole);
    await reach(() => latest(first.link).problems.length === 0, 'the problem is gone');
    expect(latest(first.link).versions).toHaveLength(1);
  });

  it('follows a place that is added and one that is taken away', async () => {
    await makeLook();
    const first = await link();
    const places = Object.keys(newest(first).styles);
    // The look gives its stars display up for the built-in one: the folder goes, the entry says so.
    expect(places).toContain('styles/stars');
    await rm(path.join(folder(), 'styles', 'stars'), { recursive: true });
    await editLayout((layout) => {
      const stars = (layout.elements as Record<string, Record<string, unknown>>).stars!;
      stars.style = 'builtin:stars.classic';
    });
    await reach(() => latest(first.link).versions.length === 2, 'the version without the place');
    expect(Object.keys(newest(latest(first.link)).styles)).not.toContain('styles/stars');
    // ... and takes it back.
    const original = newFolder('arc');
    if ('error' in original) throw new Error(original.error);
    await mkdir(path.join(folder(), 'styles', 'stars'), { recursive: true });
    await writeFile(
      path.join(folder(), 'styles', 'stars', 'style.json'),
      original.files.get('styles/stars/style.json')!,
    );
    await editLayout((layout) => {
      delete (layout.elements as Record<string, Record<string, unknown>>).stars!.style;
    });
    await reach(() => latest(first.link).versions.length === 3, 'the version with the place');
    expect(Object.keys(newest(latest(first.link)).styles)).toContain('styles/stars');
    // The family of the place holds the draft of the place as it was, which is the same one.
    expect(latest(first.link).families['styles/stars']).toHaveLength(1);
  });
});

describe('putting a version of a look back', () => {
  it('writes every place and layout.json as the version had them, and leaves the guide alone', async () => {
    await makeLook();
    const first = await link();
    const original = await snapshot();
    await writeFile(path.join(folder(), 'GUIDE.md'), 'my own notes');
    const manifestFile = path.join(folder(), 'styles', 'pp', 'style.json');
    const manifest = JSON.parse(await readFile(manifestFile, 'utf-8')) as Record<string, unknown>;
    manifest.version = '9.0.0';
    await writeFile(manifestFile, JSON.stringify(manifest, null, 2));
    await editLayout((layout) => {
      (layout.theme as Record<string, unknown>).accent = '#445566';
    });
    await reach(() => latest(first.link).versions.length >= 2, 'the new version');
    const answer = await service.useVersion(first.link, 1, false);
    expect(answer.status).toBe('done');
    expect(await snapshot()).toEqual(original);
    expect(await readFile(path.join(folder(), 'GUIDE.md'), 'utf-8')).toBe('my own notes');
    // The version put back is the newest, and the folder read again is that version, not another.
    const state = latest(first.link);
    expect(newest(state).styles).toEqual(state.versions[0]!.styles);
    const count = state.versions.length;
    for (let i = 0; i < 20; i++) clock.advance(700);
    await quietFor(50);
    expect(latest(first.link).versions).toHaveLength(count);
  });

  it('asks first when the folder holds changes that are in no version', async () => {
    await makeLook();
    const first = await link();
    await editLayout((layout) => {
      (layout.theme as Record<string, unknown>).accent = '#abcdef';
    });
    await reach(() => latest(first.link).versions.length === 2, 'the new version');
    // Saved, and broken, after the last version: in no version.
    await writeFile(path.join(folder(), 'layout.json'), '{ "half": ');
    await reach(() => latest(first.link).problems.length > 0, 'the problem');
    const kept = await readFile(path.join(folder(), 'layout.json'), 'utf-8');
    expect(await service.useVersion(first.link, 1, false)).toEqual({ status: 'unsaved' });
    expect(await readFile(path.join(folder(), 'layout.json'), 'utf-8')).toBe(kept);
    expect((await service.useVersion(first.link, 1, true)).status).toBe('done');
    expect(await readFile(path.join(folder(), 'layout.json'), 'utf-8')).not.toBe(kept);
  });

  it('takes a place the version does not have away, file by file, and its folder when it is empty', async () => {
    await makeLook();
    const first = await link();
    await rm(path.join(folder(), 'styles', 'stars'), { recursive: true });
    await editLayout((layout) => {
      const stars = (layout.elements as Record<string, Record<string, unknown>>).stars!;
      stars.style = 'builtin:stars.classic';
    });
    await reach(() => latest(first.link).versions.length === 2, 'the version without the place');
    // Back to the version that has it: the place is written again.
    expect((await service.useVersion(first.link, 1, false)).status).toBe('done');
    expect(await exists(path.join(folder(), 'styles', 'stars', 'style.json'))).toBe(true);
    // Forward to the one that has not: the place goes, its folder with it; a file of the person's
    // in another place stays.
    await writeFile(path.join(folder(), 'styles', 'combo', 'notes.txt'), 'mine');
    expect((await service.useVersion(first.link, 2, true)).status).toBe('done');
    expect(await exists(path.join(folder(), 'styles', 'stars'))).toBe(false);
    expect(await readFile(path.join(folder(), 'styles', 'combo', 'notes.txt'), 'utf-8')).toBe(
      'mine',
    );
  });
});

describe('saving the studio changes into layout.json', () => {
  it('writes layout.json and nothing else, and the new layout is the newest version', async () => {
    await makeLook();
    const first = await link();
    const before = await snapshot();
    const preset = await service.lookPreset(first.link, 'drafts');
    // The studio moved the combo element.
    const track = preset.parts.tracks!.video.find(
      (entry) => 'clips' in entry && entry.id === 'combo',
    )!;
    if (!('clips' in track)) throw new Error('no combo track');
    track.clips[0]!.transform.rect = { x: 100, y: 200, width: 300, height: 120 };
    const answer = await service.saveLayout(first.link, preset, false);
    expect(answer.status).toBe('saved');
    const after = await snapshot();
    const changed = [...after.keys()].filter((name) => after.get(name) !== before.get(name));
    expect(changed).toEqual(['layout.json']);
    const layout = JSON.parse(await readFile(path.join(folder(), 'layout.json'), 'utf-8')) as {
      elements: { combo: { box: unknown } };
      name: string;
    };
    expect(layout.elements.combo.box).toEqual({ x: 100, y: 200, width: 300, height: 120 });
    // The name the folder had is kept (the preset the page sent has any name).
    expect(layout.name).toBe(JSON.parse(first.shownLayout!).name);
    expect((await checkStyleTarget(folder())).problems).toEqual([]);
    const state = latest(first.link);
    expect(state.versions).toHaveLength(2);
    expect(newest(state).styles).toEqual(state.versions[0]!.styles);
    // Read again, the folder is that version: it makes no third.
    for (let i = 0; i < 12; i++) clock.advance(700);
    await quietFor(50);
    expect(latest(first.link).versions).toHaveLength(2);
  });

  it('gives and writes the look of a vertical folder in its shape', async () => {
    await makeLook();
    await editLayout((layout) => {
      layout.shape = 'vertical';
      layout.horizontalPicture = true;
    });
    const first = await link();
    const preset = await service.lookPreset(first.link, 'drafts');
    expect(preset.shape).toBe('vertical');
    expect(preset.parts.tracks!.horizontalPicture).toBe(true);
    delete preset.parts.tracks!.horizontalPicture;
    expect((await service.saveLayout(first.link, preset, false)).status).toBe('saved');
    const layout = JSON.parse(await readFile(path.join(folder(), 'layout.json'), 'utf-8'));
    expect(layout).toMatchObject({ shape: 'vertical' });
    expect(layout).not.toHaveProperty('horizontalPicture');
  });

  it('does not write over layout.json when the folder has changes that are in no version', async () => {
    await makeLook();
    const first = await link();
    const preset = await service.lookPreset(first.link, 'drafts');
    await writeFile(path.join(folder(), 'layout.json'), '{ "someone": "else" }');
    await reach(() => latest(first.link).problems.length > 0, 'the problem');
    expect(await service.saveLayout(first.link, preset, false)).toEqual({ status: 'unsaved' });
    expect(await readFile(path.join(folder(), 'layout.json'), 'utf-8')).toBe(
      '{ "someone": "else" }',
    );
  });
});

describe('what the page applied last', () => {
  const project = 'abcdef123456';

  it('is told, kept with the layout text, and named again by the same folder in the same project', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    expect(first.applied).toBeNull();
    const told = await service.applied(first.link, 1, []);
    expect(told.applied).toMatchObject({ number: 1, sha256: first.versions[0]!.layout });
    expect(told.applied!.layout).toBe(first.shownLayout);
    // A newer version does not change it, and it is kept when the version leaves the list.
    await editLayout((layout) => {
      (layout.theme as Record<string, unknown>).accent = '#00ff00';
    });
    await reach(() => latest(first.link).versions.length === 2, 'the second version');
    expect(latest(first.link).applied!.layout).toBe(first.shownLayout);
    // The record holds no path and is a file beside the drafts.
    const files = await readdir(path.join(library(), 'applied'));
    expect(files).toHaveLength(1);
    const text = await readFile(path.join(library(), 'applied', files[0]!), 'utf-8');
    expect(text).not.toContain(root);
    expect(files[0]).toMatch(new RegExp(`^[0-9a-f]{64}\\.${project}\\.json$`));
    // The program is closed and started again: the same folder in the same project names it.
    await service.close();
    service = newService();
    service.follow(project, false);
    const again = await link(project);
    expect(again.applied).toMatchObject({ number: 1, layout: first.shownLayout });
    // In another project, or with none, it is not.
    await service.close();
    service = newService();
    service.follow('zzzzzzzzzzzz', false);
    expect((await link('zzzzzzzzzzzz')).applied).toBeNull();
  });

  it('is written again when the store could not keep it', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    const real = applied.write.bind(applied);
    let failures = 2;
    vi.spyOn(applied, 'write').mockImplementation(async (...args) => {
      if (failures > 0) {
        failures--;
        return false;
      }
      return real(...args);
    });
    await service.applied(first.link, 1, ['styles/combo']);
    // The disk was full: nothing is kept yet, and the page is told what it asked.
    expect(await applied.names()).toEqual([]);
    await reach(async () => (await applied.names()).length === 1, 'the record written');
    expect(failures).toBe(0);
    const [name] = await applied.names();
    const text = await readFile(path.join(library(), 'applied', name!), 'utf-8');
    expect(JSON.parse(text)).toMatchObject({ number: 1, given: ['styles/combo'] });
  });

  it('is on disk as the last record asked for when an older write is slow', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    const real = applied.write.bind(applied);
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    vi.spyOn(applied, 'write').mockImplementation(async (...args) => {
      // The first write is held up (a slow disk); the second one is not.
      if (calls++ === 0) await gate;
      return real(...args);
    });
    const older = service.applied(first.link, 1, ['styles/combo']);
    await reach(() => calls === 1, 'the first write begun');
    const newer = service.applied(first.link, 1, ['styles/combo', 'styles/pp']);
    // Whatever order the disk would finish in, the second record is written after the first.
    await quietFor(50);
    release();
    await Promise.all([older, newer]);
    const [name] = await applied.names();
    const text = await readFile(path.join(library(), 'applied', name!), 'utf-8');
    expect(JSON.parse(text).given).toEqual(['styles/combo', 'styles/pp']);
  });

  it('is written after a write that rejected', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    const real = applied.write.bind(applied);
    let calls = 0;
    vi.spyOn(applied, 'write').mockImplementation(async (...args) => {
      if (calls++ === 0) throw new Error('the store broke');
      return real(...args);
    });
    await expect(service.applied(first.link, 1, ['styles/combo'])).rejects.toThrow('broke');
    await service.applied(first.link, 1, ['styles/combo', 'styles/pp']);
    const [name] = await applied.names();
    const text = await readFile(path.join(library(), 'applied', name!), 'utf-8');
    expect(JSON.parse(text).given).toEqual(['styles/combo', 'styles/pp']);
  });

  it('is refused for a version that is not listed and for a link of one style', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    await expect(service.applied(first.link, 7, [])).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await service.stop(first.link);
    await rm(folder(), { recursive: true });
    await writeStyleFiles(folder(), comboManifest(1));
    const one = await service.open(folder(), 'combo');
    if (one.status !== 'linked') throw new Error(`not linked: ${JSON.stringify(one)}`);
    await expect(service.applied(one.state.link, 1, [])).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('goes with the project when its file gets an id, and is cleaned when the project is gone', async () => {
    await makeLook();
    service.follow(null, false);
    const first = await link(null);
    await service.applied(first.link, 1, []);
    // A draft project has no record; its file got an id, and the record is made for it.
    expect(await exists(path.join(library(), 'applied'))).toBe(false);
    service.follow(project, true);
    // The record itself: the folder is there earlier, with the temporary file it is made from.
    await until(async () => (await applied.names()).length > 0, {
      what: 'the record',
      intervalMs: 5,
      timeoutMs: 10_000,
    });
    const [name] = await applied.names();
    expect(name).toBeDefined();
    // The project file is not there (the project was deleted): marked, then deleted after a week.
    const projects = path.join(root, 'library', 'projects');
    await mkdir(projects, { recursive: true });
    const options = {
      drafts,
      applied,
      projectFile: (id: string) => path.join(projects, `${id}.json`),
      scanFolders: [projects],
      scanFiles: async () => [],
      warn: () => {},
    };
    const start = Date.now();
    expect(await sweepDrafts({ ...options, now: start })).toMatchObject({
      marked: expect.any(Number),
    });
    expect(await exists(path.join(library(), 'applied', name!))).toBe(true);
    await sweepDrafts({ ...options, now: start + UNUSED_KEPT_MS - 1000 });
    expect(await exists(path.join(library(), 'applied', name!))).toBe(true);
    await sweepDrafts({ ...options, now: start + UNUSED_KEPT_MS + 1000 });
    expect(await exists(path.join(library(), 'applied', name!))).toBe(false);
  });

  it('is kept while the project still names a draft of the folder', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    await service.applied(first.link, 1, []);
    const [name] = await readdir(path.join(library(), 'applied'));
    const projects = path.join(root, 'library', 'projects');
    await mkdir(projects, { recursive: true });
    const id = newest(first).styles['styles/combo']!;
    await writeFile(path.join(projects, `${project}.json`), JSON.stringify({ styleId: id }));
    const options = {
      drafts,
      applied,
      projectFile: (key: string) => path.join(projects, `${key}.json`),
      scanFolders: [projects],
      scanFiles: async () => [],
      warn: () => {},
    };
    const start = Date.now();
    await sweepDrafts({ ...options, now: start });
    await sweepDrafts({ ...options, now: start + 2 * UNUSED_KEPT_MS });
    expect(await exists(path.join(library(), 'applied', name!))).toBe(true);
  });
});

describe('a look as a layout preset', () => {
  it('is a file whose styles are the drafts, and which reads back', async () => {
    await makeLook();
    const first = await link();
    const file = path.join(root, 'out.ordlayout');
    await service.saveVersion(first.link, file);
    const preset = await readLayoutPresetArchive(file, undefined, undefined, () => null);
    const ids = new Set(preset.stylePacks.map((pack) => pack.id));
    for (const id of Object.values(newest(first).styles)) expect(ids.has(id)).toBe(true);
    expect(preset.manifest.appVersion).toBe('9.9.9');
  });

  it('names, in the file made for an install, ids that are not drafts', async () => {
    await makeLook();
    const first = await link();
    const file = await service.offer(first.link);
    const preset = await readLayoutPresetArchive(file, undefined, undefined, () => null);
    expect(preset.stylePacks.length).toBeGreaterThan(5);
    for (const pack of preset.stylePacks) expect(pack.id).not.toMatch(/^draft-/);
    expect(preset.stylePacks.every((pack) => pack.id.startsWith('mine:'))).toBe(true);
  });
});

describe('the drafts a page asks for', () => {
  it('are only the ones it names, and not the ones it has', async () => {
    await makeLook();
    const first = await link();
    const ids = Object.values(newest(first).styles);
    const all = await service.drafts([]);
    expect(all.map((pack) => pack.manifest.id).sort()).toEqual([...ids].sort());
    const some = await service.drafts([ids[0]!], [ids[0]!, ids[1]!, ids[2]!]);
    expect(some.map((pack) => pack.manifest.id).sort()).toEqual([ids[1]!, ids[2]!].sort());
    expect(await service.drafts([], [])).toEqual([]);
  });
});

describe('making a look folder from a layout preset', () => {
  const source = {
    newLook: newFolderFromPreset,
    find: async () => null,
  };

  it('is what --style-new makes for a built-in look', async () => {
    const builtin = BUILTIN_LAYOUT_PRESETS[0]!;
    const prepared = await prepareLookFolder(builtinAsLayoutPreset(builtin), source);
    const made = newFolder(builtin.id);
    if ('error' in made) throw new Error(made.error);
    expect([...prepared.files.entries()]).toEqual([...made.files.entries()]);
    expect(prepared.unheld).toEqual(made.unheld);
    expect(prepared.copies.size).toBe(0);
  });

  it('says what the folder cannot hold before anything is written', async () => {
    const preset = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!);
    preset.parts.cursor = { visible: true } as never;
    const prepared = await prepareLookFolder(preset, source);
    expect(prepared.unheld).toContain('the cursor');
  });
});

describe('a layout.json that begins with a byte order mark', () => {
  const MARK = Buffer.from([0xef, 0xbb, 0xbf]);

  /** Makes the look with a mark in front of its layout.json; answers the bytes as they are. */
  async function markedLook(): Promise<Buffer> {
    await makeLook();
    const file = path.join(folder(), 'layout.json');
    const bytes = Buffer.concat([MARK, await readFile(file)]);
    await writeFile(file, bytes);
    return bytes;
  }

  it('is kept as the text the reader decoded, the hash staying that of the bytes', async () => {
    const bytes = await markedLook();
    const state = await link();
    expect(state.problems).toEqual([]);
    expect(state.shownLayout!.charCodeAt(0)).not.toBe(0xfeff);
    expect(JSON.parse(state.shownLayout!)).toMatchObject({ format: expect.any(String) });
    expect(newest(state).layout).toBe(sha(bytes));
    // Every use of the text works on it: the layout preset, the file saved and the file offered.
    const preset = await service.lookPreset(state.link, 'drafts');
    expect(preset.parts.tracks).toBeDefined();
    const file = path.join(root, 'marked.ordlayout');
    await service.saveVersion(state.link, file);
    expect(
      (await readLayoutPresetArchive(file, undefined, undefined, () => null)).stylePacks.length,
    ).toBeGreaterThan(5);
    expect(await service.offer(state.link)).toMatch(/\.ordlayout$/);
  });

  it('is kept without the mark also when the mark is put in front of a later version', async () => {
    await makeLook();
    const first = await link();
    const file = path.join(folder(), 'layout.json');
    const bytes = Buffer.concat([MARK, await readFile(file), Buffer.from('\n')]);
    await writeFile(file, bytes);
    await reach(() => latest(first.link).versions.length === 2, 'the second version');
    expect(newest(latest(first.link)).layout).toBe(sha(bytes));
    const shown = service.show(first.link, 2);
    expect(shown.shownLayout!.charCodeAt(0)).not.toBe(0xfeff);
    expect(() => JSON.parse(shown.shownLayout!)).not.toThrow();
  });

  it('is written back as the bytes it had, and saving the layout needs no mark', async () => {
    const bytes = await markedLook();
    const first = await link();
    await editLayout((layout) => {
      (layout.theme as Record<string, unknown>).accent = '#0a0b0c';
    });
    await reach(() => latest(first.link).versions.length === 2, 'the second version');
    expect((await service.useVersion(first.link, 1, false)).status).toBe('done');
    expect(await readFile(path.join(folder(), 'layout.json'))).toEqual(bytes);
    const preset = await service.lookPreset(first.link, 'drafts');
    expect((await service.saveLayout(first.link, preset, false)).status).toBe('saved');
    expect(JSON.parse(await readFile(path.join(folder(), 'layout.json'), 'utf-8'))).toMatchObject({
      format: expect.any(String),
    });
  });

  it('is named again after a restart: the record holds the text and the hash of the bytes', async () => {
    const project = 'abcdef123456';
    await markedLook();
    service.follow(project, false);
    const first = await link(project);
    const told = await service.applied(first.link, 1, []);
    expect(told.applied).toMatchObject({ number: 1, sha256: newest(first).layout });
    await service.close();
    service = newService();
    service.follow(project, false);
    const again = await link(project);
    expect(again.applied).toMatchObject({ number: 1, layout: first.shownLayout });
  });
});

describe('what the page applied last, after the program was closed', () => {
  const project = 'abcdef123456';

  it('names the drafts of that version in the family, and the places given, in a later run', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    const oldDrafts = first.versions[0]!.styles;
    await service.applied(first.link, 1, ['styles/combo']);
    // The folder is edited while the program is closed: one of its styles and the layout change.
    await service.close();
    const file = path.join(folder(), 'styles', 'pp', 'style.json');
    const manifest = JSON.parse(await readFile(file, 'utf-8')) as Record<string, unknown>;
    manifest.version = '9.0.0';
    await writeFile(file, JSON.stringify(manifest, null, 2));
    service = newService();
    service.follow(project, false);
    const again = await link(project);
    const now = again.versions.at(-1)!.styles;
    expect(now['styles/pp']).not.toBe(oldDrafts['styles/pp']);
    // Clips drawn in the version of the last run are the link's: both ids are in the family.
    expect(again.families['styles/pp']).toEqual(
      expect.arrayContaining([oldDrafts['styles/pp'], now['styles/pp']]),
    );
    expect(again.families['styles/combo']).toContain(oldDrafts['styles/combo']);
    expect(again.applied).toMatchObject({ styles: oldDrafts, given: ['styles/combo'] });
  });

  it('is told to be of other drafts when only a style changed, though the number and the layout are the same', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    await service.applied(first.link, 1, []);
    const file = path.join(folder(), 'styles', 'pp', 'style.json');
    const drafts = [first.versions[0]!.styles['styles/pp']!];
    for (const version of ['9.0.0', '9.0.1']) {
      await service.close();
      const manifest = JSON.parse(await readFile(file, 'utf-8')) as object;
      await writeFile(file, JSON.stringify({ ...manifest, version }));
      service = newService();
      service.follow(project, false);
      const again = await link(project);
      const shown = again.versions[0]!;
      expect(again.applied).toMatchObject({ number: 1, sha256: shown.layout });
      // What the project was left drawn in.
      expect(again.families['styles/pp']).toContain(drafts.at(-1));
      const told = await service.applied(again.link, 1, []);
      // The page takes a state only when it is newer than the one it has.
      expect(told.revision).toBeGreaterThan(again.revision);
      expect(told.applied!.styles).toEqual(shown.styles);
      drafts.push(shown.styles['styles/pp']!);
    }
    expect(new Set(drafts).size).toBe(3);
  });

  it('only adds to the places given, whatever order the calls come in', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    await service.applied(first.link, 1, ['styles/combo', 'styles/pp']);
    const later = await service.applied(first.link, 1, ['thumbnail']);
    expect(later.applied!.given.sort()).toEqual(['styles/combo', 'styles/pp', 'thumbnail']);
    const [name] = await readdir(path.join(library(), 'applied'));
    const text = await readFile(path.join(library(), 'applied', name!), 'utf-8');
    expect(JSON.parse(text)).toMatchObject({ given: expect.arrayContaining(['thumbnail']) });
  });

  it('takes a version that another shape replaced and that is not listed any more, by its hash', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    const { applied: old } = await service.applied(first.link, 1, []);
    await service.close();
    const file = path.join(folder(), 'layout.json');
    const layout = JSON.parse(await readFile(file, 'utf-8')) as object;
    await writeFile(file, JSON.stringify({ ...layout, shape: 'vertical' }));
    service = newService();
    service.follow(project, false);
    const again = await link(project);
    const { applied: now } = await service.applied(again.link, 1, []);
    expect(now!.sha256).not.toBe(old!.sha256);
    await expect(service.applied(again.link, 1, [], 'f'.repeat(64))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect((await service.applied(again.link, 1, [], old!.sha256)).applied).toEqual(old);
    await service.close();
    service = newService();
    service.follow(project, false);
    const last = await link(project);
    expect(last.applied).toMatchObject(old!);
    expect(last.shownLayout).not.toBe(old!.layout);
  });

  it('takes a record without the styles for none', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    await service.applied(first.link, 1, []);
    const [name] = await readdir(path.join(library(), 'applied'));
    const file = path.join(library(), 'applied', name!);
    const record = JSON.parse(await readFile(file, 'utf-8')) as Record<string, unknown>;
    delete record.styles;
    await writeFile(file, JSON.stringify(record));
    await service.close();
    service = newService();
    service.follow(project, false);
    expect((await link(project)).applied).toBeNull();
  });
});

describe('saving the layout of a look', () => {
  it('writes layout.json alone even when it is the layout of a version that is listed', async () => {
    await makeLook();
    const first = await link();
    const preset = await service.lookPreset(first.link, 'drafts');
    // A picture the person has just saved, which no version has: a whole write with `replace` removes it.
    const extra = path.join(folder(), 'styles', 'combo', 'images', 'extra.png');
    await mkdir(path.dirname(extra), { recursive: true });
    await writeFile(extra, Buffer.from('not really a picture'));
    const before = await snapshot();
    const answer = await service.saveLayout(first.link, preset, true);
    expect(answer.status).toBe('saved');
    expect(await exists(extra)).toBe(true);
    const after = await snapshot();
    const changed = [...after.keys()].filter((name) => after.get(name) !== before.get(name));
    expect(changed.every((name) => name === 'layout.json')).toBe(true);
  });

  it('takes the newest version after what it waits for, not the one it began with', async () => {
    await makeLook();
    const first = await link();
    const preset = await service.lookPreset(first.link, 'drafts');
    const find = drafts.find.bind(drafts);
    let once = true;
    vi.spyOn(drafts, 'find').mockImplementation(async (id) => {
      if (once) {
        once = false;
        // While the preset's styles are looked up, the person renames the look in the folder.
        await editLayout((layout) => {
          layout.name = 'renamed by hand';
        });
        await reach(() => latest(first.link).versions.length === 2, 'the renamed version');
      }
      return find(id);
    });
    expect((await service.saveLayout(first.link, preset, false)).status).toBe('saved');
    const layout = JSON.parse(await readFile(path.join(folder(), 'layout.json'), 'utf-8')) as {
      name: string;
    };
    expect(layout.name).toBe('renamed by hand');
  });

  it('keeps the entry of a style that is a draft of another folder and says so', async () => {
    await makeLook();
    const first = await link();
    const preset = await service.lookPreset(first.link, 'drafts');
    // A draft of some other look's combo, not one this link made.
    const other = path.join(root, 'other-look');
    const made = newFolder('arc');
    if ('error' in made) throw new Error(made.error);
    const manifestName = 'styles/combo/style.json';
    const manifest = JSON.parse(made.files.get(manifestName)!) as Record<string, unknown>;
    manifest.version = '3.1.4';
    made.files.set(manifestName, JSON.stringify(manifest, null, 2));
    await writeStyleFolder(other, { files: made.files, copies: new Map() });
    const outcome = await service.open(other, 'look');
    if (outcome.status !== 'linked') throw new Error('not linked');
    const foreign = newest(outcome.state).styles['styles/combo']!;
    expect(foreign).not.toBe(newest(first).styles['styles/combo']);
    const track = preset.parts.tracks!.video.find(
      (entry) => 'clips' in entry && entry.id === 'combo',
    )!;
    if (!('clips' in track)) throw new Error('no combo track');
    track.clips[0]!.styleId = foreign;
    const answer = await service.saveLayout(first.link, preset, false);
    if (answer.status !== 'saved') throw new Error(answer.status);
    // Told by what it is, not by its id.
    expect(answer.unheld.join('\n')).not.toContain(foreign);
    expect(answer.unheld.join('\n')).toMatch(/not built in|the style of Combo/);
  });
});

describe('what the page applied last, of which version', () => {
  const project = 'abcdef123456';

  it('names the drafts of the version told, not those of the newest', async () => {
    await makeLook();
    service.follow(project, false);
    const first = await link(project);
    const file = path.join(folder(), 'styles', 'pp', 'style.json');
    const manifest = JSON.parse(await readFile(file, 'utf-8')) as Record<string, unknown>;
    manifest.version = '9.0.0';
    await writeFile(file, JSON.stringify(manifest, null, 2));
    await reach(() => latest(first.link).versions.length === 2, 'the second version');
    await service.applied(first.link, 1, []);
    const [name] = await readdir(path.join(library(), 'applied'));
    const record = JSON.parse(await readFile(path.join(library(), 'applied', name!), 'utf-8')) as {
      drafts: string[];
    };
    const hashes = (styles: Record<string, string>): string[] =>
      Object.values(styles)
        .map((id) => draftHashOf(id)!)
        .sort();
    const [one, two] = latest(first.link).versions;
    expect([...record.drafts].sort()).toEqual(hashes(one!.styles));
    expect([...record.drafts].sort()).not.toEqual(hashes(two!.styles));
  });

  it('is written when the library has moved, not while it moves', async () => {
    await makeLook();
    let moving = true;
    await service.close();
    service = new StyleLinkService({
      drafts,
      applied,
      appVersion: '9.9.9',
      emit: (state) => events.push(state),
      clock,
      suspended: () => moving,
      warn: (message) => warnings.push(message),
    });
    service.follow(null, false);
    const first = await link(null);
    await service.applied(first.link, 1, []);
    // The project got its file while the library moves.
    service.follow(project, true);
    for (let i = 0; i < 10; i++) clock.advance(600);
    await quietFor(50);
    expect(await exists(path.join(library(), 'applied'))).toBe(false);
    moving = false;
    await until(
      async () => {
        clock.advance(600);
        return (await applied.names()).length > 0;
      },
      { what: 'the record', intervalMs: 5, timeoutMs: 10_000 },
    );
    expect(await applied.names()).toHaveLength(1);
  });
});
