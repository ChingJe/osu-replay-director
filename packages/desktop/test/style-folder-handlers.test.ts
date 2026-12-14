import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { StyleFolderState } from '@ord/core';
import { BUILTIN_PACKS } from '@ord/core';
import { newFolder } from '@ord/core/style-commands';
import type { DraftStore, StyleLinkService, StylePackService } from '@ord/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { framedPack } from '../../../test-support/style-packs.ts';
import {
  STYLE_FOLDER_OPEN_DIALOG,
  createStyleFolderHandlers,
} from '../src/handlers/style-folder-handlers.ts';
import type { StyleFolderHandlerContext } from '../src/handlers/style-folder-handlers.ts';
import { isValidRequest } from '../src/ipc/dispatcher.ts';
import { createOfferedPaths } from '../src/validate/offered-paths.ts';

const LINK = 'a'.repeat(32);
const PROJECT = 'abcdefghijkl';

describe('what the style folder channels accept', () => {
  it('takes the requests of the contract', () => {
    const valid: [Parameters<typeof isValidRequest>[0], unknown][] = [
      ['styleFolders.create', { from: 'builtin:combo.arc' }],
      ['styleFolders.create', { from: 'mine:combo.glow' }],
      ['styleFolders.open', { type: 'combo' }],
      ['styleFolders.open', { type: 'results' }],
      ['styleFolders.open', { type: 'thumbnail' }],
      ['styleFolders.follow', { project: PROJECT, carry: false }],
      ['styleFolders.follow', { project: null, carry: true }],
      ['styleFolders.show', { link: LINK, number: 1 }],
      ['styleFolders.useVersion', { link: LINK, number: 25, replace: true }],
      ['styleFolders.stop', { link: LINK }],
      ['styleFolders.saveAs', { link: LINK }],
      ['styleFolders.offer', { link: LINK }],
      ['styleFolders.drafts', { except: [] }],
      ['styleFolders.drafts', { except: ['draft-0123456789abcdef:combo.glow'] }],
    ];
    for (const [channel, request] of valid) {
      expect(isValidRequest(channel, request), `${channel} ${JSON.stringify(request)}`).toBe(true);
    }
  });

  it('refuses what is not of the contract: other keys, paths, a link that is not one, numbers that are not versions', () => {
    const invalid: [Parameters<typeof isValidRequest>[0], unknown][] = [
      ['styleFolders.create', { from: 'builtin:combo.arc', folder: '/etc' }],
      ['styleFolders.create', { from: 'not an id' }],
      ['styleFolders.create', {}],
      ['styleFolders.open', { type: 'playfield-ish' }],
      ['styleFolders.open', { type: 'combo', path: '/tmp' }],
      ['styleFolders.follow', { project: PROJECT }],
      ['styleFolders.follow', { project: 'short', carry: false }],
      ['styleFolders.follow', { project: PROJECT, carry: 'yes' }],
      ['styleFolders.show', { link: 'xyz', number: 1 }],
      ['styleFolders.show', { link: LINK, number: 0 }],
      ['styleFolders.show', { link: LINK, number: 1.5 }],
      ['styleFolders.show', { link: LINK, number: -1 }],
      ['styleFolders.useVersion', { link: LINK, number: 1 }],
      ['styleFolders.useVersion', { link: LINK, number: 1, replace: 1 }],
      ['styleFolders.stop', { link: 'A'.repeat(32) }],
      ['styleFolders.saveAs', { link: LINK, file: '/tmp/x' }],
      ['styleFolders.offer', null],
      ['styleFolders.drafts', { except: 'draft-0123456789abcdef:combo.glow' }],
      ['styleFolders.drafts', { except: [42] }],
      ['styleFolders.drafts', { except: ['../../etc/passwd'] }],
    ];
    for (const [channel, request] of invalid) {
      expect(isValidRequest(channel, request), `${channel} ${JSON.stringify(request)}`).toBe(false);
    }
  });

  it('refuses a list of ids longer than a page could have', () => {
    const ids = Array.from({ length: 20_001 }, () => 'draft-0123456789abcdef:combo.glow');
    expect(isValidRequest('styleFolders.drafts', { except: ids })).toBe(false);
    expect(isValidRequest('styleFolders.drafts', { except: ids.slice(0, 20_000) })).toBe(true);
  });
});

