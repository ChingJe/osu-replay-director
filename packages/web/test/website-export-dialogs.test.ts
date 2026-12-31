/** The website data a project keeps, in the two export dialogs. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectExportPlan } from '@ord/core';
import { exportProject } from '../src/shell/projects/export-project-dialog.ts';
import { PLAN, openProjects } from './several-projects.ts';
import type { FakeElement } from './fake-dom.ts';

const settleSaves = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../src/project/save-guard.ts', () => ({ settleSaves }));

afterEach(() => vi.unstubAllGlobals());

const NOTE = 'Names, scores and avatars of the players on the leaderboards';
const NAMED_ONLY =
  'Tick what the file takes along. A picture, video or sound that is not ticked is only named in the file: it shows as missing where the project is opened, and can be pointed to a file with Replace file….';
const DATA_LEFT = 'Website data that is not ticked is not in the file.';
const MB = 1024 * 1024;

/** The dialogs set `checked` on their boxes, which the fake document does not declare. */
const ticked = (element: FakeElement) => element as FakeElement & { checked: boolean };

const HAD_AT = new Date(2026, 11, 22, 12).getTime();

const keeping = (bytes: number, pictureBytes = bytes, picturePixels = 0): ProjectExportPlan => ({
  ...PLAN,
  website: { fetchedAt: HAD_AT, bytes, pictureBytes, picturePixels },
});

async function openOne(plan: ProjectExportPlan) {
  const tab = await openProjects(true, null, { a1: plan });
  await exportProject({ id: 'a1', meta: null });
  await tab.settled();
  const dialog = () => tab.one('[data-dialog="export-project"]');
  return {
    tab,
    dialog,
    box: () => ticked(tab.one('input[data-pack-website]')),
    row: () => tab.one('input[data-pack-website]').parentElement!,
    total: () => tab.one('[data-pack-total]').textContent,
    async sent() {
      await tab.press('export-project', 'export');
      return tab.calls.at(-1)!.request.pack;
    },
  };
}

describe('the export dialog of one project', () => {
  it('has a ticked row for the data it keeps, with its date and size', async () => {
    const one = await openOne(keeping(2 * MB));
    expect(one.row().textContent).toContain('Website data of 22 Dec 2026');
    expect(one.row().textContent).toContain(NOTE);
    expect(one.row().textContent).toContain('2.0 MB');
    expect(one.box().checked).toBe(true);
    expect(one.total()).toBe('Total: 2.0 MB (and the project)');
    expect(await one.sent()).toMatchObject({ website: true });
  });

  it('says above the rows what one that is not ticked means, for the data only with its row', async () => {
    const kept = await openOne(keeping(MB));
    expect(kept.dialog().textContent).toContain(`${NAMED_ONLY} ${DATA_LEFT}`);
    const none = await openOne(PLAN);
    expect(none.dialog().textContent).toContain(NAMED_ONLY);
    expect(none.dialog().textContent).not.toContain(DATA_LEFT);
  });

  it('leaves it out when unticked', async () => {
    const one = await openOne(keeping(2 * MB));
    const box = one.box();
    box.checked = false;
    box.dispatch('change', {});
    expect(one.total()).toBe('Total: 100 bytes (and the project)');
    expect(await one.sent()).toMatchObject({ website: false, replays: [expect.any(String)] });
  });

  it('has no such row without kept data', async () => {
    const one = await openOne(PLAN);
    expect(one.dialog().textContent).not.toContain('Website data');
    expect(await one.sent()).toMatchObject({ website: false });
  });

  it('cannot tick it with more than 300 MB of pictures, and says why', async () => {
    const one = await openOne(keeping(302 * MB, 301 * MB));
    expect(one.box().disabled).toBe(true);
    expect(one.box().checked).toBe(false);
    expect(one.row().textContent).toContain('Over 300 MB of website pictures: too large to pack');
    expect(await one.sent()).toMatchObject({ website: false });
  });

  it('cannot tick it with more than 400 million pixels of pictures, and says why', async () => {
    const one = await openOne(keeping(2 * MB, MB, 400_000_001));
    expect(one.box().disabled).toBe(true);
    expect(one.box().checked).toBe(false);
    expect(one.row().textContent).toContain(
      'Over 400 million pixels of website pictures: too large to pack',
    );
    expect(one.total()).toBe('Total: 100 bytes (and the project)');
    expect(await one.sent()).toMatchObject({ website: false });
  });

  it('can tick it with exactly 400 million pixels', async () => {
    const one = await openOne(keeping(2 * MB, MB, 400_000_000));
    expect(one.box().disabled).toBe(false);
    expect(await one.sent()).toMatchObject({ website: true });
  });
});

const DIALOG = 'export-projects';

async function openSeveral(plans: Record<string, ProjectExportPlan>) {
  const tab = await openProjects(true, null, plans);
  tab.click(tab.one('input[data-project-all]'));
  tab.one('[data-action="export-selected"]').click();
  await tab.settled();
  const packs = async () => {
    await tab.press(DIALOG, 'export');
    return Object.fromEntries(
      tab.calls
        .filter((call) => call.channel === 'projects.exportInto')
        .map((call) => [call.request.id, (call.request.pack as { website: boolean }).website]),
    );
  };
  return { tab, packs, text: () => tab.one(`[data-dialog="${DIALOG}"]`).textContent };
}

describe('the export dialog of several projects', () => {
  it('has the row once, ticked, with the size of all, when one of them keeps data', async () => {
    const several = await openSeveral({ a2: keeping(MB), b1: keeping(2 * MB) });
    const boxes = ticked(several.tab.one('input[data-take="website"]'));
    expect(boxes.checked).toBe(true);
    const row = boxes.parentElement!.textContent;
    expect(row).toContain('Website data');
    expect(row).not.toContain('2026');
    expect(row).toContain(NOTE);
    expect(row).toContain('3.0 MB');
    expect(several.text().split(NOTE)).toHaveLength(2);
    expect(await several.packs()).toEqual({ a1: false, a2: true, a3: false, b1: true });
  });

  it('packs none of it when unticked', async () => {
    const several = await openSeveral({ a2: keeping(MB) });
    const box = ticked(several.tab.one('input[data-take="website"]'));
    box.checked = false;
    box.dispatch('change', {});
    expect(await several.packs()).toEqual({ a1: false, a2: false, a3: false, b1: false });
  });

  it('has no such row when none keeps data', async () => {
    const several = await openSeveral({});
    expect(several.text()).not.toContain('Website data');
  });

  it('names the projects whose pictures are over 300 MB, and packs the others’', async () => {
    const several = await openSeveral({ a2: keeping(302 * MB, 301 * MB), b1: keeping(MB) });
    expect(several.text()).toContain(
      'Over 300 MB of website pictures, so no website data is packed for: Cut a2.',
    );
    expect(await several.packs()).toEqual({ a1: false, a2: false, a3: false, b1: true });
  });

  it('names the projects over each bound apart', async () => {
    const several = await openSeveral({
      a1: keeping(302 * MB, 301 * MB),
      a2: keeping(MB, MB, 400_000_001),
      b1: keeping(MB),
    });
    expect(several.text()).toContain(
      'Over 300 MB of website pictures, so no website data is packed for: Cut a1.',
    );
    expect(several.text()).toContain(
      'Over 400 million pixels of website pictures, so no website data is packed for: Cut a2.',
    );
    expect(await several.packs()).toEqual({ a1: false, a2: false, a3: false, b1: true });
  });
});
