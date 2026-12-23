/** Which projects are selected on the Projects tab, by the mouse, the keys and what the list becomes. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryProblem } from '@ord/core';
import { unfold } from '../src/shell/projects/project-groups.ts';
import { FakeElement, allOf } from './fake-dom.ts';
import { LISTED, openProjects } from './several-projects.ts';

afterEach(() => {
  for (const play of allOf(FakeElement.body, '[data-play]')) unfold(play.dataset.play!);
  vi.unstubAllGlobals();
});

const SHIFT = { shiftKey: true };
const CTRL = { ctrlKey: true };

describe('the rows of the Projects tab', () => {
  it('are selected as in a file list: one, one more, and all up to one', async () => {
    const tab = await openProjects();
    tab.click(tab.row('a1'));
    expect(tab.selected()).toEqual(['a1']);
    tab.click(tab.row('a3'), CTRL);
    expect(tab.selected()).toEqual(['a1', 'a3']);
    expect(tab.count()).toBe('2 of 5 selected');
    tab.click(tab.row('b1'), SHIFT);
    expect(tab.selected()).toEqual(['a3', 'b1']);
    tab.click(tab.row('a2').querySelector('input')!);
    expect(tab.selected()).toEqual(['a2', 'a3', 'b1']);
    expect(tab.marked()).toEqual(tab.selected());
    tab.click(tab.one('[data-action="clear-selection"]'));
    expect(tab.selected()).toEqual([]);
    expect(tab.count()).toBe('5 versions · 2 replays');
  });

  it('are ticked by the box of their play and by the box above the list', async () => {
    const tab = await openProjects();
    const all = tab.one('input[data-project-all]') as FakeElement & Record<string, unknown>;
    const group = tab.one('input[data-group-check]') as FakeElement & Record<string, unknown>;
    tab.click(tab.row('a2'));
    expect([group.checked, group.indeterminate]).toEqual([false, true]);
    tab.click(group);
    expect(tab.selected()).toEqual(['a1', 'a2', 'a3']);
    expect([group.checked, all.indeterminate]).toEqual([true, true]);
    tab.click(all);
    expect(tab.selected()).toEqual(LISTED);
    tab.click(all);
    expect(tab.selected()).toEqual([]);
  });

  it('are selected by the keys, which go on from a row to the next', async () => {
    const tab = await openProjects();
    tab.click(tab.row('a1'));
    tab.key(tab.row('a1'), 'ArrowDown');
    expect(tab.selected()).toEqual(['a2']);
    expect(FakeElement.focused).toBe(tab.row('a2'));
    tab.key(tab.row('a2'), 'ArrowDown', SHIFT);
    tab.key(tab.row('a3'), 'ArrowDown', SHIFT);
    expect(tab.selected()).toEqual(['a2', 'a3', 'b1']);
    tab.key(tab.row('b1'), 'ArrowUp', SHIFT);
    expect(tab.selected()).toEqual(['a2', 'a3']);
    tab.key(tab.row('a3'), 'ArrowDown', CTRL);
    tab.key(tab.row('b1'), 'ArrowDown', CTRL);
    expect(tab.selected()).toEqual(['a2', 'a3']);
    tab.key(tab.row('x1'), ' ');
    expect(tab.selected()).toEqual(['a2', 'a3', 'x1']);
    expect(tab.key(tab.row('x1'), 'a', CTRL)).toBe(true);
    expect(tab.selected()).toEqual(LISTED);
    tab.key(tab.row('x1'), 'Escape');
    expect(tab.selected()).toEqual([]);
  });

  it('change the song that is heard only when one is selected alone', async () => {
    const tab = await openProjects();
    tab.heard.length = 0;
    tab.click(tab.row('a1'));
    tab.click(tab.row('b1'), CTRL);
    tab.click(tab.row('a2').querySelector('input')!);
    expect(tab.library.heardProject()?.id).toBe('a1');
    expect(tab.heard).toEqual(['a1']);
    tab.key(tab.row('a2'), 'Escape');
    expect(tab.library.heardProject()).toBeNull();
  });
});

describe('a press on a row of the Projects tab', () => {
  const tick = async (...ids: string[]) => {
    const tab = await openProjects();
    for (const id of ids) tab.click(tab.row(id).querySelector('input')!);
    tab.heard.length = 0;
    return tab;
  };
  const twice = (tab: Awaited<ReturnType<typeof tick>>, target: FakeElement): void => {
    tab.click(target, { detail: 1 });
    tab.click(target, { detail: 2 });
    target.dispatch('dblclick', { shiftKey: false, ctrlKey: false, detail: 2 });
  };

  it('ticks or clears it beside the others once two are selected', async () => {
    const tab = await tick('a1', 'a2', 'a3', 'b1');
    tab.click(tab.row('x1'));
    expect(tab.selected()).toEqual(LISTED);
    expect(tab.marked()).toEqual(LISTED);
    for (const id of ['x1', 'a1', 'a2']) tab.click(tab.row(id));
    expect(tab.selected()).toEqual(['a3', 'b1']);
    tab.click(tab.row('a3'));
    expect(tab.selected()).toEqual(['b1']);
    expect(tab.heard).toEqual([]);
    tab.click(tab.row('a3'));
    expect(tab.selected()).toEqual(['a3']);
    expect(tab.heard).toEqual(['a3']);
  });

  it.each([[[]], [['a2']], [['a1', 'a2']], [LISTED]])(
    'leaves %j selected below or beside the rows',
    async (before) => {
      const tab = await tick(...before);
      tab.click(tab.one('[id="project-list"]'));
      expect(tab.selected()).toEqual(before);
      expect(tab.heard).toEqual([]);
    },
  );

  it.each([[[]], [['a2']], [['a1', 'a2']], [LISTED]])(
    'opens it when doubled, with %j selected as before',
    async (before) => {
      const tab = await tick(...before);
      twice(tab, tab.row('a1'));
      expect(tab.toasts()).toHaveLength(1);
      expect(tab.selected()).toEqual(before);
      expect(tab.marked()).toEqual(before);
    },
  );

  it.each([
    ['none', []],
    ['another', ['a2']],
    ['the same', ['b1']],
    ['several', ['a2', 'a3']],
  ])(
    'gives the song back to the one heard before a double click, with %s ticked',
    async (_name, ticked) => {
      for (const target of ['[data-project="a1"]', '[data-group]']) {
        const tab = await openProjects();
        tab.click(tab.row('b1'));
        tab.click(tab.row('b1').querySelector('input')!);
        for (const id of ticked) tab.click(tab.row(id).querySelector('input')!);
        twice(tab, tab.one(target));
        expect(tab.library.heardProject()?.id).toBe('b1');
        expect(tab.heard.at(-1)).toBe('b1');
      }
    },
  );

  it('leaves no song after a double click where none was heard', async () => {
    const tab = await tick('a2');
    twice(tab, tab.row('a1'));
    expect(tab.library.heardProject()).toBeNull();
    expect(tab.heard).toEqual(['a1', null]);
  });

  it('ticks or clears all of a play on its head once two are selected', async () => {
    const tab = await tick('b1', 'x1');
    const head = tab.one('[data-group]');
    tab.click(head);
    expect(tab.selected()).toEqual(LISTED);
    expect(FakeElement.focused).toBe(tab.row('a1'));
    tab.click(head);
    expect(tab.selected()).toEqual(['b1', 'x1']);
    expect(tab.heard).toEqual([]);
    twice(tab, head);
    expect(tab.selected()).toEqual(['b1', 'x1']);
    expect(tab.one('[data-play]').dataset.folded).toBe('true');
  });

  it.each([[[]], [['b1']], [['a2']]])(
    'folds a play when its head is doubled, with %j selected as before',
    async (before) => {
      const tab = await tick(...before);
      twice(tab, tab.one('[data-group]'));
      expect(tab.selected()).toEqual(before);
      expect(tab.marked()).toEqual(before);
      expect(tab.one('[data-play]').dataset.folded).toBe('true');
    },
  );

  it('shows what a press on the head of a play selected, and how many', async () => {
    const tab = await tick('b1');
    const head = tab.one('[data-group]');
    tab.click(head);
    expect([tab.marked(), tab.count()]).toEqual([['a1'], '1 of 5 selected']);
    tab.click(tab.row('b1').querySelector('input')!);
    tab.click(head);
    expect([tab.marked(), tab.count()]).toEqual([['a1', 'a2', 'a3', 'b1'], '4 of 5 selected']);
  });

  it('takes the version that opens alone on the head of a play with one or none selected', async () => {
    const tab = await tick('b1');
    tab.click(tab.one('[data-group]'));
    expect(tab.selected()).toEqual(['a1']);
    expect(tab.heard).toEqual(['a1']);
  });
});

describe('what stays selected', () => {
  it('is what the search keeps: a project it hides is not selected when it is back', async () => {
    const tab = await openProjects();
    tab.click(tab.one('input[data-project-all]'));
    tab.library.setShown(true, 'song b');
    expect(tab.selected()).toEqual(['b1']);
    expect(tab.count()).toBe('1 of 1 selected');
    tab.library.setShown(true, '');
    expect(tab.selected()).toEqual(['b1']);
    expect(tab.marked()).toEqual(['b1']);
  });

  it('counts the versions of a folded play, and says so on its box', async () => {
    const tab = await openProjects();
    tab.click(tab.row('a2'));
    tab.one('[data-action="toggle-group"]').click();
    expect(tab.selected()).toEqual(['a2']);
    const group = tab.one('input[data-group-check]') as FakeElement & Record<string, unknown>;
    expect(group.indeterminate).toBe(true);
    expect(tab.count()).toBe('1 of 5 selected');
    // The keys open the play again rather than going to rows that cannot be seen.
    tab.key(tab.row('b1'), 'ArrowUp');
    expect(tab.one('[data-play]').dataset.folded).toBe('false');
    expect(tab.selected()).toEqual(['a3']);
  });

  it('is kept when the list is read again, without a project deleted elsewhere', async () => {
    const tab = await openProjects();
    tab.click(tab.row('a1'));
    tab.click(tab.row('a2'), CTRL);
    tab.click(tab.row('b1'), CTRL);
    await tab.goneElsewhere('a2');
    expect(tab.selected()).toEqual(['a1', 'b1']);
    expect(tab.marked()).toEqual(['a1', 'b1']);
    expect(tab.count()).toBe('2 of 4 selected');
  });
});

describe('the menu of a right-click on a project', () => {
  const rightClick = (row: FakeElement): void => {
    vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
    row.dispatch('contextmenu', { clientX: 10, clientY: 10 });
  };

  it('acts on everything selected when the row is part of it', async () => {
    const tab = await openProjects();
    tab.click(tab.row('a1'));
    tab.click(tab.row('b1'), CTRL);
    rightClick(tab.row('b1'));
    expect(tab.selected()).toEqual(['a1', 'b1']);
    const remove = tab.one('[data-item="delete-selected"]');
    expect(remove.textContent).toContain('Delete 2 projects…');
    remove.click();
    expect(tab.named('confirm-delete')).toEqual(['a1', 'b1']);
  });

  it('acts on the row alone when it was not selected', async () => {
    const tab = await openProjects();
    tab.click(tab.row('a1'));
    tab.click(tab.row('a3'), CTRL);
    rightClick(tab.row('b1'));
    expect(tab.selected()).toEqual(['b1']);
    expect(tab.heard.at(-1)).toBe('b1');
    tab.settings.confirmDelete = false;
    tab.one('[data-item="delete-project"]').click();
    await tab.settled();
    expect(tab.called('projects.delete')).toEqual(['b1']);
  });
});

describe('while the projects cannot be read', () => {
  const PROJECTS = '/mine/projects';
  const awayWith = (...away: string[]): LibraryProblem => ({
    kind: 'folderAway',
    folder: away[0]!,
    place: '/disk',
    away,
  });
  const SENTENCE = 'Your projects cannot be read while the folder of your projects is away.';

  it('says so in place of an empty list, until they are back', async () => {
    const tab = await openProjects(false);
    const list = tab.one('[id="project-list"]');
    const all = tab.one('[data-project-all]').parentElement!;
    expect(list.textContent).toBe(SENTENCE);
    expect(all.hidden).toBe(true);
    tab.library.setShown(true, 'words');
    expect(list.textContent).toBe(SENTENCE);
    tab.unreachable.list = false;
    await tab.listAgain();
    expect(all.hidden).toBe(false);
    tab.library.setShown(true, '');
    expect(tab.row('a1')).toBeDefined();
  });

  it('leaves it to the notice when that is about their folder', async () => {
    const tab = await openProjects(false, awayWith(PROJECTS, '/mine/skins'));
    expect(tab.problems).toContainEqual(awayWith(PROJECTS, '/mine/skins'));
    expect(tab.one('[id="project-list"]').textContent).toBe(SENTENCE);
    expect(tab.toasts()).toEqual([]);
  });

  it('names their folder in the tab when the notice is about another', async () => {
    const tab = await openProjects(false, awayWith('/mine/assets', PROJECTS));
    expect(tab.one('[id="project-list"]').textContent).toBe(`${SENTENCE}${PROJECTS}`);
    expect(tab.toasts()).toEqual([]);
  });

  it('names it in a toast when the list read before stays, until it is read again', async () => {
    const tab = await openProjects();
    tab.unreachable.list = true;
    tab.state.problem = awayWith('/mine/assets', PROJECTS);
    await tab.listAgain();
    expect(tab.row('a1')).toBeDefined();
    expect(tab.toasts()).toEqual([expect.stringContaining(PROJECTS)]);
    tab.unreachable.list = false;
    await tab.listAgain();
    expect(tab.toasts()).toEqual([]);
  });

  it('leaves the notice as it is when what is wrong cannot be asked', async () => {
    const tab = await openProjects(false, awayWith(PROJECTS));
    const before = [...tab.problems];
    tab.failures.set('library.problem undefined', ['INTERNAL', 'No answer.']);
    await tab.listAgain();
    expect(tab.called('library.problem').length).toBeGreaterThan(before.length);
    expect(tab.problems).toEqual(before);
    expect(tab.toasts()).toHaveLength(1);
  });

  it('tells of a library that is gone altogether, once', async () => {
    const tab = await openProjects(false, awayWith('/mine/assets'));
    await tab.listAgain();
    expect(tab.toasts()).toHaveLength(1);
    tab.unreachable.list = false;
    await tab.listAgain();
    expect(tab.toasts()).toEqual([]);
  });
});
