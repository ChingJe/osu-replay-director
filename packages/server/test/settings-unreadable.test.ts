/** A settings file that cannot be read, as one still being synced is, is left as it is until a write. */
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsStore } from '../src/settings/store.ts';
import type { SettingsKind } from '../src/settings/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const injected = vi.hoisted(() => ({
  /** Whether the copy was there when each new settings file replaced the old. */
  copyAtWrite: [] as boolean[],
  failCopies: false,
  failRenames: false,
  /** Whether a new settings file is put in place and the rename then told as failed. */
  loseRenames: false,
  /** Written over the settings file while a new one is being written, as a sync may. */
  meanwhile: null as Buffer | null,
  /** Called in place of putting a new settings file there, which then never ends. */
  heldRename: null as (() => void) | null,
  /** Called just before a new settings file replaces the old, as a page reload may read then. */
  beforeRename: null as (() => void) | null,
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const failure = (call: string) =>
    Object.assign(new Error(`EIO: i/o error, ${call}`), { code: 'EIO' });
  return {
    ...actual,
    copyFile: (...args: Parameters<typeof actual.copyFile>) =>
      injected.failCopies ? Promise.reject(failure('copyfile')) : actual.copyFile(...args),
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      await actual.writeFile(...args);
      const temporary = String(args[0]);
      if (injected.meanwhile !== null && /settings\.json\.[^/\\]+\.tmp$/.test(temporary)) {
        await actual.writeFile(temporary.replace(/\.[^.]+\.tmp$/, ''), injected.meanwhile);
      }
    },
    rename: (from: string, to: string) => {
      if (!/settings\.json$/.test(to)) return actual.rename(from, to);
      if (injected.failRenames) return Promise.reject(failure('rename'));
      if (injected.heldRename !== null) {
        injected.heldRename();
        return new Promise<void>(() => {});
      }
      injected.copyAtWrite.push(existsSync(`${to}.damaged`));
      injected.beforeRename?.();
      if (injected.loseRenames)
        return actual.rename(from, to).then(() => Promise.reject(failure('rename')));
      return actual.rename(from, to);
    },
  };
});

let root: string;
let store: SettingsStore;
const fileOf = (kind: SettingsKind): string =>
  path.join(root, kind === 'portable' ? 'library' : 'app', `${kind}-settings.json`);
const filesBeside = (kind: SettingsKind): string[] =>
  readdirSync(path.dirname(fileOf(kind))).sort();

beforeEach(async () => {
  root = await makeTempRoot();
  await mkdir(path.join(root, 'library'));
  await mkdir(path.join(root, 'app'));
  injected.copyAtWrite.length = 0;
  injected.failCopies = false;
  injected.failRenames = false;
  injected.heldRename = null;
  injected.loseRenames = false;
  injected.meanwhile = null;
  injected.beforeRename = null;
  store = new SettingsStore({
    portableFile: () => fileOf('portable'),
    machineFile: fileOf('machine'),
    warn: () => {},
  });
});
afterEach(() => removeTempRoot(root));