const STATE: StyleFolderState = {
  link: LINK,
  name: 'my-combo',
  type: 'combo',
  revision: 1,
  versions: [{ number: 1, styles: { '': 'draft-0123456789abcdef:combo.glow' } }],
  shown: 1,
  families: { '': ['draft-0123456789abcdef:combo.glow'] },
  problems: [],
  omitted: 0,
};

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-style-folder-handlers-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

function setup(overrides: Partial<StyleFolderHandlerContext> = {}) {
  const service = {
    open: vi.fn(async () => ({ status: 'linked' as const, state: STATE })),
    follow: vi.fn(() => [STATE]),
    show: vi.fn(() => STATE),
    useVersion: vi.fn(async () => ({ status: 'unsaved' as const })),
    stop: vi.fn(async () => {}),
    stateOf: vi.fn(() => STATE),
    saveVersion: vi.fn(async () => {}),
    offer: vi.fn(async () => '/tmp/offered/my-combo.ordstyle'),
    drafts: vi.fn(async () => []),
  };
  const showOpenDialog = vi.fn(async (..._args: unknown[]) => [] as string[]);
  const showSaveDialog = vi.fn(async (..._args: unknown[]) => null as string | null);
  const context: StyleFolderHandlerContext = {
    styleFolders: service as unknown as StyleLinkService,
    drafts: { find: async () => null } as unknown as DraftStore,
    stylePacks: { installedHash: async () => null } as unknown as StylePackService,
    folderStarter: async () => newFolder,
    showOpenDialog,
    showSaveDialog,
    warn: () => {},
    ...overrides,
  };
  const offers = createOfferedPaths(4, 'gone');
  return {
    service,
    showOpenDialog,
    showSaveDialog,
    offers,
    handlers: createStyleFolderHandlers(context, offers),
  };
}

