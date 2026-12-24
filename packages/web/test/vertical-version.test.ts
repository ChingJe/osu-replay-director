/** Making a vertical version of a play and going between the shapes: what the files hold. Real files. */
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { ApiErrorCode } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, elementClipsOf } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import { projectFolder } from '../../../test-support/project-folder.ts';
import {
  createProjectNow,
  flushProjects,
  settleProjects,
  writeStatusOf,
} from '../src/project/project-files.ts';
import { IpcCallError } from '../src/ipc.ts';
import { LaterEdit } from '../src/project/later-edit.ts';
import { VerticalFitter } from '../src/layout-presets/vertical-fitter.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { describeError } from '../src/messages.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import type { VerticalStart } from '../src/studio/versions/file-host.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { verticalStart } from '../src/studio/versions/vertical-start.ts';
import { FACTS, LOAD_LOOK, editContext } from './project-fixtures.ts';
import { ID_A, META, PLAY } from './project-files-fake.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

let folder: string;
let fileOf: (id: string) => string;
let before: (channel: string) => Promise<ApiErrorCode | null>;
let host: ProjectHost;

/** A start whose reading of the skins waits for `gate`. */
function usual(gate: Promise<void> = Promise.resolve()): VerticalStart {
  const load = () => Promise.reject(new Error('no skin'));
  const start = verticalStart(
    {
      fitter: new VerticalFitter(new SkinBoxes(load), currentStyles),
      listSkins: async () => [],
      prefs: () => DEFAULT_PREFS,
      context: () => editContext(),
    },
    null,
  );
  return { ...start, prepare: (project) => gate.then(() => start.prepare(project)) };
}

async function open(id?: string): Promise<ProjectHost> {
  const made = new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
  await made.ready();
  made.attach(FACTS, context, LOAD_LOOK);
  return made;
}
/** The play open with a saved horizontal version, as it was left. */
async function openSaved(): Promise<{ bytes: string; time: number }> {
  await createProjectNow(ID_A, META, host.state!.committed);
  host.dispose();
  host = await open();
  expect(host.id).toBe(ID_A);
  return ofA();
}
const ofA = async () => ({
  bytes: await readFile(fileOf(ID_A), 'utf8'),
  time: (await stat(fileOf(ID_A))).mtimeMs,
});
interface Listed {
  id: string;
  name: string;
  shape: string;
}
async function files(): Promise<Listed[]> {
  const names = await readdir(path.dirname(fileOf(ID_A))).catch(() => [] as string[]);
  const read = await Promise.all(
    names.map(async (name) => {
      // Any other file is something half made or set aside.
      expect(name).toMatch(/^[0-9a-z]{12}\.json$/);
      const text = await readFile(path.join(path.dirname(fileOf(ID_A)), name), 'utf8');
      const { id, meta, project } = JSON.parse(text) as {
        id: string;
        meta: { name: string };
        project: { timeline: { shape?: string } };
      };
      return { id, name: meta.name, shape: project.timeline.shape ?? 'horizontal' };
    }),
  );
  return read.sort((a, b) => (a.name < b.name ? -1 : 1));
}
const verticals = async () => (await files()).filter(({ shape }) => shape === 'vertical');
const edit = (layoutPresetId: string): void => {
  expect(host.state!.commit({ layoutPresetId }, 'Edit').ok).toBe(true);
};
const addText = (): void => {
  expect(host.state!.edit({ op: 'addElement', type: 'text', at: 1000 }).ok).toBe(true);
};
const textsShown = (): number =>
  elementClipsOf(host.state!.committed.timeline).filter(({ type }) => type === 'text').length;
function gate(): { opened: Promise<void>; open: () => void } {
  let release!: () => void;
  const opened = new Promise<void>((resolve) => (release = resolve));
  return { opened, open: release };
}

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-vertical-'));
  before = async () => null;
  const projects = projectFolder(path.join(folder, 'projects'), (channel) => before(channel));
  fileOf = projects.fileOf;
  vi.stubGlobal('window', { ord: projects.ord, addEventListener: () => {} });
  host = await open();
});
afterEach(async () => {
  before = async () => null;
  host.dispose();
  await flushProjects();
  vi.unstubAllGlobals();
  await rm(folder, { recursive: true, force: true });
});

