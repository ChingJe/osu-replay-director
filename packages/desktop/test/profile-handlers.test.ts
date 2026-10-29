import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileService } from '@ord/server';
import { profileArchive } from '../../../test-support/profile-archives.ts';
import { sampleProfile } from '../../../test-support/profiles.ts';
import { createDispatcher, isValidRequest } from '../src/dispatcher.ts';
import {
  PROFILE_OPEN_DIALOG,
  createProfileHandlers,
  profileFileName,
} from '../src/profile-handlers.ts';
import type { ProfileHandlerContext } from '../src/profile-handlers.ts';
import type { IpcHandlers } from '../src/dispatcher.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-profile-handlers-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function setupWith(context: ProfileHandlerContext) {
  return createProfileHandlers(context);
}

function setup(saveAs: string | null) {
  const profiles = new ProfileService({
    libraryDir: () => root,
    skins: async () => [],
    ffmpegReady: async () => true,
    onChange: () => {},
    warn: () => {},
  });
  const context: ProfileHandlerContext = {
    profiles,
    trashItem: vi.fn(async () => {}),
    showOpenDialog: vi.fn(async () => ['/picked/look.ordprofile']),
    showSaveDialog: vi.fn(async () => saveAs),
  };
  const handlers = setupWith(context);
  // The dispatcher checks every request before the handlers see it.
  const dispatch = createDispatcher(handlers as IpcHandlers);
  return { context, handlers, dispatch };
}

