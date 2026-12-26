import { mkdir, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StyleFolderState } from '@ord/core';
import { until } from '../../../test-support/timing.ts';
import { DraftStore, StyleLinkService, checkStyleTarget, folderProblemText } from '../src/index.ts';
import { RESEND_MS } from '../src/style-folders/links.ts';
import { readStylePackArchive } from '../src/style-packs/archive.ts';
import { FakeLinkClock } from './link-clock.ts';
import { comboManifest, writeFramedFolder, writeStyleFiles } from './style-folder-helpers.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let clock: FakeLinkClock;
let events: StyleFolderState[];
let warnings: string[];
let suspended: boolean;
let drafts: DraftStore;
let service: StyleLinkService;

beforeEach(async () => {
  root = await makeTempRoot();
  clock = new FakeLinkClock();
  events = [];
  warnings = [];
  suspended = false;
  drafts = new DraftStore({
    folder: () => path.join(root, 'library', 'style-drafts'),
    warn: (message) => warnings.push(message),
  });
  service = new StyleLinkService({
    drafts,
    emit: (state) => events.push(state),
    clock,
    suspended: () => suspended,
    warn: (message) => warnings.push(message),
  });
});

afterEach(async () => {
  await service.close();
  await removeTempRoot(root);
});

const folder = (): string => path.join(root, 'mine');
const exists = (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    () => false,
  );

/** Turns the fake clock on, in steps, until `condition` holds. */
async function reach(condition: () => boolean | Promise<boolean>, what: string): Promise<void> {
  await until(
    async () => {
      clock.advance(600);
      return condition();
    },
    { what, intervalMs: 5, timeoutMs: 30_000 },
  );
}

/** Links the folder `folder()` and answers the state. */
async function link(type: 'combo' | null = 'combo'): Promise<StyleFolderState> {
  const outcome = await service.open(folder(), type);
  if (outcome.status !== 'linked') throw new Error(`Not linked: ${outcome.status}`);
  return outcome.state;
}

const latest = (id: string): StyleFolderState => service.stateOf(id);
const newest = (state: StyleFolderState) => state.versions[state.versions.length - 1]!;

/** Whether the symlink can be made here (Windows refuses without the right). */
async function canLink(target: string, place: string): Promise<boolean> {
  try {
    await symlink(target, place, 'dir');
    return true;
  } catch {
    return false;
  }
}

describe('linking a folder', () => {
  it('keeps its first version as a draft and says what the page needs', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const state = await link();
    expect(state).toMatchObject({
      name: 'mine',
      type: 'combo',
      shown: 1,
      problems: [],
      omitted: 0,
    });
    expect(state.link).toMatch(/^[0-9a-f]{32}$/);
    expect(state.versions).toHaveLength(1);
    const id = state.versions[0]!.styles[''] as string;
    expect(id).toMatch(/^draft-[0-9a-f]{16}:combo\.pop$/);
    expect(state.families).toEqual({ '': [id] });
    expect(await drafts.hashes()).toHaveLength(1);
    expect((await service.drafts([])).map((pack) => pack.manifest.id)).toEqual([id]);
    expect(await service.drafts([id])).toEqual([]);
  });

  it('names the folder by its last part and never by a path', async () => {
    await writeStyleFiles(path.join(root, 'deep', 'er', 'my-combo'), comboManifest(1));
    const outcome = await service.open(path.join(root, 'deep', 'er', 'my-combo'), 'combo');
    expect(outcome.status === 'linked' && outcome.state.name).toBe('my-combo');
    expect(JSON.stringify(outcome)).not.toContain(root);
  });

  it('refuses a folder with problems, a whole look and a style of another type, and links none', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    await writeFile(path.join(folder(), 'style.json'), '{ not json');
    const refused = await service.open(folder(), 'combo');
    const check = await checkStyleTarget(folder());
    expect(refused).toEqual({
      status: 'refused',
      name: 'mine',
      problems: check.problems.map(folderProblemText),
      omitted: 0,
    });
    await writeStyleFiles(folder(), comboManifest(1));
    expect(await service.open(folder(), 'pp')).toEqual({
      status: 'wrongType',
      name: 'mine',
      type: 'combo',
    });
    await writeFile(path.join(folder(), 'layout.json'), '{}');
    expect(await service.open(folder(), 'combo')).toMatchObject({
      status: 'refused',
      problems: [expect.stringContaining('whole look')],
    });
    expect(service.states()).toEqual([]);
    expect(await drafts.hashes()).toEqual([]);
  });

  it('lists at most 20 problems and counts the rest', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    for (let i = 0; i < 30; i++) await writeFile(path.join(folder(), `stray-${i}.txt`), 'x');
    const refused = await service.open(folder(), null);
    expect(refused).toMatchObject({ status: 'refused' });
    if (refused.status !== 'refused') return;
    expect(refused.problems).toHaveLength(20);
    expect(refused.omitted).toBe(10);
  });

  it('does not link a folder twice to the same project, but does to another', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow('aaaaaaaaaaaa', false);
    const first = await link();
    const again = await link();
    expect(again.link).toBe(first.link);
    expect(service.states()).toHaveLength(1);
    service.follow('bbbbbbbbbbbb', false);
    const other = await link();
    expect(other.link).not.toBe(first.link);
    // The same style: the same draft, so no second copy is kept.
    expect(other.versions[0]!.styles['']).toBe(first.versions[0]!.styles['']);
    expect(await drafts.hashes()).toHaveLength(1);
  });

  it('is known by its real path: another way to the same folder is the same folder', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const dotted = path.join(folder(), '..', 'mine');
    const second = await service.open(dotted, 'combo');
    expect(second.status === 'linked' && second.state.link).toBe(first.link);
  });
});