describe('making a vertical version', () => {
  it('goes on in a new file, and leaves the horizontal one byte for byte as it was', async () => {
    const was = await openSaved();
    expect(await host.file.createVertical(usual())).toMatchObject({
      name: 'Song (Vertical)',
      created: true,
      opened: true,
    });
    expect([host.name, host.shape]).toEqual(['Song (Vertical)', 'vertical']);
    expect(await verticals()).toEqual([
      { id: host.id, name: 'Song (Vertical)', shape: 'vertical' },
    ]);
    edit('vertical only');
    await flushProjects();
    expect(await ofA()).toEqual(was);
    expect(host.state!.undoLabel).toBe('Edit');
  });

  it('writes what was changed in the horizontal one first, and takes it along', async () => {
    await openSaved();
    edit('changed');
    addText();
    await host.file.createVertical(usual());
    expect(textsShown()).toBe(1);
    expect((await ofA()).bytes).toContain('"layoutPresetId":"changed"');
  });

  it('keeps no file of a draft that was not changed, and one of a draft that was', async () => {
    await host.file.createVertical(usual());
    expect((await files()).map(({ name }) => name)).toEqual(['Song (Vertical)']);
    host.dispose();
    await rm(path.join(folder, 'projects'), { recursive: true });
    host = await open();
    edit('changed');
    await host.file.createVertical(usual());
    expect((await files()).map(({ name, shape }) => [name, shape])).toEqual([
      ['Song', 'horizontal'],
      ['Song (Vertical)', 'vertical'],
    ]);
  });

  it('makes nothing when the edits of the horizontal one cannot be written', async () => {
    const was = await openSaved();
    edit('changed');
    before = async (channel) => (channel === 'projects.save' ? 'WRITE_FAILED' : null);
    await expect(host.file.createVertical(usual())).rejects.toThrow('Not saved');
    expect(host.id).toBe(ID_A);
    before = async () => null;
    expect(await verticals()).toEqual([]);
    expect(await ofA()).toEqual(was);
    await flushProjects();
    expect((await ofA()).bytes).toContain('"changed"');
  });

  it.each(['WRITE_FAILED', 'NO_SPACE'] as const)(
    'leaves the horizontal one open and no file when the new one is refused (%s)',
    async (code) => {
      const was = await openSaved();
      before = async (channel) => (channel === 'projects.save' ? code : null);
      await expect(host.file.createVertical(usual())).rejects.toThrow('Refused');
      expect([host.id, host.shape]).toEqual([ID_A, 'horizontal']);
      expect((await files()).map(({ id }) => id)).toEqual([ID_A]);
      expect(await ofA()).toEqual(was);
      before = async () => null;
      expect(await host.file.createVertical(usual())).toMatchObject({ created: true });
    },
  );

  it('makes nothing when what it needs cannot be read', async () => {
    await openSaved();
    const start = { ...usual(), prepare: () => Promise.reject(new Error('unreadable')) };
    await expect(host.file.createVertical(start)).rejects.toThrow('unreadable');
    expect(await verticals()).toEqual([]);
    expect(host.id).toBe(ID_A);
  });

  it('makes nothing that this version could not open again', async () => {
    await openSaved();
    const start: VerticalStart = {
      ...usual(),
      make: (project) => ({
        project: { ...project, timeline: { ...project.timeline, video: [{ id: 'x' }] } as never },
        notes: [],
      }),
    };
    await expect(host.file.createVertical(start)).rejects.toThrow('could not be made');
    expect(await verticals()).toEqual([]);
  });

  it('is made of a project that is fitted to its play when it opens', async () => {
    await openSaved();
    const frame = 1000 / 60;
    const edits: TimelineEdit[] = [
      { op: 'endVideoAt', at: 1255 * frame },
      { op: 'addElement', type: 'text', at: 1167 * frame },
    ];
    for (const each of edits) expect(host.state!.edit(each).ok).toBe(true);
    expect(await host.file.createVertical(usual())).toMatchObject({ created: true, opened: true });
    expect(host.shape).toBe('vertical');
  });

  it('reads again when the project changed while it read', async () => {
    await openSaved();
    const start = usual();
    let changed = false;
    const prepare = vi.fn(start.prepare);
    const made = await host.file.createVertical({
      ...start,
      prepare,
      make: (project) => {
        if (changed) return start.make(project);
        changed = true;
        edit('meanwhile');
        addText();
        return null;
      },
    });
    expect(made).toMatchObject({ created: true, opened: true });
    expect(textsShown()).toBe(1);
    expect(prepare.mock.calls.map(([project]) => project.layoutPresetId).at(-1)).toBe('meanwhile');
    expect(prepare).toHaveBeenCalledTimes(2);
    expect((await ofA()).bytes).toContain('"meanwhile"');
  });

  it('says that it was made when it cannot be opened, and why in words', async () => {
    await openSaved();
    before = async (channel) => (channel === 'projects.get' ? 'INTERNAL' : null);
    const why = describeError(new IpcCallError('INTERNAL', 'Refused'));
    expect(why).not.toBe('Refused');
    await expect(host.file.createVertical(usual())).rejects.toThrow(
      `Created “Song (Vertical)”, but it could not be opened: ${why}`,
    );
    expect(host.id).toBe(ID_A);
    expect(await verticals()).toHaveLength(1);
  });
});

