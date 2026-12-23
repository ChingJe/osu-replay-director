/** Deleting the selected projects: which are asked about, which go, and what is said of those that stay. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeElement } from './fake-dom.ts';
import { openProjects } from './several-projects.ts';

afterEach(() => vi.unstubAllGlobals());

const CTRL = { ctrlKey: true };
const ASKED = 'confirm-delete';

describe('deleting the selected projects', () => {
  it('names each of them first, and deletes those and no other version', async () => {
    const tab = await openProjects();
    const read = tab.called('projects.list').length;
    tab.settings.exporting = true;
    tab.click(tab.row('a1'));
    tab.click(tab.row('a3'), CTRL);
    tab.library.tab.deleteSelected();
    const dialog = tab.one(`[data-dialog="${ASKED}"]`);
    expect(dialog.textContent).toContain('Delete 2 projects?');
    expect(dialog.textContent).toContain('The videos in the export queue are still made.');
    expect(tab.named(ASKED)).toEqual(['a1', 'a3']);
    expect(tab.called('projects.delete')).toEqual([]);
    await tab.press(ASKED, 'confirm');
    expect(tab.called('projects.delete')).toEqual(['a1', 'a3']);
    expect(tab.kept()).toEqual(['a2', 'b1', 'x1']);
    expect(tab.toasts()).toEqual([
      expect.stringContaining('“Cut a1” and “Cut a3” moved to the trash.'),
    ]);
    // The list was read once for the two.
    expect(tab.called('projects.list')).toHaveLength(read + 1);
    expect(tab.selected()).toEqual([]);
  });

  it.each([
    { name: 'the row after them, in the next group', from: 'a1', to: 'a3', next: 'b1' },
    { name: 'the row after them, when extended upwards', from: 'a3', to: 'a2', next: 'b1' },
    { name: 'the row after them across groups', from: 'a3', to: 'b1', next: 'x1' },
    { name: 'the row before them, at the end of the list', from: 'b1', to: 'x1', next: 'a3' },
  ])('gives the focus to $name', async ({ from, to, next }) => {
    const tab = await openProjects();
    tab.settings.confirmDelete = false;
    tab.row(from).focus();
    tab.click(tab.row(from));
    tab.row(to).focus();
    tab.click(tab.row(to), { shiftKey: true });
    tab.library.tab.deleteSelected();
    await tab.settled();
    expect(FakeElement.focused?.dataset.project).toBe(next);
    expect(tab.row(next).getAttribute('tabindex')).toBe('0');
  });

  it('gives the focus to the next row after a group was deleted by its box', async () => {
    const tab = await openProjects();
    tab.settings.confirmDelete = false;
    const box = tab.one('input[data-group-check]');
    box.focus();
    tab.click(box);
    tab.library.tab.deleteSelected();
    await tab.settled();
    expect(FakeElement.focused?.dataset.project).toBe('b1');
  });

  it('gives the focus to the next row after a group was deleted by the button above', async () => {
    const tab = await openProjects();
    tab.settings.confirmDelete = false;
    tab.click(tab.one('input[data-group-check]'));
    const button = tab.one('[data-action="delete-selected"]');
    button.focus();
    button.click();
    await tab.settled();
    expect(FakeElement.focused?.dataset.project).toBe('b1');
  });

  it('deletes nothing when it is cancelled', async () => {
    const tab = await openProjects();
    tab.click(tab.one('input[data-project-all]'));
    tab.library.tab.deleteSelected();
    await tab.press(ASKED, 'cancel');
    expect(tab.kept()).toHaveLength(5);
    expect(tab.selected()).toHaveLength(5);
  });

  it('does not ask when the setting is off, which the dialog can turn off', async () => {
    const tab = await openProjects();
    tab.click(tab.row('b1'));
    tab.library.tab.deleteSelected();
    Object.assign(tab.one('[data-field="dont-ask"]'), { checked: true });
    await tab.press(ASKED, 'confirm');
    expect(tab.settings.confirmDelete).toBe(false);
    expect(tab.toasts()[0]).toContain('“Cut b1” moved to the trash.');
    tab.click(tab.row('x1'));
    tab.library.tab.deleteSelected();
    expect(tab.open(ASKED)).toBe(false);
    await tab.settled();
    expect(tab.kept()).toEqual(['a1', 'a2', 'a3']);
    expect(tab.toasts()[0]).toContain('“x1.json” moved to the trash.');
    tab.click(tab.one('input[data-project-all]'));
    tab.library.tab.deleteSelected();
    await tab.settled();
    expect(tab.toasts()[0]).toContain('“Cut a1” and 2 more moved to the trash.');
  });

  it('goes on past one that stays, says why, and keeps it selected', async () => {
    const tab = await openProjects();
    tab.failures.set('projects.delete a2', ['IN_USE', 'Its file is open.']);
    tab.failures.set('projects.delete a3', ['NOT_FOUND', 'Deleted elsewhere.']);
    tab.click(tab.one('input[data-group-check]'));
    tab.library.tab.deleteSelected();
    await tab.press(ASKED, 'confirm');
    expect(tab.called('projects.delete')).toEqual(['a1', 'a2', 'a3']);
    expect(tab.toasts()).toEqual([
      expect.stringContaining(
        '“Cut a1” moved to the trash. “Cut a3” was already deleted. “Cut a2” was not deleted: Its file is open.',
      ),
    ]);
    expect(tab.selected()).toContain('a2');
    expect(tab.selected()).not.toContain('a1');
  });

  it('keeps what it could not reach selected, and says nothing of it was deleted', async () => {
    const tab = await openProjects();
    const why = 'The library folder cannot be reached.';
    for (const id of ['a2', 'a3']) {
      tab.failures.set(`projects.delete ${id}`, ['FOLDER_UNREACHABLE', why]);
    }
    tab.click(tab.one('input[data-group-check]'));
    tab.library.tab.deleteSelected();
    // The drive goes after the first one: the list cannot be read again either.
    tab.unreachable.list = true;
    await tab.press(ASKED, 'confirm');
    const text = tab.one('[data-dialog="projects-not-deleted"]').textContent;
    expect(text).toContain('“Cut a1” moved to the trash.');
    expect(tab.named('projects-not-deleted')).toEqual(['a2', 'a3']);
    expect(tab.selected()).toEqual(['a2', 'a3']);
    expect(tab.marked()).toEqual(['a2', 'a3']);
    expect(tab.problems).toHaveLength(1);
    expect(tab.errors).toEqual([]);
  });

  it('does not say it deleted what was already gone', async () => {
    const tab = await openProjects();
    tab.failures.set('projects.delete a1', ['NOT_FOUND', 'That project is not there.']);
    tab.failures.set('projects.delete a2', ['NOT_FOUND', 'That project is not there.']);
    tab.click(tab.row('a1'));
    tab.library.tab.deleteSelected();
    await tab.press(ASKED, 'confirm');
    expect(tab.toasts()).toEqual([expect.stringContaining('“Cut a1” was already deleted.')]);
    tab.click(tab.row('a2'));
    tab.click(tab.row('a3'), CTRL);
    tab.library.tab.deleteSelected();
    await tab.press(ASKED, 'confirm');
    expect(tab.toasts()[0]).toContain('“Cut a2” was already deleted.');
    expect(tab.toasts()[0]).not.toContain('2 projects');
  });

  it('goes on after the library is left, and still tells what stayed', async () => {
    const leaveWhileDeleting = async (failures: [string, string][]) => {
      const tab = await openProjects();
      for (const [id, why] of failures) tab.failures.set(`projects.delete ${id}`, ['IN_USE', why]);
      tab.settings.confirmDelete = false;
      tab.click(tab.one('input[data-project-all]'));
      const read = tab.called('projects.list').length;
      tab.library.tab.deleteSelected();
      tab.library.dispose();
      await tab.settled();
      expect(tab.called('projects.delete')).toHaveLength(5);
      expect(tab.called('projects.list')).toHaveLength(read);
      expect(tab.open('projects-not-deleted')).toBe(false);
      return tab.toasts();
    };
    expect(await leaveWhileDeleting([])).toEqual([]);
    expect(await leaveWhileDeleting([['a2', 'It is open.']])).toEqual([
      '“Cut a1” and 3 more moved to the trash. “Cut a2” was not deleted: It is open.',
    ]);
    expect(
      await leaveWhileDeleting([
        ['a1', 'It is open.'],
        ['a2', 'It is open.'],
        ['x1', 'No trash.'],
      ]),
    ).toEqual([
      '“Cut a3” and “Cut b1” moved to the trash. “Cut a1” and 2 more were not deleted: It is open. No trash.',
    ]);
  });

  it('deletes nothing more while it is deleting', async () => {
    const tab = await openProjects();
    tab.settings.confirmDelete = false;
    tab.click(tab.row('a1'));
    tab.library.tab.deleteSelected();
    tab.click(tab.row('a2'));
    tab.library.tab.deleteSelected();
    await tab.settled();
    expect(tab.called('projects.delete')).toEqual(['a1']);
    tab.library.tab.deleteSelected();
    await tab.settled();
    expect(tab.called('projects.delete')).toEqual(['a1', 'a2']);
  });

  it('lists the ones that stay with the reason of each', async () => {
    const tab = await openProjects();
    tab.failures.set('projects.delete a1', ['IN_USE', 'Its file is open.']);
    tab.failures.set('projects.delete x1', ['WRITE_FAILED', 'No trash.']);
    tab.click(tab.one('input[data-project-all]'));
    tab.library.tab.deleteSelected();
    await tab.press(ASKED, 'confirm');
    expect(tab.named('projects-not-deleted')).toEqual(['a1', 'x1']);
    const text = tab.one('[data-dialog="projects-not-deleted"]').textContent;
    for (const part of [
      '“Cut a2” and 2 more moved to the trash.',
      'Cut a1',
      'Its file is open.',
      'x1.json',
      'No trash.',
    ])
      expect(text).toContain(part);
    expect(tab.kept()).toEqual(['a1', 'x1']);
    expect(tab.selected()).toEqual(['a1', 'x1']);
  });
});
