import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const askUnsaved = vi.fn<() => Promise<boolean>>();
vi.mock('../src/shell/projects/unsaved-dialog.ts', () => ({ askUnsaved: () => askUnsaved() }));

let flushProjects: typeof import('../src/project/project-files.ts').flushProjects;
let saveProject: typeof import('../src/project/project-files.ts').saveProject;
let openChosenLibrary: typeof import('../src/shell/screen/library-notice.ts').openChosenLibrary;

const META = {
  name: 'T',
  plays: [{ kind: 'auto' as const, md5: '1'.repeat(32) }],
  title: 'T',
  subtitle: 'S',
  beatmapMd5: null,
  durationMs: 0,
  mediaCount: 0,
  createdAt: 0,
};
const ID = '111111111111';

/** What the page did, in order, but for the settings; a refused call ends with `!`. */
let log: string[];
let leadsIntoOsu: boolean;
let linkReplaced: boolean;
let drive: 'there' | 'missing';
let leave: () => Promise<void>;

beforeEach(async () => {
  // A page of its own: what it holds ends with it.
  vi.resetModules();
  ({ flushProjects, saveProject } = await import('../src/project/project-files.ts'));
  ({ openChosenLibrary } = await import('../src/shell/screen/library-notice.ts'));
  log = [];
  leadsIntoOsu = true;
  linkReplaced = false;
  drive = 'there';
  leave = async () => {};
  const refuse = (code: string) => ({ ok: false, error: { code, message: code } });
  const invoke = async (channel: string, request: { again?: boolean }) => {
    if (channel === 'library.problem' && request.again && linkReplaced) leadsIntoOsu = false;
    const refused =
      (channel === 'projects.save' && leadsIntoOsu) ||
      (channel === 'library.openChosen' && drive === 'missing');
    if (!channel.startsWith('settings.')) log.push(refused ? `${channel}!` : channel);
    if (refused) return refuse(channel === 'library.openChosen' ? 'NOT_FOUND' : 'WRITE_FAILED');
    // The library that is open is another one from here on, in which anything can be written.
    if (channel === 'library.openChosen') leadsIntoOsu = false;
    return { ok: true, value: null };
  };
  const reload = () => {
    log.push('reload');
    leave = flushProjects;
  };
  vi.stubGlobal('window', { ord: { invoke }, addEventListener: () => {}, location: { reload } });
  saveProject(ID, META, { edited: true }, false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  askUnsaved.mockReset();
});

it('stays, with nothing lost, when the user does not want to lose what cannot be saved', async () => {
  askUnsaved.mockResolvedValue(false);
  expect(await openChosenLibrary()).toBe(false);
  expect(log).toEqual(['library.problem', 'projects.save!']);
  leadsIntoOsu = false;
  await flushProjects();
  expect(log.at(-1)).toBe('projects.save');
});

it('writes again after a library that could not be opened', async () => {
  leadsIntoOsu = false;
  drive = 'missing';
  await expect(openChosenLibrary()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  saveProject(ID, META, { edited: 'again' }, false);
  await flushProjects();
  expect(log).toEqual(['library.problem', 'projects.save', 'library.openChosen!', 'projects.save']);
});

it('keeps what the user gave up out of the library that is opened', async () => {
  askUnsaved.mockResolvedValue(true);
  expect(await openChosenLibrary()).toBe(true);
  await leave();
  expect(log).toEqual(['library.problem', 'projects.save!', 'library.openChosen', 'reload']);
});

it('saves what waits once the folder is out of osu!, without asking', async () => {
  linkReplaced = true;
  expect(await openChosenLibrary()).toBe(true);
  expect(log).toEqual(['library.problem', 'projects.save', 'library.openChosen', 'reload']);
  expect(askUnsaved).not.toHaveBeenCalled();
});