describe('asking more than once', () => {
  it('makes one vertical version, however often it is asked for', async () => {
    await openSaved();
    const made = await Promise.all([1, 2, 3].map(() => host.file.createVertical(usual())));
    expect(made.filter((each) => each?.opened)).toHaveLength(1);
    expect(await verticals()).toHaveLength(1);
    expect(host.shape).toBe('vertical');
  });

  it('opens the one being written when it is asked for again meanwhile', async () => {
    await openSaved();
    const { opened, open: release } = gate();
    let saves = 0;
    before = async (channel) => {
      if (channel === 'projects.save' && ++saves === 1) await opened;
      return null;
    };
    const first = host.file.createVertical(usual());
    await vi.waitFor(() => expect(saves).toBe(1));
    const second = host.file.createVertical(usual());
    release();
    expect(await first).toMatchObject({ created: true, opened: false });
    expect(await second).toMatchObject({ created: false, opened: true });
    expect(await verticals()).toEqual([
      { id: host.id, name: 'Song (Vertical)', shape: 'vertical' },
    ]);
  });

  it('makes nothing when the horizontal side is pressed before it is made', async () => {
    await openSaved();
    const { opened, open: release } = gate();
    const making = host.file.createVertical(usual(opened));
    host.file.stay();
    release();
    expect(await making).toBeNull();
    expect(await verticals()).toEqual([]);
    expect(host.id).toBe(ID_A);
  });

  it.each(['before it is made', 'while it is written'] as const)(
    'has one result when the player is left %s',
    async (when) => {
      const was = await openSaved();
      const { opened, open: release } = gate();
      let saving = false;
      before = async (channel) => {
        if (channel === 'projects.save') {
          saving = true;
          await opened;
        }
        return null;
      };
      const written = when === 'while it is written';
      const making = host.file.createVertical(usual(written ? undefined : opened));
      if (written) await vi.waitFor(() => expect(saving).toBe(true));
      host.dispose();
      const settled = settleProjects();
      let over = false;
      void settled.then(() => (over = true));
      await new Promise((resolve) => setImmediate(resolve));
      // A file being written is waited for: the library may be moved after this.
      if (written) expect(over).toBe(false);
      release();
      await settled;
      expect(await verticals()).toHaveLength(written ? 1 : 0);
      await making;
      expect(await verticals()).toHaveLength(written ? 1 : 0);
      expect(await ofA()).toEqual(was);
      host = await open();
      expect(host.id).toBe(ID_A);
    },
  );

  it.each(['what it needs is read', 'the versions are listed'] as const)(
    'makes nothing when it is given up while %s',
    async (when) => {
      await openSaved();
      const { opened, open: release } = gate();
      let reached = false;
      const start = usual();
      const wait = (): Promise<void> => {
        reached = true;
        return opened;
      };
      const reading = when === 'what it needs is read';
      let lists = 0;
      before = async (channel) => {
        if (channel !== 'projects.list') return null;
        lists++;
        if (!reading) await wait();
        return null;
      };
      const making = host.file.createVertical(reading ? { ...start, prepare: wait } : start);
      await vi.waitFor(() => expect(reached).toBe(true));
      host.file.stay();
      release();
      expect(await making).toBeNull();
      expect(lists).toBe(reading ? 0 : 1);
      expect(await verticals()).toEqual([]);
      expect(host.id).toBe(ID_A);
    },
  );

  it.each([
    ['renamed', () => host.file.rename('Final')],
    ['saved as another', () => host.file.saveAs('Copy')],
  ])('makes nothing when the project is %s meanwhile', async (_, act) => {
    await openSaved();
    const { opened, open: release } = gate();
    const making = host.file.createVertical(usual(opened));
    await act();
    release();
    expect(await making).toBeNull();
    expect(await verticals()).toEqual([]);
    expect(host.shape).toBe('horizontal');
  });

  it('is refused when a drag began while the versions were listed', async () => {
    await openSaved();
    before = async (channel) => {
      if (channel === 'projects.list' && !host.state!.dragging) {
        host.state!.preview({ skipIntro: !host.state!.committed.skipIntro });
      }
      return null;
    };
    await expect(host.file.createVertical(usual())).rejects.toThrow('Finish what is being');
    expect(await verticals()).toEqual([]);
    host.state!.cancel();
  });

  it('is refused while something is dragged', async () => {
    await openSaved();
    host.state!.preview({ skipIntro: !host.state!.committed.skipIntro });
    await expect(host.file.createVertical(usual())).rejects.toThrow('Finish what is being');
    expect(await verticals()).toEqual([]);
    host.state!.cancel();
  });
});

