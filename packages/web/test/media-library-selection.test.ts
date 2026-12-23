import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

vi.mock('../src/project/asset-keep.ts', () => ({
  judgeLibrary: () => Promise.resolve({ files: [], kept: new Map(), held: new Set() }),
}));

const ALL = [...'abcdef'];
const shaOf = (key: string): string => key.repeat(64);
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const find = (selector: string): FakeElement => FakeElement.body.querySelector(selector)!;
const row = (key: string): FakeElement => find(`[data-library-file="${shaOf(key)}"]`);
const keyOf = (sha: string): string => sha[0]!;

let added: string[][];

beforeEach(async () => {
  vi.resetModules();
  installFakeDom();
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLInputElement', {
    [Symbol.hasInstance]: (node: FakeElement) => node.tagName === 'INPUT',
  });
  added = [];
  const assets = ALL.map((key) => ({
    sha256: shaOf(key),
    type: 'wav',
    name: `${key}.wav`,
    bytes: 1,
    addedAt: 0,
  }));
  vi.stubGlobal('window', {
    ord: {
      invoke: async (channel: string) => ({
        ok: true,
        value: channel === 'assets.list' ? assets : channel === 'library.problem' ? null : [],
      }),
      on: () => () => {},
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
  });
  const { openMediaLibrary } = await import('../src/studio/media-library/media-library-window.ts');
  const state = {
    committed: { media: [] },
    commit: ({ media }: { media: { sha256: string }[] }) =>
      added.push(media.map((item) => keyOf(item.sha256))),
  };
  openMediaLibrary({ project: { state: state as never, projectId: () => null } });
  await settle();
});

afterEach(() => vi.unstubAllGlobals());

const selected = (): string[] =>
  allOf(FakeElement.body, '[data-library-file]')
    .filter((entry) => entry.getAttribute('aria-selected') === 'true')
    .map((entry) => keyOf(entry.dataset.libraryFile!))
    .sort();

const press = (target: FakeElement, more: object = {}): void => {
  target.dispatch('mousedown', {
    button: 0,
    shiftKey: false,
    ctrlKey: false,
    detail: 1,
    ...more,
  });
};

const select = (keys: readonly string[]): void => {
  for (const key of keys) press(row(key), { ctrlKey: true });
};

const double = async (target: FakeElement, more: object = {}): Promise<void> => {
  press(target, more);
  press(target, { ...more, detail: 2 });
  target.dispatch('dblclick', { shiftKey: false, ctrlKey: false, detail: 2, ...more });
  await settle();
};

describe('a press in the media library window', () => {
  it.each([
    [[], ['f']],
    [['a'], ['f']],
    [
      ['a', 'b'],
      ['a', 'b', 'f'],
    ],
    [['a', 'b', 'c', 'd', 'e'], ALL],
    [ALL, ['a', 'b', 'c', 'd', 'e']],
  ])('on the last file takes %j to %j', (before, after) => {
    select(before);
    press(row('f'));
    expect(selected()).toEqual(after);
  });

  it.each([[[]], [['a']], [['a', 'b']], [['a', 'b', 'c', 'd', 'e']]])(
    'on the empty part leaves %j selected',
    (before) => {
      select(before);
      press(find('[data-library-list]'));
      expect(selected()).toEqual(before);
    },
  );

  it.each([[[]], [['a']], [['a', 'b']], [['a', 'b', 'c', 'd', 'e']], [ALL]])(
    'when doubled adds that file alone and leaves %j selected',
    async (before) => {
      select(before);
      await double(row('f'));
      expect(added).toEqual([['f']]);
      expect(selected()).toEqual(before);
    },
  );

  it('when doubled with Ctrl adds all that is selected', async () => {
    select(['a', 'b']);
    await double(row('f'), { ctrlKey: true });
    expect(added.map((names) => [...names].sort())).toEqual([['a', 'b']]);
    expect(selected()).toEqual(['a', 'b']);
  });

  it('when doubled with Shift adds the whole range', async () => {
    press(row('b'));
    const range = allOf(FakeElement.body, '[data-library-file]').map((entry) =>
      keyOf(entry.dataset.libraryFile!),
    );
    const until = range[range.indexOf('b') + 2] ?? range[range.indexOf('b') - 2]!;
    await double(row(until), { shiftKey: true });
    expect(added).toHaveLength(1);
    expect(added[0]).toHaveLength(3);
    expect([...added[0]!].sort()).toEqual(selected());
  });
});

describe('a double click on a box in the media library window', () => {
  const box = (key: string): FakeElement => row(key).querySelector('input')!;

  it.each([[[]], [['a']], [['a', 'b']], [ALL]])(
    'ticks and clears it and adds nothing, with %j selected',
    async (before) => {
      select(before);
      for (const target of [box('a'), find('input[data-library-all]')]) {
        for (const detail of [1, 2]) target.dispatch('click', { shiftKey: false, detail });
        target.dispatch('dblclick', { shiftKey: false, ctrlKey: false, detail: 2 });
        await settle();
      }
      expect(added).toEqual([]);
      expect(selected()).toEqual(before);
    },
  );
});

describe('the Clear button of the media library window', () => {
  const clear = (): FakeElement => find('[data-action="clear-selection"]');

  it('shows only while something is selected', () => {
    expect(clear().hidden).toBe(true);
    press(row('a'));
    expect(clear().hidden).toBe(false);
    press(row('a'), { ctrlKey: true });
    expect(clear().hidden).toBe(true);
  });

  it.each([[['a']], [['a', 'b']], [ALL]])(
    'takes the selection of %j away and gives the list the focus',
    (before) => {
      select(before);
      clear().focus();
      clear().click();
      expect(selected()).toEqual([]);
      expect(clear().hidden).toBe(true);
      expect(FakeElement.focused).toBe(find('[data-library-list]'));
    },
  );

  it('gives the list the focus when a search takes the last file selected away', () => {
    press(row('a'));
    clear().focus();
    const search = find('[data-library-search]') as FakeElement & { value: string };
    search.value = 'b.wav';
    search.dispatch('input');
    expect(clear().hidden).toBe(true);
    expect(FakeElement.focused).toBe(find('[data-library-list]'));
  });
});
