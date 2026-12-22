import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayoutPresetService, StylePackService } from '@ord/server';
import { layoutPresetArchive } from '../../../test-support/layout-preset-archives.ts';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { createDispatcher, isValidRequest } from '../src/ipc/dispatcher.ts';
import {
  LAYOUT_PRESET_OPEN_DIALOG,
  createLayoutPresetHandlers,
  layoutPresetFileName,
} from '../src/handlers/layout-preset-handlers.ts';
import type { LayoutPresetHandlerContext } from '../src/handlers/layout-preset-handlers.ts';
import type { IpcHandlers } from '../src/ipc/dispatcher.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-layout-preset-handlers-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function setupWith(context: LayoutPresetHandlerContext) {
  return createLayoutPresetHandlers(context);
}

function setup(saveAs: string | null) {
  const layoutPresets = new LayoutPresetService({
    stylePacks: new StylePackService({
      folder: () => path.join(root, 'styles'),
      onChange: () => {},
      warn: () => {},
    }),
    libraryDir: () => root,
    skins: async () => [],
    ffmpegReady: async () => true,
    onChange: () => {},
    warn: () => {},
  });
  const context: LayoutPresetHandlerContext = {
    layoutPresets,
    trashItem: vi.fn(async () => {}),
    showOpenDialog: vi.fn(async () => ['/picked/look.ordlayout']),
    showSaveDialog: vi.fn(async () => saveAs),
  };
  const handlers = setupWith(context);
  // The dispatcher checks every request before the handlers see it.
  const dispatch = createDispatcher(handlers as IpcHandlers);
  return { context, handlers, dispatch };
}