describe.each(['portable', 'machine'] as const)('the %s settings', (kind) => {
  let whole: Buffer;
  let half: Buffer;
  const name = (): string => path.basename(fileOf(kind));

  beforeEach(async () => {
    await store.write(kind, { theme: 'dark', volume: 0.5, names: 'x'.repeat(100) });
    whole = readFileSync(fileOf(kind));
    half = whole.subarray(0, Math.floor(whole.length / 2));
    writeFileSync(fileOf(kind), half);
    injected.copyAtWrite.length = 0;
  });

  const read = async () => {
    const stored = await store.read();
    return { settings: stored[kind], notices: stored.notices };
  };

  it('are read as the defaults with the file left byte for byte as it is', async () => {
    const { settings, notices } = await read();
    expect(settings).toBeNull();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(
      /cannot be read \(it is not JSON\); they start from the defaults\.$/,
    );
    expect(filesBeside(kind)).toEqual([name()]);
    expect(readFileSync(fileOf(kind)).equals(half)).toBe(true);
  });

  it('are not written once the file can be read again, and that file is left as it is', async () => {
    await read();
    writeFileSync(fileOf(kind), whole);
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
      message: expect.stringMatching(/can be read now.*Restart the app/),
    });
    expect(readFileSync(fileOf(kind)).equals(whole)).toBe(true);
    expect(filesBeside(kind)).toEqual([name()]);
  });

  it('are not written over a file that was missing when read and is there now', async () => {
    rmSync(fileOf(kind));
    expect((await read()).settings).toBeNull();
    writeFileSync(fileOf(kind), whole);
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    expect(readFileSync(fileOf(kind)).equals(whole)).toBe(true);
    expect(filesBeside(kind)).toEqual([name()]);
  });

  it('are written when the file was missing when read and still is', async () => {
    rmSync(fileOf(kind));
    await read();
    await store.write(kind, { theme: 'light' });
    expect((await read()).settings).toEqual({ theme: 'light' });
    expect(filesBeside(kind)).toEqual([name()]);
  });

  it('are written again after a read that ran while this run wrote them', async () => {
    rmSync(fileOf(kind));
    await read();
    let during: Promise<unknown> | null = null;
    injected.beforeRename = () => {
      injected.beforeRename = null;
      during = store.read();
    };
    await store.write(kind, { theme: 'light' });
    await during;
    await store.write(kind, { theme: 'dark' });
    expect((await read()).settings).toEqual({ theme: 'dark' });
  });

  it('are read though a write never ends', async () => {
    const held = new Promise<void>((resolve) => {
      injected.heldRename = resolve;
    });
    void store.write(kind, { theme: 'light' });
    await held;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let notices: string[] | null = null;
    void store.read().then((stored) => {
      ({ notices } = stored);
    });
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    await expect.poll(() => notices).toHaveLength(1);
  });

  it('are written again after a write put them in place but was told as failed', async () => {
    rmSync(fileOf(kind));
    await read();
    injected.loseRenames = true;
    await expect(store.write(kind, { theme: 'light' })).rejects.toThrow('not saved');
    injected.loseRenames = false;
    await store.write(kind, { theme: 'dark' });
    expect((await read()).settings).toEqual({ theme: 'dark' });
    expect(filesBeside(kind)).toEqual([name()]);
  });

  it('are not written over their own lost write once a read found the file missing', async () => {
    rmSync(fileOf(kind));
    await read();
    injected.loseRenames = true;
    await expect(store.write(kind, { theme: 'light' })).rejects.toThrow('not saved');
    injected.loseRenames = false;
    const lost = readFileSync(fileOf(kind));
    rmSync(fileOf(kind));
    await read();
    writeFileSync(fileOf(kind), lost);
    await expect(store.write(kind, { theme: 'dark' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    expect(readFileSync(fileOf(kind)).equals(lost)).toBe(true);
  });

  it('are not written once refused, though the file cannot be read again', async () => {
    await read();
    writeFileSync(fileOf(kind), whole);
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    writeFileSync(fileOf(kind), half);
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
      message: expect.stringMatching(/changed elsewhere.*Restart the app/),
    });
    expect(readFileSync(fileOf(kind)).equals(half)).toBe(true);
    expect(filesBeside(kind)).toEqual([name()]);
    await read();
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    writeFileSync(fileOf(kind), whole);
    await read();
    await store.write(kind, { theme: 'light' });
    expect((await read()).settings).toEqual({ theme: 'light' });
  });

  it('are not written over settings that arrive after the defaults were written', async () => {
    expect((await read()).settings).toBeNull();
    await store.write(kind, { theme: 'light' });
    writeFileSync(fileOf(kind), whole);
    await expect(store.write(kind, { theme: 'dark' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    expect(readFileSync(fileOf(kind)).equals(whole)).toBe(true);
  });

  it('are not written once refused for a newer version, though the file cannot be read then', async () => {
    writeFileSync(fileOf(kind), whole);
    expect((await read()).settings).not.toBeNull();
    const newer = `${JSON.stringify({ ...JSON.parse(whole.toString('utf-8')), version: 99 })}\n`;
    writeFileSync(fileOf(kind), newer);
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'NEWER_VERSION',
    });
    writeFileSync(fileOf(kind), half);
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    expect(readFileSync(fileOf(kind)).equals(half)).toBe(true);
    expect(filesBeside(kind)).toEqual([name()]);
  });

  it('are not written over a file that can be read now after a write of them failed', async () => {
    await read();
    injected.failRenames = true;
    await expect(store.write(kind, { theme: 'light' })).rejects.toThrow('not saved');
    injected.failRenames = false;
    writeFileSync(fileOf(kind), whole);
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    expect(readFileSync(fileOf(kind)).equals(whole)).toBe(true);
  });

  it('are written once the file that could not be read is read again as settings', async () => {
    await read();
    writeFileSync(fileOf(kind), whole);
    await read();
    await store.write(kind, { theme: 'light' });
    expect((await read()).settings).toEqual({ theme: 'light' });
    expect(filesBeside(kind)).toEqual([name()]);
  });

  it('are not written over a file that can be read by the time the new one is ready', async () => {
    await read();
    injected.meanwhile = whole;
    await expect(store.write(kind, { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    expect(readFileSync(fileOf(kind)).equals(whole)).toBe(true);
    expect(filesBeside(kind)).toEqual([name()]);
  });

  it('are written over a file still unreadable only once a copy of it is kept', async () => {
    await read();
    expect(filesBeside(kind)).toEqual([name()]);
    await store.write(kind, { theme: 'light' });
    expect(injected.copyAtWrite).toEqual([true]);
    expect(readFileSync(`${fileOf(kind)}.damaged`).equals(half)).toBe(true);
    expect((await read()).settings).toEqual({ theme: 'light' });
  });

  it('keep one copy however often they are written after that', async () => {
    await read();
    expect(filesBeside(kind)).toEqual([name()]);
    await store.write(kind, { theme: 'light' });
    await store.write(kind, { theme: 'dark' });
    await store.write(kind, { theme: 'light', volume: 1 });
    expect(filesBeside(kind)).toEqual([name(), `${name()}.damaged`]);
    expect(readFileSync(`${fileOf(kind)}.damaged`).equals(half)).toBe(true);
  });

  it('are not written over a file still unreadable when no copy of it can be kept', async () => {
    await read();
    expect(filesBeside(kind)).toEqual([name()]);
    injected.failCopies = true;
    await expect(store.write(kind, { theme: 'light' })).rejects.toThrow();
    expect(injected.copyAtWrite).toEqual([]);
    expect(readFileSync(fileOf(kind)).equals(half)).toBe(true);
  });
});

describe('the portable settings in a library moved to another folder', () => {
  let folder: string;
  const file = (): string => path.join(root, folder, 'portable-settings.json');
  const whole = `${JSON.stringify({ format: 'osu-replay-director/settings', version: 1, kind: 'portable', settings: { theme: 'dark' } })}\n`;
  const move = async (to: string): Promise<void> => {
    await mkdir(path.join(root, to));
    if (existsSync(file())) renameSync(file(), path.join(root, to, 'portable-settings.json'));
    folder = to;
  };

  beforeEach(() => {
    folder = 'library';
    store = new SettingsStore({
      portableFile: file,
      machineFile: fileOf('machine'),
      warn: () => {},
    });
  });

  it('are not written over settings that arrived before the move', async () => {
    expect((await store.read()).portable).toBeNull();
    writeFileSync(file(), whole);
    await move('moved');
    await expect(store.write('portable', { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    expect(readFileSync(file(), 'utf-8')).toBe(whole);
  });

  it('are written once the other folder is read, though a write was refused in the old one', async () => {
    expect((await store.read()).portable).toBeNull();
    writeFileSync(file(), whole);
    await expect(store.write('portable', { theme: 'light' })).rejects.toMatchObject({
      code: 'CHANGED_ELSEWHERE',
    });
    folder = 'moved';
    await mkdir(path.join(root, folder));
    expect((await store.read()).portable).toBeNull();
    await store.write('portable', { theme: 'light' });
    expect((await store.read()).portable).toEqual({ theme: 'light' });
  });
});
