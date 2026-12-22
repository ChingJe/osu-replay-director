/** The keyboard in the Projects tab: the library window's keys, and where the focus can go. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAction } from '../src/keys/shortcuts.ts';
import { unfold } from '../src/shell/projects/project-groups.ts';
import { listenLibraryKeys } from '../src/shell/screen/library-input.ts';
import { FakeElement, allOf } from './fake-dom.ts';
import { openProjects } from './several-projects.ts';

afterEach(() => vi.unstubAllGlobals());

const ASKED = 'confirm-delete';

/** The tab, with the window's key listener as the library screen starts it. */
async function withKeys() {
  const tab = await openProjects();
  let listener: ((event: object) => void) | undefined;
  vi.stubGlobal('Element', FakeElement);
  Object.assign(window, {
    addEventListener: (type: string, listen: (event: object) => void) => {
      if (type === 'keydown') listener = listen;
    },
  });
  const ran: LibraryAction[] = [];
  listenLibraryKeys(
    new FakeElement('input') as unknown as HTMLInputElement,
    (action) => {
      ran.push(action);
      if (action === 'delete') tab.library.tab.deleteSelected();
    },
    new AbortController().signal,
  );
  /** Presses a key on what has the focus; what the window's listener ran for it. */
  const press = (code: string, key = code): LibraryAction[] => {
    const NONE = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
    ran.length = 0;
    listener!({ ...NONE, target: FakeElement.focused, code, key, preventDefault: () => {} });
    return [...ran];
  };
  return { ...tab, pressed: press };
}

describe('the Delete key in the Projects tab', () => {
  it('asks to delete the rows selected', async () => {
    const tab = await withKeys();
    tab.row('a1').focus();
    tab.click(tab.row('a1'));
    expect(tab.pressed('Delete')).toEqual(['delete']);
    expect(tab.open(ASKED)).toBe(true);
  });

  it.each([
    ['input[data-project-all]', ['a1', 'a2', 'a3', 'b1', 'x1']],
    ['input[data-group-check]', ['a1', 'a2', 'a3']],
  ])('deletes what the box %s has just ticked', async (selector, ticked) => {
    const tab = await withKeys();
    const box = tab.one(selector);
    box.focus();
    tab.click(box);
    expect(FakeElement.focused).toBe(box);
    expect(tab.pressed('Space', ' ')).toEqual([]);
    expect(tab.pressed('Delete')).toEqual(['delete']);
    expect(tab.named(ASKED)).toEqual(ticked);
  });

  it('stays with a field that is typed in', async () => {
    const tab = await withKeys();
    const field = new FakeElement('input');
    FakeElement.body.append(field);
    field.focus();
    expect(tab.pressed('Delete')).toEqual([]);
  });
});

describe('the box that selects all', () => {
  it('takes Ctrl+A and Esc as a row does', async () => {
    const tab = await openProjects();
    const box = tab.one('input[data-project-all]');
    tab.click(tab.row('a2'));
    box.focus();
    expect(tab.key(box, 'a', { ctrlKey: true })).toBe(true);
    expect(tab.selected()).toHaveLength(5);
    expect(tab.key(box, 'Escape')).toBe(true);
    expect(tab.selected()).toEqual([]);
    expect(FakeElement.focused?.getAttribute('data-project-all')).toBe('');
    expect(tab.key(box, 'Escape')).toBe(false);
    expect(tab.key(box, ' ')).toBe(false);
  });
});

describe('a folded play', () => {
  const stops = (): (string | undefined)[] =>
    allOf(FakeElement.body, '[id="project-list"] [tabindex="0"]').map(
      (row) => row.dataset.project ?? row.dataset.group,
    );
  const GROUP_A = `replay:${'a'.repeat(32)}`;
  // Which plays are folded outlives the tab.
  afterEach(() => unfold(GROUP_A));

  it('takes the tab stop to its header while the cursor is in it', async () => {
    const tab = await openProjects();
    tab.click(tab.row('a2'));
    expect(stops()).toEqual(['a2']);
    tab.one('[data-action="toggle-group"]').click();
    expect(stops()).toEqual([GROUP_A]);
    tab.one('[data-action="toggle-group"]').click();
    expect(stops()).toEqual(['a2']);
    tab.click(tab.row('b1'));
    tab.one('[data-action="toggle-group"]').click();
    expect(stops()).toEqual(['b1']);
  });

  it('is unfolded by an arrow on its header though no row was touched yet', async () => {
    const tab = await openProjects();
    tab.one('[data-action="toggle-group"]').click();
    expect(stops()).toEqual([GROUP_A]);
    const head = tab.one('[data-group]');
    head.focus();
    tab.key(head, 'ArrowDown');
    expect(tab.one('[data-play]').dataset.folded).toBe('false');
    expect(FakeElement.focused?.dataset.project).toBe('a1');
    expect(stops()).toEqual(['a1']);
  });

  it('is ticked and unfolded by the keys on its header', async () => {
    const tab = await openProjects();
    tab.click(tab.row('b1'));
    tab.click(tab.row('a2'));
    tab.one('[data-action="toggle-group"]').click();
    const head = tab.one('[data-group]');
    tab.key(head, ' ');
    expect(tab.selected()).toEqual(['a1', 'a2', 'a3']);
    tab.key(head, 'ArrowDown');
    expect(tab.one('[data-play]').dataset.folded).toBe('false');
    expect(FakeElement.focused?.dataset.project).toBe('a2');
    expect(stops()).toEqual(['a2']);
  });
});