describe('layout preset handlers', () => {
  it('export a layout preset through the save dialog, under its own name', async () => {
    const target = path.join(root, 'out', 'chosen');
    const { handlers, context } = setup(target);
    const { id } = await handlers['layoutPresets.save']({
      id: null,
      layoutPreset: sampleLayoutPreset('A/B: C.'),
    });
    await mkdir(path.dirname(target));
    const name = await handlers['layoutPresets.exportFile']({ id, parts: ['skin'], author: 'Me' });
    expect(name).toBe('chosen.ordlayout');
    expect(context.showSaveDialog).toHaveBeenCalledWith(
      {
        title: 'Export a layout preset',
        defaultPath: 'AB C.ordlayout',
        filters: [{ name: 'Layout presets', extensions: ['ordlayout'] }],
        properties: ['showOverwriteConfirmation'],
      },
      'export-layout-preset',
    );
    expect((await readFile(`${target}.ordlayout`)).subarray(0, 2).toString()).toBe('PK');
  });

  it('never replace a file the dialog did not ask about', async () => {
    const target = path.join(root, 'chosen');
    const { handlers } = setup(target);
    const { id } = await handlers['layoutPresets.save']({
      id: null,
      layoutPreset: sampleLayoutPreset(),
    });
    // The dialog was answered "chosen"; "chosen.ordlayout" is another file, already there.
    await writeFile(`${target}.ordlayout`, 'mine');
    await expect(
      handlers['layoutPresets.exportFile']({ id, parts: ['skin'], author: '' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringMatching(/already there/),
    });
    expect(await readFile(`${target}.ordlayout`, 'utf-8')).toBe('mine');
    // A file chosen with the extension was asked about by the dialog, and is replaced.
    const { handlers: again } = setup(`${target}.ordlayout`);
    expect(await again['layoutPresets.exportFile']({ id, parts: ['skin'], author: '' })).toBe(
      'chosen.ordlayout',
    );
    expect((await readFile(`${target}.ordlayout`)).subarray(0, 2).toString()).toBe('PK');
  });

  it('answer null when the dialogs are cancelled', async () => {
    const { handlers, context } = setup(null);
    const { id } = await handlers['layoutPresets.save']({
      id: null,
      layoutPreset: sampleLayoutPreset(),
    });
    expect(
      await handlers['layoutPresets.exportFile']({ id, parts: ['skin'], author: '' }),
    ).toBeNull();
    context.showOpenDialog = vi.fn(async () => []);
    expect(await setupWith(context)['layoutPresets.pickFile']({})).toBeNull();
    await handlers['layoutPresets.delete']({ id });
    expect(context.trashItem).toHaveBeenCalledWith(path.join(root, 'layout-presets', `${id}.json`));
  });

  it('name a picked or dropped file by a token, never by its path', async () => {
    const file = path.join(root, 'look.ordlayout');
    await writeFile(file, layoutPresetArchive(sampleLayoutPreset('Shared')));
    const { handlers, context } = setup(null);
    context.showOpenDialog = vi.fn(async () => [file]);
    const fresh = setupWith(context);
    const picked = (await fresh['layoutPresets.pickFile']({}))!;
    expect(context.showOpenDialog).toHaveBeenCalledWith(
      LAYOUT_PRESET_OPEN_DIALOG,
      'import-layout-preset',
    );
    expect(picked).toMatch(/^[0-9a-f]{32}$/);
    const preview = await fresh['layoutPresets.previewImport']({ token: picked });
    expect(preview.layoutPreset.manifest.name).toBe('Shared');
    const { stored } = await fresh['layoutPresets.import']({
      token: picked,
      sha256: preview.sha256,
      parts: ['skin'],
      name: 'Mine',
      stylePacks: {},
    });
    expect(stored!.layoutPreset.manifest.name).toBe('Mine');

    const dropped = await handlers['layoutPresets.dropFile']({ path: file });
    expect(dropped).not.toBe(picked);
    expect((await handlers['layoutPresets.previewImport']({ token: dropped })).sha256).toBe(
      preview.sha256,
    );
    // A token this main process did not give names nothing.
    await expect(
      handlers['layoutPresets.previewImport']({ token: 'f'.repeat(32) }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('forget the oldest tokens', async () => {
    const file = path.join(root, 'look.ordlayout');
    await writeFile(file, layoutPresetArchive(sampleLayoutPreset()));
    const { handlers } = setup(null);
    const first = await handlers['layoutPresets.dropFile']({ path: file });
    for (let i = 0; i < 32; i++) await handlers['layoutPresets.dropFile']({ path: file });
    await expect(handlers['layoutPresets.previewImport']({ token: first })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('name files safely on every system', () => {
    expect(layoutPresetFileName('My look')).toBe('My look.ordlayout');
    expect(layoutPresetFileName('CON')).toBe('CON_.ordlayout');
    expect(layoutPresetFileName('...')).toBe('layoutPreset.ordlayout');
    expect(layoutPresetFileName('a<b>c?')).toBe('abc.ordlayout');
  });
});

describe('layout preset requests', () => {
  const file = path.resolve('/a/b.ordlayout');
  const token = 'a'.repeat(32);
  const sha256 = 'b'.repeat(64);
  const valid: [string, unknown][] = [
    ['layoutPresets.list', {}],
    ['layoutPresets.listNewer', {}],
    ['layoutPresets.get', { id: 'abc-1' }],
    ['layoutPresets.save', { id: null, layoutPreset: sampleLayoutPreset() }],
    ['layoutPresets.save', { id: 'abc', layoutPreset: sampleLayoutPreset() }],
    ['layoutPresets.rename', { id: 'abc', name: 'x' }],
    ['layoutPresets.duplicate', { id: 'abc' }],
    ['layoutPresets.delete', { id: 'abc' }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['tracks', 'skin'], author: '' }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['skin'], author: 'Ünïcode 名前' }],
    ['layoutPresets.pickFile', {}],
    ['layoutPresets.dropFile', { path: file }],
    ['layoutPresets.previewImport', { token }],
    ['layoutPresets.import', { token, sha256, parts: ['skin'], name: 'Mine', stylePacks: {} }],
    // A file of version 1 may hold only the theme, which is no part: none is chosen.
    ['layoutPresets.exportFile', { id: 'abc', parts: [], author: '' }],
    ['layoutPresets.import', { token, sha256, parts: [], name: 'Colours', stylePacks: {} }],
    ['layoutPresets.import', { token, sha256, parts: ['skin'], name: null, stylePacks: {} }],
  ];
  const invalid: [string, unknown][] = [
    ['layoutPresets.list', { x: 1 }],
    ['layoutPresets.listNewer', { x: 1 }],
    ['layoutPresets.get', { id: '../x' }],
    ['layoutPresets.get', { id: 'ABC' }],
    ['layoutPresets.save', { id: null, layoutPreset: { ...sampleLayoutPreset(), extra: 1 } }],
    ['layoutPresets.save', { id: '..', layoutPreset: sampleLayoutPreset() }],
    ['layoutPresets.save', { layoutPreset: sampleLayoutPreset() }],
    ['layoutPresets.rename', { id: 'abc', name: '' }],
    ['layoutPresets.rename', { id: 'abc', name: '   ' }],
    ['layoutPresets.rename', { id: 'abc', name: 'x'.repeat(81) }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['skin', 'skin'], author: '' }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['yt'], author: '' }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['skin'], author: 'x'.repeat(81) }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['skin'], author: 'a\0b' }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['skin'], author: 'a\nb' }],
    ['layoutPresets.exportFile', { id: 'abc', parts: ['skin'], author: 'a\u007fb' }],
    ['layoutPresets.dropFile', { path: 'relative.ordlayout' }],
    ['layoutPresets.dropFile', { path: '' }],
    ['layoutPresets.dropFile', { path: '\\\\host\\share\\b.ordlayout' }],
    ['layoutPresets.dropFile', { path: '//host/share/b.ordlayout' }],
    ['layoutPresets.dropFile', { path: `${file}\0` }],
    ['layoutPresets.previewImport', { path: file }],
    ['layoutPresets.previewImport', { token: 'A'.repeat(32) }],
    ['layoutPresets.previewImport', { token: 'a'.repeat(31) }],
    ['layoutPresets.import', { token, sha256, parts: ['skin'] }],
    ['layoutPresets.import', { token, sha256, parts: ['skin'], name: null }],
    [
      'layoutPresets.import',
      { token, sha256, parts: ['skin'], name: null, stylePacks: { 'bad id': 'mine' } },
    ],
    [
      'layoutPresets.import',
      { token, sha256, parts: ['skin'], name: null, stylePacks: { 'a:b.c': 'both' } },
    ],
    ['layoutPresets.import', { token, parts: ['skin'], name: null, stylePacks: {} }],
    [
      'layoutPresets.import',
      { token, sha256: 'b'.repeat(63), parts: ['skin'], name: null, stylePacks: {} },
    ],
    ['layoutPresets.import', { token, sha256, parts: ['skin'], name: '', stylePacks: {} }],
    ['layoutPresets.import', { path: file, sha256, parts: ['skin'], name: null, stylePacks: {} }],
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
        error: { code: 'INVALID_CALL', message: `Invalid request for ${channel}.` },
      });
    }
  });
});
