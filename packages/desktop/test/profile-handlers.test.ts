import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileService } from '@ord/server';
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
  const handlers = createProfileHandlers(context);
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
    expect(context.showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: 'AB C.ordprofile' }),
    );
    expect((await readFile(`${target}.ordprofile`)).subarray(0, 2).toString()).toBe('PK');
  });

  it('answer null when the dialogs are cancelled, and a picked file by its path', async () => {
    const { handlers, context } = setup(null);
    const { id } = await handlers['profiles.save']({ id: null, profile: sampleProfile() });
    expect(await handlers['profiles.exportFile']({ id, parts: ['theme'], author: '' })).toBeNull();
    expect(await handlers['profiles.pickFile']({})).toBe('/picked/look.ordprofile');
    expect(context.showOpenDialog).toHaveBeenCalledWith(PROFILE_OPEN_DIALOG);
    await handlers['profiles.delete']({ id });
    expect(context.trashItem).toHaveBeenCalledWith(path.join(root, 'profiles', `${id}.json`));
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
  const valid: [string, unknown][] = [
    ['profiles.list', {}],
    ['profiles.get', { id: 'abc-1' }],
    ['profiles.save', { id: null, profile: sampleProfile() }],
    ['profiles.save', { id: 'abc', profile: sampleProfile() }],
    ['profiles.rename', { id: 'abc', name: 'x' }],
    ['profiles.duplicate', { id: 'abc' }],
    ['profiles.delete', { id: 'abc' }],
    ['profiles.exportFile', { id: 'abc', parts: ['layout', 'theme'], author: '' }],
    ['profiles.pickFile', {}],
    ['profiles.previewImport', { path: file }],
    ['profiles.import', { path: file, parts: ['skin'], name: 'Mine' }],
    ['profiles.import', { path: file, parts: ['skin'], name: null }],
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
    ['profiles.previewImport', { path: 'relative.ordprofile' }],
    ['profiles.previewImport', { path: '' }],
    ['profiles.import', { path: file, parts: ['skin'] }],
    ['profiles.import', { path: file, parts: ['skin'], name: '' }],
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
