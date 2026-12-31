/** Exporting the selected projects into one folder: what is written, left out, cancelled and told. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openProjects } from './several-projects.ts';

const settleSaves = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../src/project/save-guard.ts', () => ({ settleSaves }));

afterEach(() => vi.unstubAllGlobals());

const DIALOG = 'export-projects';
const DONE = 'projects-exported';

async function openExport() {
  const tab = await openProjects();
  tab.click(tab.one('input[data-project-all]'));
  tab.one('[data-action="export-selected"]').click();
  await tab.settled();
  return tab;
}

describe('exporting the selected projects', () => {
  it('asks for one folder and writes each that can be read into it', async () => {
    const tab = await openExport();
    const dialog = tab.one(`[data-dialog="${DIALOG}"]`);
    expect(dialog.textContent).toContain('Export 4 projects');
    expect(tab.one('.is-out').dataset.named).toBe('x1');
    expect(tab.one('[data-pack-total]').textContent).toContain('in 4 files · 1 left out');
    await tab.press(DIALOG, 'export');
    expect(tab.called('projects.pickExportFolder')).toHaveLength(1);
    expect(tab.called('projects.exportInto')).toEqual(['a1', 'a2', 'a3', 'b1']);
    expect(tab.calls.at(-1)!.request).toEqual({
      id: 'b1',
      pack: { assets: [], replays: ['b'.repeat(32)], beatmapSet: false, website: false },
      folder: 'folder',
    });
    expect(tab.open(DIALOG)).toBe(false);
    expect(tab.toasts()).toEqual([expect.stringContaining('Exported 4 projects to /out.')]);
  });

  it('goes on past one that fails and names it with the reason', async () => {
    const tab = await openExport();
    tab.failures.set('projects.exportInto a2', ['NO_SPACE', 'The drive is full.']);
    await tab.press(DIALOG, 'export');
    expect(tab.called('projects.exportInto')).toEqual(['a1', 'a2', 'a3', 'b1']);
    expect(tab.named(DONE)).toEqual(['a2']);
    const text = tab.one(`[data-dialog="${DONE}"]`).textContent;
    expect(text).toContain('Exported 3 of 4 projects');
    expect(text).toContain('The drive is full.');
  });

  it('stops after the file being written when it is cancelled, and names the rest', async () => {
    const tab = await openExport();
    tab.one(`[data-dialog="${DIALOG}"] [data-action="export"]`).click();
    for (let turn = 0; turn < 60 && tab.called('projects.exportInto').length < 2; turn++)
      await Promise.resolve();
    await tab.press(DIALOG, 'cancel');
    expect(tab.called('projects.exportInto')).toEqual(['a1', 'a2']);
    expect(tab.named(DONE)).toEqual(['a3', 'b1']);
  });

  it('writes nothing when the changes of the page could not be saved', async () => {
    settleSaves.mockResolvedValueOnce(false);
    const tab = await openExport();
    expect(tab.open(DIALOG)).toBe(false);
    expect(tab.toasts()).toEqual([expect.stringContaining('Your changes are still being saved')]);
  });

  it('leaves out a project that cannot be read for the export, and writes the others', async () => {
    const tab = await openProjects();
    tab.failures.set('projects.exportPlan a1', ['NOT_FOUND', 'It is gone.']);
    tab.click(tab.one('input[data-group-check]'));
    tab.one('[data-action="export-selected"]').click();
    await tab.settled();
    expect(tab.one('.is-out').dataset.named).toBe('a1');
    await tab.press(DIALOG, 'export');
    expect(tab.called('projects.exportInto')).toEqual(['a2', 'a3']);
  });
});
