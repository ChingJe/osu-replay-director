/** The split button of a play in the Projects tab, and the marks of its versions. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import type { IndexedDifficulty } from '../src/library/library-index.ts';
import { ProjectsTab } from '../src/shell/projects/projects-tab.ts';
import { type FakeElement, installFakeDom } from './fake-dom.ts';
import { META } from './project-files-fake.ts';

const difficulty = {
  info: { md5: 'b'.repeat(32), background: null },
} as unknown as IndexedDifficulty;

const version = (id: string, modifiedAt: number, shape?: 'vertical'): ProjectSummary => ({
  id: id.repeat(12),
  meta: { ...META, name: id },
  modifiedAt,
  bytes: 1,
  damaged: false,
  ...(shape === undefined ? {} : { shape }),
});

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = (): void => {};
      unobserve = (): void => {};
      disconnect = (): void => {};
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

function shown(...versions: ProjectSummary[]) {
  const opened: string[] = [];
  const selected: (string | null)[] = [];
  const tab = new ProjectsTab({
    index: () => ({ sets: [{ difficulties: [difficulty] }] as never, replays: [] }),
    onOpen: (project) => opened.push(project.meta!.name),
    menu: () => [],
    onSelect: (id) => selected.push(id),
    heard: () => selected.at(-1) ?? null,
    onImport: () => {},
    onExport: () => {},
    onDelete: () => {},
  });
  tab.show(versions, '');
  const list = tab.element as unknown as FakeElement;
  return {
    opened,
    selected,
    clickPlay: () =>
      list
        .querySelector('.project-group__head')!
        .dispatch('click', { shiftKey: false, ctrlKey: false, altKey: false }),
    openPlay: () => list.querySelector('[data-action="open-latest"]')!.click(),
    marks: () =>
      Object.fromEntries(
        list
          .querySelectorAll('.project-row')
          .map((row) => [
            row.querySelector('b')!.textContent,
            row.querySelectorAll('.tag').map((tag) => tag.textContent),
          ]),
      ),
  };
}

it('opens the horizontal version though a vertical one was edited later, and marks both', () => {
  const list = shown(version('wide', 1), version('tall', 2, 'vertical'));
  list.openPlay();
  expect(list.opened).toEqual(['wide']);
  expect(list.marks()).toEqual({ tall: ['9:16', 'Last edited'], wide: ['Opens by default'] });
});

it('opens the vertical version of a play that has no other', () => {
  const list = shown(version('tall', 2, 'vertical'));
  list.openPlay();
  expect(list.opened).toEqual(['tall']);
  expect(list.marks()).toEqual({ tall: ['9:16'] });
});

it('selects the version a play opens with when its header is clicked', () => {
  const list = shown(version('wide', 1), version('tall', 2, 'vertical'));
  list.clickPlay();
  expect(list.selected).toEqual(['wide'.repeat(12)]);
});
