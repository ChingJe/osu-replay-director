/** Another version is opened, or the studio left, while edits wait: with the file of the version there, deleted elsewhere or not writable. Real files. */
import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, newProjectId } from '@ord/core';
import type { ApiErrorCode } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { projectFolder } from '../../../test-support/project-folder.ts';
import { createProjectNow, flushProjects, writeStatusOf } from '../src/project/project-files.ts';
import { settleSaves } from '../src/project/save-guard.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK } from './project-fixtures.ts';
import { ID_A, ID_B, META, OTHER_META, PLAY } from './project-files-fake.ts';

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    toasts.push(message);
    return { dismiss: () => {} };
  },
}));

const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
const LONG_AGO = new Date('2026-01-02T03:04:05Z');

let folder: string;
let fileOf: (id: string) => string;
let before: (channel: string) => Promise<ApiErrorCode | null>;
/** Runs once a call is done, before the page has its answer. */
let after: (channel: string) => Promise<void>;
let host: ProjectHost;

function newHost(id?: string): ProjectHost {
  return new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
}

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-switch-'));
  before = async () => null;
  const projects = projectFolder(path.join(folder, 'projects'), (channel) => before(channel));
  fileOf = projects.fileOf;
  after = async () => {};
  const invoke = async (channel: string, request: unknown) => {
    const answer = await projects.ord.invoke(channel as never, request as never);
    await after(channel);
    return answer;
  };
  vi.stubGlobal('window', { ord: { ...projects.ord, invoke }, addEventListener: () => {} });
  const probe = newHost();
  await probe.ready();
  probe.attach(FACTS, context, LOAD_LOOK);
  const project = probe.state!.committed;
  probe.dispose();
  await createProjectNow(ID_A, META, { ...project, layoutPresetId: 'a' });
  await createProjectNow(ID_B, OTHER_META, { ...project, layoutPresetId: 'b' });
  await utimes(fileOf(ID_B), LONG_AGO, LONG_AGO);
  host = newHost(ID_A);
  await host.ready();
  host.attach(FACTS, context, LOAD_LOOK);
  toasts.length = 0;
});
afterEach(async () => {
  before = async () => null;
  host.dispose();
  await flushProjects();
  vi.unstubAllGlobals();
  await rm(folder, { recursive: true, force: true });
});

const NOT_SAVED = /^Not saved — a file cannot be written\./;
const edit = (layoutPresetId: string): void => {
  expect(host.state!.commit({ layoutPresetId }, 'Edit').ok).toBe(true);
};
/** What the files besides B's hold of the edits made. */
async function editsKept(): Promise<unknown[]> {
  const names = (await readdir(path.dirname(fileOf(ID_B)))).filter((name) =>
    name.endsWith('.json'),
  );
  const others = names.filter((name) => name !== path.basename(fileOf(ID_B)));
  return Promise.all(
    others.map(async (name) => {
      const text = await readFile(path.join(path.dirname(fileOf(ID_B)), name), 'utf8');
      return (JSON.parse(text) as { project: { layoutPresetId: unknown } }).project.layoutPresetId;
    }),
  );
}
const ofB = async () => ({
  bytes: await readFile(fileOf(ID_B), 'utf8'),
  time: (await stat(fileOf(ID_B))).mtimeMs,
});
/** All that leaving the studio writes. */
async function leave(): Promise<void> {
  await flushProjects();
  host.dispose();
  await flushProjects();
}

/** A Save as whose write of the new version (or of what waited before it) is held until `open`. */
async function heldSaveAs(heldWrite: number) {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  let saves = 0;
  before = async (channel) => {
    if (channel === 'projects.save' && ++saves === heldWrite) await gate;
    return null;
  };
  edit('edited');
  const saved = host.file.saveAs('Mine', newProjectId());
  await vi.waitFor(() => expect(saves).toBe(heldWrite));
  return { saved, open };
}