describe('keeping up with the folder', () => {
  it('makes a version for each usable save, shows it and sends the whole state', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(first.link).versions.length === 2, 'a second version');
    const state = latest(first.link);
    expect(state.shown).toBe(2);
    expect(state.versions.map((version) => version.number)).toEqual([1, 2]);
    expect(state.families['']).toHaveLength(2);
    // The page was told, each time with a higher revision than before.
    const revisions = events.filter((event) => event.link === first.link).map((e) => e.revision);
    expect(revisions.length).toBeGreaterThan(0);
    expect([...revisions].sort((a, b) => a - b)).toEqual(revisions);
    expect(events[events.length - 1]!.shown).toBe(2);
  });

  it('makes no version for a save that changes nothing but the time', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const before = latest(first.link).revision;
    await writeStyleFiles(folder(), comboManifest(1));
    // Long enough for it to be read twice.
    const quiet = clock.time + 10_000;
    await reach(() => clock.time > quiet, 'ten seconds');
    await until(() => true);
    expect(latest(first.link).versions).toHaveLength(1);
    expect(latest(first.link).revision).toBe(before);
  });

  it('lists what is wrong while the folder cannot be used, keeps the last good version, and clears it when fixed', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await writeFile(path.join(folder(), 'style.json'), '{ "id": ');
    await reach(() => latest(first.link).problems.length > 0, 'the problems');
    const broken = latest(first.link);
    expect(broken.versions).toHaveLength(1);
    expect(broken.shown).toBe(1);
    // The same words `--style-check` uses.
    const check = await checkStyleTarget(folder());
    expect(broken.problems).toEqual(check.problems.map(folderProblemText));
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(first.link).problems.length === 0, 'the problems to go');
    await reach(() => latest(first.link).versions.length === 2, 'the fixed version');
  });

  it('jumps to a new version when an older one was being looked at, and not before', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(first.link).versions.length === 2, 'version 2');
    expect(service.show(first.link, 1).shown).toBe(1);
    // Nothing new: it stays where the person put it.
    const quiet = clock.time + 10_000;
    await reach(() => clock.time > quiet, 'a quiet time');
    expect(latest(first.link).shown).toBe(1);
    await writeStyleFiles(folder(), comboManifest(3));
    await reach(() => latest(first.link).versions.length === 3, 'version 3');
    expect(latest(first.link).shown).toBe(3);
    expect(() => service.show(first.link, 99)).toThrow(/not listed/);
  });

  it('keeps only the latest 20 versions, numbered on', async () => {
    await writeStyleFiles(folder(), comboManifest(0));
    const first = await link();
    for (let n = 1; n <= 22; n++) {
      await writeStyleFiles(folder(), comboManifest(n));
      await reach(() => newest(latest(first.link)).number === n + 1, `version ${n + 1}`);
    }
    const state = latest(first.link);
    expect(state.versions).toHaveLength(20);
    expect(state.versions[0]!.number).toBe(4);
    expect(state.shown).toBe(23);
    // Every id ever made is still the link's.
    expect(state.families['']).toHaveLength(23);
  }, 60_000);

  it('says the folder is not there once it has been gone twice, and goes on when it is back', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const away = path.join(root, 'away');
    await rename(folder(), away);
    await reach(
      () => latest(first.link).problems.includes('The folder is not there any more.'),
      'the folder to be missed',
    );
    expect(latest(first.link).versions).toHaveLength(1);
    await rename(away, folder());
    await reach(() => latest(first.link).problems.length === 0, 'the folder to be found');
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(first.link).versions.length === 2, 'a version after the return');
  });

  it('says when the style is another type now, and makes no version of it', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const other = { ...comboManifest(2), type: 'pp', id: 'example:pp.pop' };
    await writeFile(path.join(folder(), 'style.json'), JSON.stringify(other));
    await reach(() => latest(first.link).problems.length > 0, 'a note');
    const [note] = latest(first.link).problems;
    expect(note).toMatch(/combo/);
    expect(latest(first.link).versions).toHaveLength(1);
  });

  it('sends the state again every few seconds while it is watched', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const before = events.length;
    await reach(() => events.length >= before + 2, 'the state sent again');
    const again = events[events.length - 1]!;
    expect(again.link).toBe(first.link);
    expect(again.revision).toBe(latest(first.link).revision);
    expect(RESEND_MS).toBeGreaterThan(0);
  });

  it('keeps nothing in the library while it is being moved, and goes on afterwards', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    suspended = true;
    await writeStyleFiles(folder(), comboManifest(2));
    const later = clock.time + 20_000;
    await reach(() => clock.time > later, 'twenty seconds');
    await until(() => true);
    expect(latest(first.link).versions).toHaveLength(1);
    expect(await drafts.hashes()).toHaveLength(1);
    suspended = false;
    await reach(() => latest(first.link).versions.length === 2, 'the version after the move');
  });

  it('retries a version that could not be kept, and lists why meanwhile', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    // A file where the drafts' folder's scratch would go makes every keep fail.
    const place = path.join(root, 'library', 'style-drafts');
    await rename(place, `${place}.aside`);
    await writeFile(place, 'in the way');
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(first.link).problems.length > 0, 'the failure to be listed');
    expect(latest(first.link).versions).toHaveLength(1);
    await rm(place);
    await rename(`${place}.aside`, place);
    await reach(() => latest(first.link).versions.length === 2, 'the retry');
    expect(latest(first.link).problems).toEqual([]);
  });
});