describe('profile handlers', () => {
  it('export a profile through the save dialog, under its own name', async () => {
    const target = path.join(root, 'out', 'chosen');
    const { handlers, context } = setup(target);
    const { id } = await handlers['profiles.save']({ id: null, profile: sampleProfile('A/B: C.') });
    await mkdir(path.dirname(target));
    const name = await handlers['profiles.exportFile']({ id, parts: ['theme'], author: 'Me' });
    expect(name).toBe('chosen.ordprofile');
    expect(context.showSaveDialog).toHaveBeenCalledWith({
      title: 'Export a style profile',
      defaultPath: 'AB C.ordprofile',
      filters: [{ name: 'Style profiles', extensions: ['ordprofile'] }],
      properties: ['showOverwriteConfirmation'],
    });
    expect((await readFile(`${target}.ordprofile`)).subarray(0, 2).toString()).toBe('PK');
  });

  it('never replace a file the dialog did not ask about', async () => {
    const target = path.join(root, 'chosen');
    const { handlers } = setup(target);
    const { id } = await handlers['profiles.save']({ id: null, profile: sampleProfile() });
    // The dialog was answered "chosen"; "chosen.ordprofile" is another file, already there.
    await writeFile(`${target}.ordprofile`, 'mine');
    await expect(
      handlers['profiles.exportFile']({ id, parts: ['theme'], author: '' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringMatching(/already there/),
    });
    expect(await readFile(`${target}.ordprofile`, 'utf-8')).toBe('mine');
    // A file chosen with the extension was asked about by the dialog, and is replaced.
    const { handlers: again } = setup(`${target}.ordprofile`);
    expect(await again['profiles.exportFile']({ id, parts: ['theme'], author: '' })).toBe(
      'chosen.ordprofile',
    );
    expect((await readFile(`${target}.ordprofile`)).subarray(0, 2).toString()).toBe('PK');
  });

  it('answer null when the dialogs are cancelled', async () => {
    const { handlers, context } = setup(null);
    const { id } = await handlers['profiles.save']({ id: null, profile: sampleProfile() });
    expect(await handlers['profiles.exportFile']({ id, parts: ['theme'], author: '' })).toBeNull();
    context.showOpenDialog = vi.fn(async () => []);
    expect(await setupWith(context)['profiles.pickFile']({})).toBeNull();
    await handlers['profiles.delete']({ id });
    expect(context.trashItem).toHaveBeenCalledWith(path.join(root, 'profiles', `${id}.json`));
  });

  it('name a picked or dropped file by a token, never by its path', async () => {
    const file = path.join(root, 'look.ordprofile');
    await writeFile(file, profileArchive(sampleProfile('Shared')));
    const { handlers, context } = setup(null);
    context.showOpenDialog = vi.fn(async () => [file]);
    const fresh = setupWith(context);
    const picked = (await fresh['profiles.pickFile']({}))!;
    expect(context.showOpenDialog).toHaveBeenCalledWith(PROFILE_OPEN_DIALOG);
    expect(picked).toMatch(/^[0-9a-f]{32}$/);
    const preview = await fresh['profiles.previewImport']({ token: picked });
    expect(preview.profile.manifest.name).toBe('Shared');
    const { stored } = await fresh['profiles.import']({
      token: picked,
      sha256: preview.sha256,
      parts: ['theme'],
      name: 'Mine',
    });
    expect(stored!.profile.manifest.name).toBe('Mine');

    const dropped = await handlers['profiles.dropFile']({ path: file });
    expect(dropped).not.toBe(picked);
    expect((await handlers['profiles.previewImport']({ token: dropped })).sha256).toBe(
      preview.sha256,
    );
    // A token this main process did not give names nothing.
    await expect(
      handlers['profiles.previewImport']({ token: 'f'.repeat(32) }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('forget the oldest tokens', async () => {
    const file = path.join(root, 'look.ordprofile');
    await writeFile(file, profileArchive(sampleProfile()));
    const { handlers } = setup(null);
    const first = await handlers['profiles.dropFile']({ path: file });
    for (let i = 0; i < 32; i++) await handlers['profiles.dropFile']({ path: file });
    await expect(handlers['profiles.previewImport']({ token: first })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('name files safely on every system', () => {
    expect(profileFileName('My look')).toBe('My look.ordprofile');
    expect(profileFileName('CON')).toBe('CON_.ordprofile');
    expect(profileFileName('...')).toBe('profile.ordprofile');
    expect(profileFileName('a<b>c?')).toBe('abc.ordprofile');
  });
});

describe('profile requests', () => {
  const file = path.resolve('/a/b.ordprofile');
  const token = 'a'.repeat(32);
  const sha256 = 'b'.repeat(64);
  const valid: [string, unknown][] = [
    ['profiles.list', {}],
    ['profiles.get', { id: 'abc-1' }],
    ['profiles.save', { id: null, profile: sampleProfile() }],
    ['profiles.save', { id: 'abc', profile: sampleProfile() }],
    ['profiles.rename', { id: 'abc', name: 'x' }],
    ['profiles.duplicate', { id: 'abc' }],
    ['profiles.delete', { id: 'abc' }],
    ['profiles.exportFile', { id: 'abc', parts: ['layout', 'theme'], author: '' }],
    ['profiles.exportFile', { id: 'abc', parts: ['theme'], author: 'Ünïcode 名前' }],
    ['profiles.pickFile', {}],
    ['profiles.dropFile', { path: file }],
    ['profiles.previewImport', { token }],
    ['profiles.import', { token, sha256, parts: ['skin'], name: 'Mine' }],
    ['profiles.import', { token, sha256, parts: ['skin'], name: null }],
  ];
  const invalid: [string, unknown][] = [
    ['profiles.list', { x: 1 }],
    ['profiles.get', { id: '../x' }],
    ['profiles.get', { id: 'ABC' }],
    ['profiles.save', { id: null, profile: { ...sampleProfile(), extra: 1 } }],
    ['profiles.save', { id: '..', profile: sampleProfile() }],
    ['profiles.save', { profile: sampleProfile() }],
    ['profiles.rename', { id: 'abc', name: '' }],
    ['profiles.rename', { id: 'abc', name: '   ' }],
    ['profiles.rename', { id: 'abc', name: 'x'.repeat(81) }],
    ['profiles.exportFile', { id: 'abc', parts: [], author: '' }],
    ['profiles.exportFile', { id: 'abc', parts: ['theme', 'theme'], author: '' }],
    ['profiles.exportFile', { id: 'abc', parts: ['thumb'], author: '' }],
    ['profiles.exportFile', { id: 'abc', parts: ['theme'], author: 'x'.repeat(81) }],
    ['profiles.exportFile', { id: 'abc', parts: ['theme'], author: 'a\0b' }],
    ['profiles.exportFile', { id: 'abc', parts: ['theme'], author: 'a\nb' }],
    ['profiles.exportFile', { id: 'abc', parts: ['theme'], author: 'a\u007fb' }],
    ['profiles.dropFile', { path: 'relative.ordprofile' }],
    ['profiles.dropFile', { path: '' }],
    ['profiles.dropFile', { path: '\\\\host\\share\\b.ordprofile' }],
    ['profiles.dropFile', { path: '//host/share/b.ordprofile' }],
    ['profiles.dropFile', { path: `${file}\0` }],
    ['profiles.previewImport', { path: file }],
    ['profiles.previewImport', { token: 'A'.repeat(32) }],
    ['profiles.previewImport', { token: 'a'.repeat(31) }],
    ['profiles.import', { token, sha256, parts: ['skin'] }],
    ['profiles.import', { token, parts: ['skin'], name: null }],
    ['profiles.import', { token, sha256: 'b'.repeat(63), parts: ['skin'], name: null }],
    ['profiles.import', { token, sha256, parts: ['skin'], name: '' }],
    ['profiles.import', { path: file, sha256, parts: ['skin'], name: null }],
  ];

  it('accept the requests of the contract', () => {
    for (const [channel, request] of valid) {
      expect(
        isValidRequest(channel as never, request),
        `${channel} ${JSON.stringify(request)}`,
      ).toBe(true);
    }
  });

  it('refuse anything else before any handler', async () => {
    const { dispatch } = setup(null);
    for (const [channel, request] of invalid) {
      expect(await dispatch(channel, request), channel).toEqual({
        ok: false,
        error: { code: 'BAD_REQUEST', message: `Invalid request for ${channel}.` },
      });
    }
  });
});