describe('opening another version when the file of this one is gone', () => {
  it('keeps the edits in a new file and leaves the other version’s file as it was', async () => {
    const b = await ofB();
    edit('edited');
    await rm(fileOf(ID_A));
    await host.file.switchTo(ID_B);
    expect(host.id).toBe(ID_B);
    expect(host.state!.committed.layoutPresetId).toBe('b');
    expect(await editsKept()).toEqual(['edited']);
    await leave();
    expect(await editsKept()).toEqual(['edited']);
    expect(await ofB()).toEqual(b);
  });

  it('keeps what was edited while the new file was written, though that was deleted too', async () => {
    const b = await ofB();
    edit('edited');
    await rm(fileOf(ID_A));
    let saves = 0;
    before = async (channel) => {
      if (channel !== 'projects.save') return null;
      saves++;
      if (saves === 2) edit('edited again');
      if (saves === 3) await rm(fileOf(host.id!));
      return null;
    };
    await host.file.switchTo(ID_B);
    expect(host.id).toBe(ID_B);
    expect(await editsKept()).toEqual(['edited again']);
    await leave();
    expect(await ofB()).toEqual(b);
  });

  it('stays in this one when the new file could not be made', async () => {
    const b = await ofB();
    edit('edited');
    await rm(fileOf(ID_A));
    let saves = 0;
    before = async (channel) =>
      channel === 'projects.save' && ++saves > 1 ? 'WRITE_FAILED' : null;
    await expect(host.file.switchTo(ID_B)).rejects.toThrow(NOT_SAVED);
    expect(host.state!.committed.layoutPresetId).toBe('edited');
    expect(await editsKept()).toEqual([]);
    before = async () => null;
    await leave();
    expect(await editsKept()).toEqual(['edited']);
    expect(await ofB()).toEqual(b);
  });

  it('brings nothing back when nothing was edited', async () => {
    const b = await ofB();
    await rm(fileOf(ID_A));
    await host.file.switchTo(ID_B);
    await leave();
    expect(await editsKept()).toEqual([]);
    expect(await ofB()).toEqual(b);
  });
});