describe('the style folder handlers', () => {
  it('open a folder the person chose in a dialog that remembers its own folder', async () => {
    const { handlers, showOpenDialog, service } = setup();
    expect(await handlers['styleFolders.open']({ type: 'combo' })).toEqual({ status: 'cancelled' });
    expect(showOpenDialog).toHaveBeenCalledWith(STYLE_FOLDER_OPEN_DIALOG, 'style-folder');
    expect(STYLE_FOLDER_OPEN_DIALOG.properties).toEqual(['openDirectory']);
    expect(service.open).not.toHaveBeenCalled();
    showOpenDialog.mockResolvedValueOnce(['/work/my-combo']);
    expect(await handlers['styleFolders.open']({ type: 'combo' })).toEqual({
      status: 'linked',
      state: STATE,
    });
    expect(service.open).toHaveBeenCalledWith('/work/my-combo', 'combo');
  });

  it('pass the project and the page’s wishes on, and answer from the service', async () => {
    const { handlers, service } = setup();
    expect(await handlers['styleFolders.follow']({ project: PROJECT, carry: true })).toEqual([
      STATE,
    ]);
    expect(service.follow).toHaveBeenCalledWith(PROJECT, true);
    expect(await handlers['styleFolders.show']({ link: LINK, number: 1 })).toEqual(STATE);
    expect(
      await handlers['styleFolders.useVersion']({ link: LINK, number: 1, replace: false }),
    ).toEqual({
      status: 'unsaved',
    });
    expect(service.useVersion).toHaveBeenCalledWith(LINK, 1, false);
    expect(await handlers['styleFolders.stop']({ link: LINK })).toBeNull();
    expect(service.stop).toHaveBeenCalledWith(LINK);
    expect(
      await handlers['styleFolders.drafts']({ except: ['draft-0123456789abcdef:combo.glow'] }),
    ).toEqual([]);
    expect(service.drafts).toHaveBeenCalledWith(['draft-0123456789abcdef:combo.glow']);
  });

  it('save the shown version where the person chooses, with the extension, and answer the name only', async () => {
    const { handlers, showSaveDialog, service } = setup();
    expect(await handlers['styleFolders.saveAs']({ link: LINK })).toBeNull();
    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: 'my-combo.ordstyle',
        properties: ['showOverwriteConfirmation'],
      }),
      'style-folder',
    );
    expect(service.saveVersion).not.toHaveBeenCalled();
    showSaveDialog.mockResolvedValueOnce(path.join(root, 'chosen.ordstyle'));
    expect(await handlers['styleFolders.saveAs']({ link: LINK })).toBe('chosen.ordstyle');
    expect(service.saveVersion).toHaveBeenCalledWith(LINK, path.join(root, 'chosen.ordstyle'));
  });

  it('name the file made for the install by a token, like any file offered', async () => {
    const { handlers, offers } = setup();
    const token = await handlers['styleFolders.offer']({ link: LINK });
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(offers.path(token)).toBe('/tmp/offered/my-combo.ordstyle');
  });

  it('make a new folder from a built-in style after asking where, write it, and link it', async () => {
    const { handlers, showSaveDialog, service } = setup();
    expect(await handlers['styleFolders.create']({ from: 'builtin:combo.arc' })).toEqual({
      status: 'cancelled',
    });
    expect(showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: 'my-combo', properties: [] }),
      'style-folder',
    );
    expect(service.open).not.toHaveBeenCalled();
    const target = path.join(root, 'my-combo');
    showSaveDialog.mockResolvedValueOnce(target);
    expect(await handlers['styleFolders.create']({ from: 'builtin:combo.arc' })).toEqual({
      status: 'linked',
      state: STATE,
    });
    expect((await readdir(target)).sort()).toEqual([
      'GUIDE.md',
      'VALUES.md',
      'schema',
      'style.json',
    ]);
    const written = JSON.parse(await readFile(path.join(target, 'style.json'), 'utf-8')) as {
      id: string;
      name: string;
    };
    expect(written.id).toBe('mine:combo.arc');
    // Not the built-in's own name: the style list would show two entries of one name.
    expect(written.name).toBe(
      `${BUILTIN_PACKS.find((p) => p.manifest.id === 'builtin:combo.arc')!.manifest.name} (copy)`,
    );
    expect(service.open).toHaveBeenCalledWith(target, 'combo');
  });

  it('refuse a place that is not free, and a start that is not a style, before or after the dialog as fits', async () => {
    const { handlers, showSaveDialog } = setup();
    // A start that cannot make a folder is refused without showing a dialog.
    await expect(
      handlers['styleFolders.create']({ from: 'builtin:combo.nothing' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      handlers['styleFolders.create']({ from: 'mine:combo.glow' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'That style is not installed.',
    });
    expect(showSaveDialog).not.toHaveBeenCalled();
    const taken = path.join(root, 'taken');
    await mkdir(taken);
    await writeFile(path.join(taken, 'x'), 'x');
    showSaveDialog.mockResolvedValueOnce(taken);
    await expect(
      handlers['styleFolders.create']({ from: 'builtin:combo.arc' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    // Nothing was written into it.
    expect(await readdir(taken)).toEqual(['x']);
  });

  it('start from an installed pack: its own manifest in the mine namespace, its pictures and fonts copied', async () => {
    const installed = path.join(root, 'installed');
    const { manifest, files } = framedPack();
    for (const entry of files) {
      await mkdir(path.dirname(path.join(installed, entry.name)), { recursive: true });
      await writeFile(path.join(installed, entry.name), entry.data);
    }
    await writeFile(path.join(installed, 'style.json'), JSON.stringify(manifest));
    const { handlers, showSaveDialog, service } = setup({
      stylePacks: {
        installedHash: async (id: string) => (id === manifest.id ? 'f'.repeat(64) : null),
        get: async () => ({ manifest }),
        directory: () => installed,
      } as unknown as StylePackService,
    });
    const target = path.join(root, 'from-installed');
    showSaveDialog.mockResolvedValueOnce(target);
    expect(await handlers['styleFolders.create']({ from: manifest.id })).toMatchObject({
      status: 'linked',
    });
    const written = JSON.parse(await readFile(path.join(target, 'style.json'), 'utf-8'));
    expect(written.id).toBe('mine:score.framed');
    expect(written.name).toBe('Framed score (copy)');
    expect(written.$schema).toBe('schema/style.schema.json');
    for (const entry of files) {
      expect(await readFile(path.join(target, entry.name))).toEqual(Buffer.from(entry.data));
    }
    expect((await stat(path.join(target, 'GUIDE.md'))).isFile()).toBe(true);
    expect(service.open).toHaveBeenCalledWith(target, 'score');
  });
});
