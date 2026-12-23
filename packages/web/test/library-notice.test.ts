import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const askUnsaved = vi.fn<() => Promise<boolean>>();
vi.mock('../src/shell/projects/unsaved-dialog.ts', () => ({ askUnsaved: () => askUnsaved() }));

const showToast = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/toast.ts', async (original) => ({
  ...(await original<typeof import('../src/ui/toast.ts')>()),
  showToast,
}));

const blocked = vi.hoisted(() => ({ now: false }));
vi.mock('../src/ui/block-input.ts', () => ({
  blockInput: () => {
    blocked.now = true;
    return () => {
      blocked.now = false;
    };
  },
}));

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
const AWAY = {
  kind: 'folderAway',
  folder: '/library/assets',
  place: '/d',
  away: ['/library/assets'],
};

let log: string[];
let leadsIntoOsu: boolean;
let linkReplaced: boolean;
let drive: 'there' | 'missing' | 'unconfirmed';
let folderAway: boolean;
let whileOpening: () => void;
let leave: () => Promise<void>;

// Most of the page: compiling it the first time can take longer than a test may.
beforeAll(async () => {
  await import('../src/shell/screen/library-notice.ts');
}, 60_000);
beforeEach(async () => {
  vi.resetModules();
  ({ flushProjects, saveProject } = await import('../src/project/project-files.ts'));
  ({ openChosenLibrary } = await import('../src/shell/screen/library-notice.ts'));
  log = [];
  leadsIntoOsu = true;
  linkReplaced = false;
  drive = 'there';
  folderAway = false;
  blocked.now = false;
  whileOpening = () => {};
  leave = async () => {};
  const refuse = (code: string) => ({ ok: false, error: { code, message: code } });
  const invoke = async (channel: string, request: { again?: boolean }) => {
    if (channel === 'library.problem' && request.again && linkReplaced) leadsIntoOsu = false;
    const refused =
      (channel === 'projects.save' && leadsIntoOsu) ||
      (channel === 'library.openChosen' && drive !== 'there');
    if (!channel.startsWith('settings.')) log.push(refused ? `${channel}!` : channel);
    if (channel === 'library.openChosen') whileOpening();
    if (refused) {
      const code = drive === 'missing' ? 'NOT_FOUND' : 'CANCELLED';
      return refuse(channel === 'library.openChosen' ? code : 'WRITE_FAILED');
    }
    if (channel === 'library.openChosen') leadsIntoOsu = false;
    if (channel === 'library.problem' && folderAway) return { ok: true, value: AWAY };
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
  showToast.mockReset();
});

it('stays, with nothing lost, when the user does not want to lose what cannot be saved', async () => {
  askUnsaved.mockResolvedValue(false);
  expect(await openChosenLibrary()).toBe(false);
  expect(log).toEqual(['library.problem', 'projects.save!']);
  leadsIntoOsu = false;
  await flushProjects();
  expect(log.at(-1)).toBe('projects.save');
});

it('asks nothing and keeps what waits while a folder of the open library is still away', async () => {
  folderAway = true;
  expect(await openChosenLibrary()).toBe(false);
  expect(log).toEqual(['library.problem', 'projects.save!']);
  expect(showToast).toHaveBeenCalledWith(expect.stringContaining('/library/assets'), 'warning');
  expect(askUnsaved).not.toHaveBeenCalled();
  folderAway = false;
  leadsIntoOsu = false;
  expect(await openChosenLibrary()).toBe(true);
  expect(log.slice(2)).toEqual([
    'library.problem',
    'projects.save',
    'library.openChosen',
    'reload',
  ]);
});

it.each(['missing', 'unconfirmed'] as const)(
  'takes no input while a library opens, and writes at once what waits when it does not (%s)',
  async (why) => {
    leadsIntoOsu = false;
    drive = why;
    whileOpening = () => {
      expect(blocked.now).toBe(true);
      saveProject(ID, META, { edited: 'meanwhile' }, false);
    };
    const opened = openChosenLibrary();
    if (why === 'missing') await expect(opened).rejects.toMatchObject({ code: 'NOT_FOUND' });
    else expect(await opened).toBe(false);
    expect(blocked.now).toBe(false);
    expect(log).toEqual([
      'library.problem',
      'projects.save',
      'library.openChosen!',
      'projects.save',
    ]);
  },
);

it('keeps what the user gave up out of the library that is opened', async () => {
  askUnsaved.mockResolvedValue(true);
  expect(await openChosenLibrary()).toBe(true);
  expect(blocked.now).toBe(true);
  await leave();
  expect(log).toEqual(['library.problem', 'projects.save!', 'library.openChosen', 'reload']);
});

it('saves what waits once the folder is out of osu!, without asking', async () => {
  linkReplaced = true;
  expect(await openChosenLibrary()).toBe(true);
  expect(log).toEqual(['library.problem', 'projects.save', 'library.openChosen', 'reload']);
  expect(askUnsaved).not.toHaveBeenCalled();
});

it('writes what can be written, and reads the lists again, when one of two folders is back', async () => {
  folderAway = true;
  leadsIntoOsu = false;
  const reread = vi.fn(() => log.push('reread'));
  expect(await openChosenLibrary(reread)).toBe(false);
  expect(log).toEqual(['library.problem', 'projects.save', 'reread']);
  expect(reread).toHaveBeenCalledWith(AWAY);
  await flushProjects();
  expect(log).toHaveLength(3);
});