describe('opening another version while this one is edited', () => {
  /** The other version is asked for, and what was read of it held until `open`. */
  async function heldSwitch() {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    let reading = false;
    after = async (channel) => {
      if (channel !== 'projects.get' || reading) return;
      reading = true;
      await gate;
    };
    const switched = host.file.switchTo(ID_B);
    await vi.waitFor(() => expect(reading).toBe(true));
    return { switched, open };
  }

  it('stays in this one when its edits cannot be written, and keeps them', async () => {
    edit('edited');
    before = async (channel) => (channel === 'projects.save' ? 'WRITE_FAILED' : null);
    await expect(host.file.switchTo(ID_B)).rejects.toThrow(NOT_SAVED);
    expect(host.id).toBe(ID_A);
    expect(host.state!.committed.layoutPresetId).toBe('edited');
    await rm(fileOf(ID_A));
    before = async () => null;
    await leave();
    expect(await editsKept()).toEqual(['edited']);
  });

  it('tries a write that failed before once more', async () => {
    edit('edited');
    before = async (channel) => (channel === 'projects.save' ? 'WRITE_FAILED' : null);
    await flushProjects();
    expect(writeStatusOf(ID_A).failed).toBe(true);
    before = async () => null;
    expect(await host.file.switchTo(ID_B)).toBe(true);
    expect(await editsKept()).toEqual(['edited']);
  });

  it('gives up when every write of this one finds another edit', async () => {
    let edits = 0;
    edit('edited');
    before = async (channel) => {
      if (channel === 'projects.save' && edits < 50) edit(`edited ${++edits}`);
      return null;
    };
    await expect(host.file.switchTo(ID_B)).rejects.toThrow('The project kept changing');
    expect(host.id).toBe(ID_A);
    before = async () => null;
    await leave();
    expect(await editsKept()).toEqual([`edited ${edits}`]);
  });

  it('is refused while this one is saved as another', async () => {
    const { saved, open } = await heldSaveAs(2);
    await expect(host.file.switchTo(ID_B)).rejects.toThrow('The project is still being saved');
    open();
    await saved;
    expect(host.name).toBe('Mine');
  });

  it('writes what is edited while the other one is read as ever', async () => {
    const { switched, open } = await heldSwitch();
    edit('meanwhile');
    await vi.waitFor(async () => expect(await editsKept()).toEqual(['meanwhile']), {
      timeout: 5000,
    });
    open();
    expect(await switched).toBe(true);
    expect(host.state!.committed.layoutPresetId).toBe('b');
  });

  it.each(['before', 'after'])(
    'leaves the project alone once the studio was left, when the read ends %s it is edited again',
    async (when) => {
      const { switched, open } = await heldSwitch();
      const left = host;
      edit('meanwhile');
      expect(await settleSaves()).toBe(true);
      expect(await editsKept()).toEqual(['meanwhile']);
      left.dispose();
      host = newHost(ID_A);
      await host.ready();
      host.attach(FACTS, context, LOAD_LOOK);
      expect(host.state!.committed.layoutPresetId).toBe('meanwhile');
      if (when === 'before') {
        open();
        expect(await switched).toBe(false);
      }
      edit('later');
      await flushProjects();
      open();
      expect(await switched).toBe(false);
      await flushProjects();
      expect(await editsKept()).toEqual(['later']);
      expect(left.id).toBe(ID_A);
    },
  );

  it.each(['the studio is left and it is opened there', 'it is chosen once more'])(
    'writes no upgrade of an old file over what was edited since, when %s',
    async (how) => {
      const text = await readFile(fileOf(ID_B), 'utf8');
      await writeFile(fileOf(ID_B), text.replace('"version":2', '"version":1'));
      const { switched, open } = await heldSwitch();
      if (how === 'it is chosen once more') await host.file.switchTo(ID_B);
      else {
        host.dispose();
        host = newHost(ID_B);
        await host.ready();
        host.attach(FACTS, context, LOAD_LOOK);
      }
      edit('newer');
      await flushProjects();
      open();
      expect(await switched).toBe(false);
      await flushProjects();
      expect(await ofB()).toMatchObject({
        bytes: expect.stringContaining('"layoutPresetId":"newer"'),
      });
    },
  );

  it('says nothing of a read that failed after the studio was left', async () => {
    before = async (channel) => {
      if (channel !== 'projects.get') return null;
      host.dispose();
      return 'WRITE_FAILED';
    };
    expect(await host.file.switchTo(ID_B)).toBe(false);
  });

  it('gives up a switch to a damaged version like any other, and leaves its file as it is', async () => {
    await writeFile(fileOf(ID_B), 'cut off');
    const { switched, open } = await heldSwitch();
    host.file.stay();
    open();
    expect(await switched).toBe(false);
    expect(host.id).toBe(ID_A);
    expect(await readFile(fileOf(ID_B), 'utf-8')).toBe('cut off');
    await expect(host.file.switchTo(ID_B)).rejects.toThrow(
      'That version could not be read; its file is left as it is.',
    );
  });

  it('does what was asked of the versions last', async () => {
    const first = await heldSwitch();
    expect(await host.file.switchTo(ID_A)).toBe(true);
    first.open();
    expect(await first.switched).toBe(false);
    expect(host.id).toBe(ID_A);
    const second = await heldSwitch();
    edit('meanwhile');
    // As the dialog of Save as… does when it opens.
    host.file.stay();
    await host.file.saveAs('Mine', newProjectId());
    second.open();
    expect(await second.switched).toBe(false);
    expect(host.name).toBe('Mine');
    expect(host.state!.committed.layoutPresetId).toBe('meanwhile');
  });
});