describe('what a link never does with links in the folder', () => {
  it('does not follow a link to a file or a folder inside it', async (context) => {
    await writeFramedFolder(folder());
    const outside = path.join(root, 'outside');
    await mkdir(outside);
    await writeFile(path.join(outside, 'x.png'), 'x');
    if (!(await canLink(outside, path.join(folder(), 'images2')))) {
      context.skip('needs the right to make a link');
    }
    const refused = await service.open(folder(), null);
    expect(refused).toMatchObject({ status: 'refused' });
    if (refused.status !== 'refused') return;
    expect(refused.problems.join('\n')).toMatch(/images2/);
  });

  it('is not the same folder when the folder itself became a link', async (context) => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const other = path.join(root, 'other');
    await writeStyleFiles(other, comboManifest(1));
    await rename(folder(), path.join(root, 'moved'));
    if (!(await canLink(other, folder()))) context.skip('needs the right to make a link');
    await reach(
      () => latest(first.link).problems.includes('The folder is not there any more.'),
      'the link to be taken for a missing folder',
    );
  });
});

describe('the projects a link belongs to', () => {
  it('watches only the links of the project that is open, and keeps the others', async () => {
    const a = path.join(root, 'a');
    const b = path.join(root, 'b');
    await writeStyleFiles(a, comboManifest(1));
    await writeStyleFiles(b, comboManifest(5));
    service.follow('aaaaaaaaaaaa', false);
    const linkA = await service.open(a, 'combo');
    service.follow('bbbbbbbbbbbb', false);
    const linkB = await service.open(b, 'combo');
    if (linkA.status !== 'linked' || linkB.status !== 'linked') throw new Error('not linked');
    expect(service.states().map((state) => state.link)).toEqual([linkB.state.link]);
    // The folder of the project that is not open changes: nothing is read for it.
    await writeStyleFiles(a, comboManifest(2));
    const later = clock.time + 20_000;
    await reach(() => clock.time > later, 'twenty seconds');
    await until(() => true);
    expect(service.stateOf(linkA.state.link).versions).toHaveLength(1);
    // Back in the project: its folder is read at once, and the version is there.
    const states = service.follow('aaaaaaaaaaaa', false);
    expect(states.map((state) => state.link)).toEqual([linkA.state.link]);
    await reach(() => service.stateOf(linkA.state.link).versions.length === 2, 'the change');
    expect(service.stateOf(linkB.state.link).versions).toHaveLength(1);
  });

  it('ends the links of a project that has no file when the page leaves it, and carries them to a file', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow(null, false);
    const draft = await link();
    // The project got a file: the links go with it.
    expect(service.follow('cccccccccccc', true).map((state) => state.link)).toEqual([draft.link]);
    service.follow(null, false);
    expect(service.stateOf(draft.link).versions).toHaveLength(1);
    service.follow('cccccccccccc', false);
    // An unsaved project's links are gone with it.
    await writeStyleFiles(path.join(root, 'two'), comboManifest(3));
    service.follow(null, false);
    const other = await service.open(path.join(root, 'two'), 'combo');
    if (other.status !== 'linked') throw new Error('not linked');
    service.follow('dddddddddddd', false);
    expect(() => service.stateOf(other.state.link)).toThrow(/not being watched/);
  });

  it('forgets every link when the library is another one', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await service.endAll();
    expect(() => service.stateOf(first.link)).toThrow();
    expect(service.states()).toEqual([]);
  });

  it('keeps links apart: what one folder does changes no other link', async () => {
    const a = path.join(root, 'a');
    const b = path.join(root, 'b');
    await writeStyleFiles(a, comboManifest(1));
    await writeStyleFiles(b, comboManifest(1));
    service.follow('aaaaaaaaaaaa', false);
    const linkA = await service.open(a, 'combo');
    const linkB = await service.open(b, 'combo');
    if (linkA.status !== 'linked' || linkB.status !== 'linked') throw new Error('not linked');
    expect(linkA.state.versions[0]!.styles['']).not.toBe(linkB.state.versions[0]!.styles['']);
    await writeStyleFiles(a, comboManifest(2));
    await reach(() => service.stateOf(linkA.state.link).versions.length === 2, 'a change in a');
    const quiet = clock.time + 10_000;
    await reach(() => clock.time > quiet, 'a quiet time');
    const stateB = service.stateOf(linkB.state.link);
    expect(stateB.versions).toHaveLength(1);
    expect(stateB.revision).toBe(linkB.state.revision);
    expect(stateB.families['']).toEqual([linkB.state.versions[0]!.styles['']]);
  });
});