describe('the versions of both shapes', () => {
  it('are gone between without a write to either, each with its own history', async () => {
    const was = await openSaved();
    await host.file.createVertical(usual());
    const id = host.id!;
    const tall = await readFile(fileOf(id), 'utf8');
    await host.file.switchTo(ID_A);
    expect(host.shape).toBe('horizontal');
    await host.file.switchTo(id);
    expect([host.shape, host.state!.undoLabel]).toEqual(['vertical', null]);
    await flushProjects();
    expect(await readFile(fileOf(id), 'utf8')).toBe(tall);
    expect(await ofA()).toEqual(was);
    expect(writeStatusOf(id).unwritten).toBe(false);
  });

  it('are listed as the open one is, whatever its first line says', async () => {
    await openSaved();
    await host.file.createVertical(usual());
    const id = host.id!;
    const shapes = async () =>
      new Map((await host.file.versions()).map((each) => [each.id, each.shape]));
    const right = await readFile(fileOf(id), 'utf8');
    await writeFile(fileOf(id), right.replace(',"shape":"vertical"', ''));
    expect((await shapes()).get(id)).toBe('vertical');
    await writeFile(fileOf(id), right);
    await host.file.switchTo(ID_A);
    const { bytes } = await ofA();
    await writeFile(fileOf(ID_A), bytes.replace(',"project":', ',"shape":"vertical","project":'));
    expect(await shapes()).toEqual(
      new Map([
        [ID_A, undefined],
        [id, 'vertical'],
      ]),
    );
  });

  it('open with the horizontal one from the library, and the vertical one only alone', async () => {
    await openSaved();
    await host.file.createVertical(usual());
    const id = host.id!;
    edit('newest');
    await flushProjects();
    host.dispose();
    host = await open();
    expect(host.id).toBe(ID_A);
    host.dispose();
    host = await open(id);
    expect(host.id).toBe(id);
    host.dispose();
    await rm(fileOf(ID_A));
    host = await open();
    expect(host.id).toBe(id);
  });
});

