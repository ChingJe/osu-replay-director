/** What the menu of the versions says of the version chosen, and what its dialogs do to one still being opened. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VersionFile } from '../src/studio/versions/file-host.ts';
import { askRename, askSaveAs } from '../src/studio/versions/version-actions.ts';
import { VersionMenu } from '../src/studio/versions/version-menu.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { ID_A, ID_B, META } from './project-files-fake.ts';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800, addEventListener: () => {} });
  vi.stubGlobal('getComputedStyle', () => ({}));
});
afterEach(() => vi.unstubAllGlobals());

function file(more: Partial<VersionFile> = {}): VersionFile {
  return {
    id: () => ID_A,
    name: () => 'Song',
    versions: async () => [{ id: ID_B, meta: META, modifiedAt: 1, bytes: 1, damaged: false }],
    saveAs: async () => {},
    rename: async () => {},
    ask: () => () => true,
    switchTo: async () => true,
    shape: () => 'horizontal',
    hasPlaysOf: () => true,
    createVertical: async () => null,
    startHorizontal: async () => true,
    stay: () => {},
    play: () => ({ title: 'Song', subtitle: 'Auto' }),
    ...more,
  };
}

describe('the menu of the versions', () => {
  it.each([
    ['says that a version was opened', true, ['Opened ‘Song’']],
    ['says nothing of one that was given up', false, []],
  ])('%s', async (_, opened, told) => {
    const toasts: string[] = [];
    const menu = new VersionMenu({
      file: file({ switchTo: async () => opened }),
      toast: (message) => void toasts.push(message),
      saveAs: () => {},
      rename: () => {},
      showInProjects: () => {},
    });
    const anchor = document.createElement('button');
    document.body.append(anchor);
    menu.toggle(anchor);
    await vi.waitFor(() =>
      expect(allOf(FakeElement.body, `[data-version="${ID_B}"]`)).toHaveLength(1),
    );
    allOf(FakeElement.body, `[data-version="${ID_B}"]`)[0]!.click();
    await new Promise((resolve) => setImmediate(resolve));
    expect(toasts).toEqual(told);
  });

  it('goes to its last or first item from a heading that was clicked', async () => {
    const menu = new VersionMenu({
      file: file(),
      toast: () => {},
      saveAs: () => {},
      rename: () => {},
      showInProjects: () => {},
    });
    const anchor = document.createElement('button');
    document.body.append(anchor);
    menu.toggle(anchor);
    await vi.waitFor(() => expect(allOf(FakeElement.body, '.version-menu')).toHaveLength(1));
    const [shown] = allOf(FakeElement.body, '.version-menu');
    const items = allOf(shown!, 'button');
    for (const [key, item] of [
      ['ArrowUp', items.at(-1)],
      ['ArrowDown', items[0]],
    ] as const) {
      shown!.focus();
      shown!.dispatch('keydown', { key });
      expect(FakeElement.focused?.textContent, key).toBe(item!.textContent);
    }
  });
});

describe('comparing from the menu of the versions', () => {
  async function items(compare?: () => void): Promise<string[]> {
    const menu = new VersionMenu({
      file: file(),
      toast: () => {},
      saveAs: () => {},
      rename: () => {},
      showInProjects: () => {},
      ...(compare === undefined ? {} : { compare }),
    });
    const anchor = document.createElement('button');
    document.body.append(anchor);
    menu.toggle(anchor);
    await vi.waitFor(() => expect(allOf(FakeElement.body, '.version-menu')).toHaveLength(1));
    const [shown] = allOf(FakeElement.body, '.version-menu');
    return allOf(shown!, '[data-item]').map((item) => item.getAttribute('data-item')!);
  }

  it('asks for the other replay after Rename…, and is not there for Auto', async () => {
    const compare = vi.fn();
    expect(await items(compare)).toEqual([
      'version',
      'save-as',
      'rename',
      'compare',
      'show-projects',
    ]);
    allOf(FakeElement.body, '[data-item="compare"]')[0]!.click();
    expect(compare).toHaveBeenCalledOnce();
    FakeElement.body.replaceChildren();
    expect(await items()).not.toContain('compare');
  });
});

describe('a dialog about the version shown', () => {
  it.each([
    ['Save as…', askSaveAs],
    ['Rename…', askRename],
  ])('keeps %s to that version, though another is being opened', async (_, ask) => {
    const stay = vi.fn();
    await ask(file({ stay, versions: () => Promise.reject(new Error('no list')) }), () => {});
    expect(stay).toHaveBeenCalledTimes(1);
  });
});
