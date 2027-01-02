import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SETTINGS_BYTES } from '@ord/core';
import { SettingsStore } from '@ord/server';
import { createDispatcher } from '../src/ipc/dispatcher.ts';
import type { IpcHandlers } from '../src/ipc/dispatcher.ts';
import { SETTINGS_OPEN_DIALOG, createSettingsHandlers } from '../src/handlers/settings-handlers.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-settings-handlers-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function setup(options: { saveAs?: string | null; open?: string[] } = {}) {
  const settings = new SettingsStore({
    portableFile: () => path.join(root, 'library', 'settings.json'),
    machineFile: path.join(root, 'app', 'machine-settings.json'),
    warn: () => {},
  });
  const context = {
    settings,
    showOpenDialog: vi.fn(async (..._args: unknown[]) => options.open ?? []),
    showSaveDialog: vi.fn(async (..._args: unknown[]) => options.saveAs ?? null),
  };
  const handlers = createSettingsHandlers(context);
  return { handlers, context, dispatch: createDispatcher(handlers as IpcHandlers) };
}

describe('settings channels', () => {
  it('keep the portable settings and those of this computer apart', async () => {
    const { handlers } = setup();
    await handlers['settings.writePortable']({ settings: { theme: 'b' } });
    await handlers['settings.writeMachine']({ settings: { volume: 40 } });
    expect(await handlers['settings.read']({})).toEqual({
      portable: { theme: 'b' },
      machine: { volume: 40 },
      notices: [],
    });
    expect(
      JSON.parse(await readFile(path.join(root, 'library', 'settings.json'), 'utf-8')),
    ).toMatchObject({
      kind: 'portable',
      settings: { theme: 'b' },
    });
    expect(
      JSON.parse(await readFile(path.join(root, 'app', 'machine-settings.json'), 'utf-8')),
    ).toMatchObject({ kind: 'machine', settings: { volume: 40 } });
  });

  it('tell at once who follows the settings of this computer, although they cannot be written', async () => {
    const { handlers, context } = setup();
    const heard: unknown[] = [];
    context.settings.onMachineChange((settings) => heard.push(settings));
    await handlers['settings.writePortable']({ settings: { theme: 'b' } });
    expect(heard).toEqual([]);
    await writeFile(path.join(root, 'app'), 'a file where the folder goes');
    await expect(handlers['settings.writeMachine']({ settings: { volume: 40 } })).rejects.toThrow();
    expect(heard).toEqual([{ volume: 40 }]);
  });

  it('are written although one who follows them fails', async () => {
    const { handlers, context } = setup();
    const heard: unknown[] = [];
    context.settings.onMachineChange(() => {
      throw new Error('no taskbar');
    });
    context.settings.onMachineChange((settings) => heard.push(settings));
    await handlers['settings.writeMachine']({ settings: { volume: 40 } });
    expect(heard).toEqual([{ volume: 40 }]);
    expect((await handlers['settings.read']({})).machine).toEqual({ volume: 40 });
  });

  it('read nothing from files that are not there', async () => {
    const { handlers } = setup();
    expect(await handlers['settings.read']({})).toEqual({
      portable: null,
      machine: null,
      notices: [],
    });
  });

  it('leave a damaged file as it is, tell the user, go on with defaults, and keep it at a write', async () => {
    const { handlers } = setup();
    await handlers['settings.writePortable']({ settings: { a: 1 } });
    const file = path.join(root, 'library', 'settings.json');
    await writeFile(file, '{ not json');
    const read = await handlers['settings.read']({});
    expect(read.portable).toBeNull();
    expect(read.notices).toHaveLength(1);
    expect(read.notices[0]).toMatch(/settings kept with the library/);
    expect(await readFile(file, 'utf-8')).toBe('{ not json');
    expect(await readdir(path.join(root, 'library'))).toEqual(['settings.json']);
    await handlers['settings.writePortable']({ settings: { a: 2 } });
    expect(await readFile(`${file}.damaged`, 'utf-8')).toBe('{ not json');
    expect((await handlers['settings.read']({})).portable).toEqual({ a: 2 });
  });

  it('keep a copy of a damaged file without overwriting one kept before, and none when only peeking', async () => {
    const { handlers } = setup();
    const file = path.join(root, 'library', 'settings.json');
    await handlers['settings.writePortable']({ settings: { a: 1 } });
    await writeFile(file, 'first damage');
    const peeked = await handlers['settings.read']({ peek: true });
    expect(peeked.portable).toBeNull();
    expect(peeked.notices).toHaveLength(1);
    expect(await readFile(file, 'utf-8')).toBe('first damage');
    expect(await readdir(path.join(root, 'library'))).toEqual(['settings.json']);
    await handlers['settings.writePortable']({ settings: { a: 2 } });
    await writeFile(file, 'first damage');
    await handlers['settings.read']({});
    await handlers['settings.writePortable']({ settings: { a: 3 } });
    await writeFile(file, 'second damage');
    await handlers['settings.read']({});
    await handlers['settings.writePortable']({ settings: { a: 4 } });
    expect(await readFile(`${file}.damaged`, 'utf-8')).toBe('first damage');
    expect(await readFile(`${file}.damaged-2`, 'utf-8')).toBe('second damage');
  });

  it('refuse a file of the other kind, or of a newer version', async () => {
    const { handlers } = setup();
    await handlers['settings.writeMachine']({ settings: { x: 1 } });
    const machine = path.join(root, 'app', 'machine-settings.json');
    const text = await readFile(machine, 'utf-8');
    await writeFile(machine, text.replace('"machine"', '"portable"'));
    expect((await handlers['settings.read']({})).notices).toHaveLength(1);
    await handlers['settings.writeMachine']({ settings: { x: 1 } });
    await writeFile(machine, text.replace('"version": 1', '"version": 2'));
    await expect(handlers['settings.read']({})).rejects.toThrow(/made by a newer version/);
  });

  it('refuse settings that are not plain JSON or are too large', async () => {
    const { dispatch } = setup();
    const big = { text: 'x'.repeat(MAX_SETTINGS_BYTES) };
    for (const settings of [
      big,
      [],
      'text',
      { f: () => 1 },
      { n: Number.NaN },
      { d: new Date() },
    ]) {
      const result = await dispatch('settings.writePortable', { settings });
      expect(result.ok ? 'ok' : result.error.code).toBe('INVALID_CALL');
    }
    expect((await dispatch('settings.writePortable', { settings: { a: [1, 'b', null] } })).ok).toBe(
      true,
    );
  });

  it('export the settings through the save dialog and import them back', async () => {
    const target = path.join(root, 'chosen');
    const { handlers, context } = setup({ saveAs: target });
    const name = await handlers['settings.exportFile']({ settings: { theme: 'a' } });
    expect(name).toBe('chosen.ordsettings');
    const again = setup({ open: [`${target}.ordsettings`] });
    expect(await again.handlers['settings.importFile']({})).toEqual({ theme: 'a' });
    expect(again.context.showOpenDialog).toHaveBeenCalledWith(
      SETTINGS_OPEN_DIALOG,
      'import-settings',
    );
    expect(context.showSaveDialog).toHaveBeenCalledOnce();
    expect(vi.mocked(context.showSaveDialog).mock.calls[0]?.[1]).toBe('export-settings');
  });

  it('answer null when a dialog is cancelled, and refuse a file that is not a settings file', async () => {
    expect(await setup().handlers['settings.exportFile']({ settings: {} })).toBeNull();
    expect(await setup().handlers['settings.importFile']({})).toBeNull();
    const file = path.join(root, 'other.ordsettings');
    await writeFile(file, JSON.stringify({ hello: 1 }));
    await expect(setup({ open: [file] }).handlers['settings.importFile']({})).rejects.toMatchObject(
      {
        code: 'INVALID_ARCHIVE',
      },
    );
    await expect(
      setup({ open: [path.join(root, 'missing.ordsettings')] }).handlers['settings.importFile']({}),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('never replace a file the dialog did not ask about', async () => {
    const target = path.join(root, 'chosen');
    await writeFile(`${target}.ordsettings`, 'mine');
    const { handlers } = setup({ saveAs: target });
    await expect(handlers['settings.exportFile']({ settings: {} })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(await readFile(`${target}.ordsettings`, 'utf-8')).toBe('mine');
  });

  it('list the hashes the portable settings hold', async () => {
    const { context } = setup();
    await context.settings.write('portable', { picture: 'a'.repeat(64) });
    expect([...(await context.settings.hashes())]).toEqual(['a'.repeat(64)]);
  });
});