describe('going back to a horizontal version the play does not have', () => {
  /** The studio loads the play for the new project, as the player screen does when it is told. */
  const reloads: string[] = [];
  const follow = (): void => {
    host.onStartedOver(() => {
      expect(host.state).toBeNull();
      reloads.push(host.shape);
    });
  };
  const load = async (): Promise<string> => {
    await host.ready();
    return host.attach(FACTS, context, LOAD_LOOK).origin;
  };
  beforeEach(() => {
    reloads.length = 0;
    follow();
  });

  it('starts one as the first opening of the play does, and writes nothing until it is edited', async () => {
    const first = JSON.stringify(host.state!.committed);
    await host.file.createVertical(usual());
    const tall = host.id!;
    const was = await readFile(fileOf(tall), 'utf8');
    expect(await host.file.startHorizontal()).toBe(true);
    expect(reloads).toEqual(['horizontal']);
    expect(await load()).toBe('new');
    expect([host.id, host.name, host.shape, host.storedAt]).toEqual([
      null,
      'Song',
      'horizontal',
      null,
    ]);
    const ids = (text: string): string => text.replace(/"id":"[^"]*"/g, '"id":""');
    expect(ids(JSON.stringify(host.state!.committed))).toBe(ids(first));
    expect(host.state!.undoLabel).toBeNull();
    await flushProjects();
    expect((await files()).map(({ id }) => id)).toEqual([tall]);
    edit('wide');
    await flushProjects();
    expect((await files()).map(({ name, shape }) => [name, shape])).toEqual([
      ['Song', 'horizontal'],
      ['Song (Vertical)', 'vertical'],
    ]);
    expect(await readFile(fileOf(tall), 'utf8')).toBe(was);
  });

  it('leaves one vertical file however often it is gone between and opened again', async () => {
    await host.file.createVertical(usual());
    const tall = host.id!;
    for (let round = 0; round < 3; round++) {
      expect(await host.file.startHorizontal()).toBe(true);
      await load();
      expect(await host.file.createVertical(usual())).toMatchObject({ created: false });
      expect(host.id).toBe(tall);
      host.dispose();
      await flushProjects();
      host = await open();
      follow();
      expect([host.id, host.shape]).toEqual([tall, 'vertical']);
    }
    expect((await files()).map(({ id }) => id)).toEqual([tall]);
  });

  it('writes the edits that wait first, into the vertical one', async () => {
    await host.file.createVertical(usual());
    const tall = host.id!;
    edit('tall edit');
    expect(await host.file.startHorizontal()).toBe(true);
    expect(await readFile(fileOf(tall), 'utf8')).toContain('"tall edit"');
    await load();
    expect(host.state!.committed.layoutPresetId).not.toBe('tall edit');
  });

  it('stays in the vertical one while its edits cannot be written', async () => {
    await host.file.createVertical(usual());
    const tall = host.id!;
    edit('tall edit');
    before = async (channel) => (channel === 'projects.save' ? 'WRITE_FAILED' : null);
    await expect(host.file.startHorizontal()).rejects.toThrow('Not saved');
    expect([host.id, host.shape, host.state!.undoLabel]).toEqual([tall, 'vertical', 'Edit']);
    expect(reloads).toEqual([]);
    before = async () => null;
    await flushProjects();
    expect(await readFile(fileOf(tall), 'utf8')).toContain('"tall edit"');
  });

  it('is given up when something else is asked meanwhile, and refused during a drag', async () => {
    await host.file.createVertical(usual());
    const tall = host.id!;
    const starting = host.file.startHorizontal();
    host.file.stay();
    expect(await starting).toBe(false);
    host.state!.preview({ skipIntro: !host.state!.committed.skipIntro });
    await expect(host.file.startHorizontal()).rejects.toThrow('Finish what is being');
    host.state!.cancel();
    expect([host.id, reloads]).toEqual([tall, []]);
  });

  it('follows no style folder of the vertical one, before it has a file or after', async () => {
    await host.file.createVertical(usual());
    const invoke = vi.spyOn(window.ord!, 'invoke');
    const followed = () =>
      invoke.mock.calls.flatMap(([channel, request]) =>
        channel === 'styleFolders.follow' ? [request] : [],
      );
    await host.file.startHorizontal();
    await load();
    edit('wide');
    await flushProjects();
    expect(followed()).toEqual([
      { project: null, carry: false },
      { project: host.id, carry: true },
    ]);
  });

  it('takes nothing more from the project it left', async () => {
    await host.file.createVertical(usual());
    const tall = host.id!;
    const left = host.state!;
    const late = new LaterEdit(left);
    await host.file.startHorizontal();
    expect(late.status).toBe('other');
    left.commit({ layoutPresetId: 'late' }, 'Late');
    await load();
    await flushProjects();
    expect((await files()).map(({ id }) => id)).toEqual([tall]);
    expect(await readFile(fileOf(tall), 'utf8')).not.toContain('"late"');
  });
});