describe('saving as a new version when the file of this one is gone', () => {
  it('writes the edits once, to the new version', async () => {
    edit('edited');
    await rm(fileOf(ID_A));
    await host.file.saveAs('Mine', newProjectId());
    const { mtimeMs } = await stat(fileOf(host.id!));
    await leave();
    expect(await editsKept()).toEqual(['edited']);
    expect((await stat(fileOf(host.id!))).mtimeMs).toBe(mtimeMs);
  });
});

describe('leaving the studio when the file of the version is gone', () => {
  /** The new version may take the name of the deleted one, once the library is listed without it. */
  const SAVED = [
    expect.stringMatching(
      /^The version “Song” was deleted\. Your changes to it are saved as a new version, “Song( 2)?”\.$/,
    ),
  ];

  it('keeps an edit that was not written yet, and says so', async () => {
    edit('edited');
    await rm(fileOf(ID_A));
    host.dispose();
    await flushProjects();
    expect(await editsKept()).toEqual(['edited']);
    expect(toasts).toEqual(SAVED);
    await flushProjects();
    expect(await editsKept()).toEqual(['edited']);
  });

  it('keeps an edit whose write was on its way', async () => {
    edit('edited');
    before = async (channel) => {
      if (channel !== 'projects.save') return null;
      before = async () => null;
      host.dispose();
      await rm(fileOf(ID_A));
      return null;
    };
    await flushProjects();
    expect(await editsKept()).toEqual(['edited']);
    expect(toasts).toEqual(SAVED);
  });

  it('keeps an edit that could not be written until later', async () => {
    edit('edited');
    before = async (channel) => (channel === 'projects.save' ? 'WRITE_FAILED' : null);
    host.dispose();
    await flushProjects();
    await rm(fileOf(ID_A));
    before = async () => null;
    await flushProjects();
    expect(await editsKept()).toEqual(['edited']);
    expect(toasts).toEqual(SAVED);
  });

  it.each([
    ['open', () => {}],
    ['left again', () => host.dispose()],
  ])('keeps it once when the project was opened again meanwhile, and is %s', async (_, then) => {
    edit('edited');
    before = async (channel) => (channel === 'projects.save' ? 'WRITE_FAILED' : null);
    host.dispose();
    await flushProjects();
    host = newHost(ID_A);
    await host.ready();
    host.attach(FACTS, context, LOAD_LOOK);
    await rm(fileOf(ID_A));
    before = async () => null;
    then();
    await flushProjects();
    expect(await editsKept()).toEqual(['edited']);
    expect(toasts).toHaveLength(1);
  });

  it('writes it with the next write of any project, and says so once it is written', async () => {
    edit('edited');
    before = async (channel) => (channel === 'projects.save' ? 'WRITE_FAILED' : null);
    host.dispose();
    await flushProjects();
    await rm(fileOf(ID_A));
    host = newHost(ID_B);
    await host.ready();
    host.attach(FACTS, context, LOAD_LOOK);
    const toldAtWrite: number[] = [];
    before = async (channel) => {
      if (channel === 'projects.save') toldAtWrite.push(toasts.length);
      return null;
    };
    edit('edited b');
    await vi.waitFor(() => expect(toasts).toEqual(SAVED), { timeout: 5000 });
    expect(toldAtWrite).toEqual([0, 0, 0]);
    expect(await editsKept()).toEqual(['edited']);
  });

  it('keeps it once, and says it once, when the file is found gone while the project is opened again', async () => {
    edit('edited');
    const later = newHost(ID_A);
    before = async (channel) => {
      if (channel !== 'projects.save') return null;
      before = async () => null;
      await later.ready();
      await rm(fileOf(ID_A));
      return null;
    };
    host.dispose();
    await flushProjects();
    host = later;
    host.attach(FACTS, context, LOAD_LOOK);
    await leave();
    expect(await editsKept()).toEqual(['edited']);
    expect(toasts).toEqual(SAVED);
  });

  it('brings nothing back, and says nothing, when only a measure of the sound waited', async () => {
    host.state!.setLoudness({ key: 'e'.repeat(64), lufs: -16, peak: 0.5 });
    await rm(fileOf(ID_A));
    host.dispose();
    await flushProjects();
    expect(await editsKept()).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it.each(['projects.save', 'projects.get'])(
    'keeps the edits when a switch was under way (at %s)',
    async (at) => {
      const b = await ofB();
      edit('edited');
      before = async (channel) => {
        if (channel !== at) return null;
        before = async () => null;
        if (at === 'projects.get') edit('edited again');
        await rm(fileOf(ID_A));
        host.dispose();
        return null;
      };
      await host.file.switchTo(ID_B);
      await flushProjects();
      expect(await editsKept()).toEqual([at === 'projects.get' ? 'edited again' : 'edited']);
      expect(toasts).toEqual(SAVED);
      expect(await ofB()).toEqual(b);
    },
  );
});

describe('leaving the studio while a Save as is under way', () => {
  it('writes the edits of the deleted version when the Save as is refused', async () => {
    edit('edited');
    await rm(fileOf(ID_A));
    let saves = 0;
    before = async (channel) => {
      if (channel !== 'projects.save' || ++saves !== 2) return null;
      host.dispose();
      return 'WRITE_FAILED';
    };
    await expect(host.file.saveAs('Mine', newProjectId())).rejects.toThrow();
    // Nothing asks for a flush after it.
    await vi.waitFor(async () => expect(await editsKept()).toEqual(['edited']), { timeout: 5000 });
  });

  it('writes nothing over the project opened again when the Save as is refused later', async () => {
    let asked = false;
    let refuse!: () => void;
    const gate = new Promise<void>((resolve) => (refuse = resolve));
    before = async (channel) => {
      if (channel !== 'projects.save') return null;
      before = async () => null;
      asked = true;
      await gate;
      return 'WRITE_FAILED';
    };
    const saving = host.file.saveAs('Mine', newProjectId());
    await vi.waitFor(() => expect(asked).toBe(true));
    edit('meanwhile');
    host.dispose();
    await flushProjects();
    host = newHost(ID_A);
    await host.ready();
    host.attach(FACTS, context, LOAD_LOOK);
    expect(host.state!.committed.layoutPresetId).toBe('meanwhile');
    edit('later');
    await flushProjects();
    refuse();
    await expect(saving).rejects.toThrow();
    await flushProjects();
    expect(await editsKept()).toEqual(['later']);
  });
});

describe('closing the app when the file of the version is gone', () => {
  it('keeps the edits before it says that all is saved', async () => {
    edit('edited');
    await rm(fileOf(ID_A));
    expect(await settleSaves()).toBe(true);
    expect(await editsKept()).toEqual(['edited']);
    expect(writeStatusOf(host.id).unwritten).toBe(false);
  });

  it('waits for a Save as that is under way, and what was edited during it', async () => {
    const { saved, open } = await heldSaveAs(2);
    edit('edited again');
    const ended = vi.fn();
    const settled = settleSaves().finally(ended);
    // Twice what `settleSaves` writes before it waits.
    await flushProjects();
    await flushProjects();
    expect(ended).not.toHaveBeenCalled();
    expect(await editsKept()).toEqual(['edited']);
    open();
    expect(await settled).toBe(true);
    expect((await editsKept()).sort()).toEqual(['edited', 'edited again']);
    await saved;
  });

  it.each([
    ['the write of what waited', 1, false],
    ['the Save as of a deleted version', 2, true],
  ])('says after 5 seconds in all that not everything is saved: %s hangs', async (_, at, gone) => {
    if (gone) await rm(fileOf(ID_A));
    const { saved, open } = await heldSaveAs(at);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const settled = settleSaves();
      await vi.advanceTimersByTimeAsync(5000);
      expect(await settled).toBe(false);
    } finally {
      vi.useRealTimers();
      open();
      await saved;
    }
  });
});