describe('putting a version back into the folder', () => {
  /** The files of the folder by name, with their bytes. */
  async function snapshot(): Promise<Record<string, string>> {
    const found: Record<string, string> = {};
    const visit = async (directory: string, prefix: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const name = `${prefix}${entry.name}`;
        if (entry.isDirectory()) await visit(path.join(directory, entry.name), `${name}/`);
        else found[name] = (await readFile(path.join(directory, entry.name))).toString('base64');
      }
    };
    await visit(folder(), '');
    return found;
  }

  it('writes the very files of that version, makes it the newest, and makes no version of what it wrote', async () => {
    await writeFramedFolder(folder());
    const first = await link(null);
    const original = await snapshot();
    // A second version with another picture, and a guide the person keeps.
    await writeFramedFolder(folder(), { version: '1.0.2', side: 16 });
    await writeFile(path.join(folder(), 'GUIDE.md'), 'my own guide');
    await reach(() => latest(first.link).versions.length === 2, 'version 2');
    const answer = await service.useVersion(first.link, 1, false);
    expect(answer.status).toBe('done');
    const state = latest(first.link);
    expect(state.versions).toHaveLength(3);
    expect(newest(state).styles['']).toBe(state.versions[0]!.styles['']);
    expect(state.shown).toBe(3);
    const after = await snapshot();
    expect(after['GUIDE.md']).toBe(Buffer.from('my own guide').toString('base64'));
    delete after['GUIDE.md'];
    expect(after).toEqual(original);
    // Polling goes on, and finds the version it wrote: no fourth version.
    const quiet = clock.time + 15_000;
    await reach(() => clock.time > quiet, 'a quiet time');
    await until(() => true);
    expect(latest(first.link).versions).toHaveLength(3);
    expect(latest(first.link).problems).toEqual([]);
  });

  it('asks first when the folder holds changes that are in no version, and writes when told to replace', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(first.link).versions.length === 2, 'version 2');
    await writeFile(path.join(folder(), 'style.json'), '{ "broken": ');
    const before = await snapshot();
    expect(await service.useVersion(first.link, 1, false)).toEqual({ status: 'unsaved' });
    expect(await snapshot()).toEqual(before);
    expect(latest(first.link).versions).toHaveLength(2);
    expect((await service.useVersion(first.link, 1, true)).status).toBe('done');
    const text = await readFile(path.join(folder(), 'style.json'), 'utf-8');
    expect(JSON.parse(text).version).toBe('1.0.1');
    // The broken file is thrown away: the errors go, the newest version is the one put back.
    await reach(() => latest(first.link).problems.length === 0, 'the errors to go');
    expect(newest(latest(first.link)).number).toBe(3);
  });

  it('makes no version, and clears the errors, when the version put back is the newest one', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await writeFile(path.join(folder(), 'style.json'), '{ "broken": ');
    await reach(() => latest(first.link).problems.length > 0, 'the errors');
    expect((await service.useVersion(first.link, 1, true)).status).toBe('done');
    expect(latest(first.link).versions).toHaveLength(1);
    expect(latest(first.link).problems).toEqual([]);
    expect(JSON.parse(await readFile(path.join(folder(), 'style.json'), 'utf-8')).version).toBe(
      '1.0.1',
    );
  });

  it('refuses a number that is not listed, and a link that is not being watched', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await expect(service.useVersion(first.link, 9, true)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    service.follow('eeeeeeeeeeee', false);
    await expect(service.useVersion(first.link, 1, true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses to write through an images that is a link, and says which', async (context) => {
    await writeFramedFolder(folder());
    const first = await link(null);
    const outside = path.join(root, 'outside');
    await mkdir(outside);
    await writeFramedFolder(folder(), { version: '1.0.2' });
    await reach(() => latest(first.link).versions.length === 2, 'version 2');
    await rm(path.join(folder(), 'images'), { recursive: true });
    if (!(await canLink(outside, path.join(folder(), 'images')))) {
      context.skip('needs the right to make a link');
    }
    await expect(service.useVersion(first.link, 1, true)).rejects.toMatchObject({
      code: 'WRITE_FAILED',
      message: expect.stringContaining('images'),
    });
    // Nothing was written outside the folder, and the versions are as they were.
    expect(await readdir(outside)).toEqual([]);
    expect(latest(first.link).versions).toHaveLength(2);
  });
});

describe('the file made of a version', () => {
  it('saves the shown version as a pack with its own id and text, and offers one for install', async () => {
    await writeFramedFolder(folder());
    const first = await link(null);
    const file = path.join(root, 'saved.ordstyle');
    await service.saveVersion(first.link, file);
    const read = await readStylePackArchive(file, null);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.pack.manifest.id).toBe('example:score.framed');
    expect(read.fileNames.sort()).toEqual([
      'fonts/headline.woff2',
      'images/frame.png',
      'style.json',
    ]);
    // The text is the folder's own, not the draft's.
    expect(read.pack.manifest.id).toBe('example:score.framed');
    const offered = await service.offer(first.link);
    expect(path.basename(offered)).toBe('mine.ordstyle');
    const reread = await readStylePackArchive(offered, null);
    expect(reread.ok && reread.sha256).toBe(read.sha256);
    // The file made for the install goes when the link does.
    await service.stop(first.link);
    expect(await exists(offered)).toBe(false);
    expect(() => service.stateOf(first.link)).toThrow();
  });

  it('saves the version shown, not the newest, and is not changed by a later save', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(first.link).versions.length === 2, 'version 2');
    service.show(first.link, 1);
    const file = path.join(root, 'v1.ordstyle');
    await service.saveVersion(first.link, file);
    const read = await readStylePackArchive(file, null);
    expect(read.ok && read.pack.manifest.version).toBe('1.0.1');
  });
});
