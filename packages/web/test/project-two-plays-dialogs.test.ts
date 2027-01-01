/** A project of two plays in the dialogs that export and import it. Every player here is made up. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectExportPlan, ProjectImportPreview, ProjectReplayNamed } from '@ord/core';
import { exportProject } from '../src/shell/projects/export-project-dialog.ts';
import { openImportProjectDialog } from '../src/shell/projects/project-dialogs.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { PLAN, openProjects } from './several-projects.ts';

const settleSaves = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../src/project/save-guard.ts', () => ({ settleSaves }));

afterEach(() => vi.unstubAllGlobals());

const MB = 1024 * 1024;
const FIRST = 'a'.repeat(32);
const SECOND = 'b'.repeat(32);

/** The dialogs set these on their boxes, which the fake document does not declare. */
const ticked = (element: FakeElement) => element as FakeElement & { checked: boolean };

function replayOf(
  hash: string,
  player: string,
  mods: string[] = [],
  known = true,
): ProjectReplayNamed {
  return {
    hash,
    player,
    replay: known
      ? {
          playerName: player,
          mods: mods.map((acronym) => ({ acronym })),
          client: 'stable',
          counts: { n300: 10, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
          timestamp: 1_700_000_000_000,
        }
      : null,
  };
}

const HASH_OF_ONE = PLAN.replays[0]!.hash;

const planOf = (
  first: ProjectReplayNamed,
  second: ProjectReplayNamed,
  bytes: [number | null, number | null] = [MB, 2 * MB],
): ProjectExportPlan => ({
  ...PLAN,
  replays: [
    { ...first, bytes: bytes[0] },
    { ...second, bytes: bytes[1] },
  ],
});

const PAIR = planOf(replayOf(FIRST, 'Nobody Alpha'), replayOf(SECOND, 'Nobody Bravo'));

async function openOne(plan: ProjectExportPlan) {
  const tab = await openProjects(true, null, { a1: plan });
  await exportProject({ id: 'a1', meta: null });
  await tab.settled();
  const dialog = () => tab.one('[data-dialog="export-project"]');
  const boxes = () => allOf(dialog(), 'input[data-pack-replay]').map(ticked);
  return {
    tab,
    dialog,
    boxes,
    rows: () => boxes().map((box) => box.parentElement!.textContent),
    total: () => tab.one('[data-pack-total]').textContent,
    async sent() {
      await tab.press('export-project', 'export');
      const call = tab.calls.find(({ channel }) => channel === 'projects.exportFile')!;
      return (call.request.pack as { replays: string[] }).replays;
    },
  };
}

describe('the export dialog of a project of two plays', () => {
  it('has a ticked row for each replay, named by its player', async () => {
    const one = await openOne(PAIR);
    expect(one.rows()).toEqual([
      expect.stringContaining('The replay of Nobody Alpha'),
      expect.stringContaining('The replay of Nobody Bravo'),
    ]);
    expect(one.boxes().map((box) => box.checked)).toEqual([true, true]);
    expect(one.dialog().textContent).toContain('Nobody Alpha vs Nobody Bravo');
    expect(one.total()).toBe('Total: 3.0 MB (and the project)');
    expect(await one.sent()).toEqual([FIRST, SECOND]);
  });

  it('takes each along on its own', async () => {
    const one = await openOne(PAIR);
    const [first] = one.boxes();
    first!.checked = false;
    first!.dispatch('change', {});
    expect(one.boxes().map((box) => box.checked)).toEqual([false, true]);
    expect(one.total()).toBe('Total: 2.0 MB (and the project)');
    expect(await one.sent()).toEqual([SECOND]);
  });

  it('cannot tick a replay over the limit, says why, and takes the other', async () => {
    const one = await openOne(
      planOf(replayOf(FIRST, 'Nobody Alpha'), replayOf(SECOND, 'Nobody Bravo'), [33 * MB, MB]),
    );
    expect(one.boxes().map((box) => [box.checked, box.disabled])).toEqual([
      [false, true],
      [true, false],
    ]);
    expect(one.rows()[0]).toContain('too large');
    expect(await one.sent()).toEqual([SECOND]);
  });

  it('has no row for a replay that cannot be read', async () => {
    const one = await openOne(
      planOf(replayOf(FIRST, 'Nobody Alpha', [], false), replayOf(SECOND, 'Nobody Bravo'), [
        null,
        MB,
      ]),
    );
    expect(one.rows()).toEqual([expect.stringContaining('The replay of Nobody Bravo')]);
    expect(await one.sent()).toEqual([SECOND]);
  });

  it('tells two replays of one player apart by what differs', async () => {
    const one = await openOne(
      planOf(replayOf(FIRST, 'Nobody Alpha'), replayOf(SECOND, 'Nobody Alpha', ['HR'])),
    );
    expect(one.rows()).toEqual([
      expect.stringContaining('The replay of Nobody Alpha · NM'),
      expect.stringContaining('The replay of Nobody Alpha · HR'),
    ]);
    expect(one.dialog().textContent).toContain('Nobody Alpha · NM vs Nobody Alpha · HR');
  });

  it('names a player without a name as the library does', async () => {
    const one = await openOne(
      planOf(replayOf(FIRST, '', [], false), replayOf(SECOND, 'Nobody Bravo')),
    );
    expect(one.rows()[0]).toContain('The replay of Unknown player');
  });

  it('tells two replays of one player apart when one cannot be read', async () => {
    const one = await openOne(
      planOf(replayOf(FIRST, 'Nobody Alpha', [], false), replayOf(SECOND, 'Nobody Alpha', ['HR']), [
        null,
        MB,
      ]),
    );
    expect(one.rows()).toEqual([expect.stringContaining('The replay of Nobody Alpha · HR')]);
    expect(one.dialog().textContent).toContain('Nobody Alpha vs Nobody Alpha · HR');
  });

  it.each([
    ['Nobody Alpha', 'Nobody Bravo', 'Nobody Bravo'],
    ['Nobody Alpha', '', 'Unknown player'],
    ['Nobody Alpha', 'Nobody Alpha', 'Nobody Alpha · HR'],
  ])('says whose replay could not be read: %s and %s', async (first, second, named) => {
    const one = await openOne(
      planOf(replayOf(FIRST, first), replayOf(SECOND, second, second === first ? ['HR'] : [])),
    );
    one.tab.answers.set('projects.exportFile a1', { unread: [SECOND] });
    await one.sent();
    expect(one.tab.toasts()).toContainEqual(
      expect.stringContaining(
        `The replay of ${named} could not be read, so it is not in the file.`,
      ),
    );
  });

  it('leaves the row of a project of one as it was', async () => {
    const one = await openOne(PLAN);
    expect(one.rows()).toEqual([expect.stringContaining('The replay')]);
    expect(one.rows()[0]).not.toContain('The replay of');
    expect(one.dialog().textContent).not.toContain(' vs ');
    one.tab.answers.set('projects.exportFile a1', { unread: [HASH_OF_ONE] });
    await one.sent();
    expect(one.tab.toasts()).toContainEqual(
      expect.stringContaining('The replay could not be read, so it is not in the file.'),
    );
  });
});

describe('the export dialog of several projects, one of two plays', () => {
  it('counts both replays and packs them in that project’s file', async () => {
    const tab = await openProjects(true, null, { a2: PAIR });
    tab.click(tab.one('input[data-project-all]'));
    tab.one('[data-action="export-selected"]').click();
    await tab.settled();
    expect(tab.one('[data-dialog="export-projects"]').textContent).toContain('5 replays');
    await tab.press('export-projects', 'export');
    const sent = tab.calls.filter((call) => call.channel === 'projects.exportInto');
    expect(sent.map((call) => (call.request.pack as { replays: string[] }).replays)).toEqual([
      [SECOND],
      [FIRST, SECOND],
      [SECOND],
      [SECOND],
    ]);
  });

  it('neither sends nor counts a replay over the limit', async () => {
    const large = planOf(replayOf(FIRST, 'Nobody Alpha'), replayOf(SECOND, 'Nobody Bravo'), [
      33 * MB,
      MB,
    ]);
    const tab = await openProjects(true, null, { a2: large });
    tab.click(tab.one('input[data-project-all]'));
    tab.one('[data-action="export-selected"]').click();
    await tab.settled();
    expect(tab.one('[data-pack-total]').textContent).toContain(
      'Total: 1.0 MB (and the projects) in 4 files',
    );
    await tab.press('export-projects', 'export');
    const sent = tab.calls.filter(
      (call) => call.channel === 'projects.exportInto' && call.request.id === 'a2',
    );
    expect((sent[0]!.request.pack as { replays: string[] }).replays).toEqual([SECOND]);
  });

  it('says in the result whose replay could not be read', async () => {
    const tab = await openProjects(true, null, { a2: PAIR });
    tab.answers.set('projects.exportInto a2', {
      unread: [SECOND],
      notices: ['The beatmap set is not in the library, so it is not in the file.'],
    });
    tab.click(tab.one('input[data-project-all]'));
    tab.one('[data-action="export-selected"]').click();
    await tab.settled();
    await tab.press('export-projects', 'export');
    expect(tab.one('[data-dialog="projects-exported"]').textContent).toContain(
      'The replay of Nobody Bravo could not be read, so it is not in the file. ' +
        'The beatmap set is not in the library, so it is not in the file.',
    );
  });
});

async function importLines(
  replays: ProjectImportPreview['replays'],
  refused: { hash: string; reason: string }[] = [],
) {
  installFakeDom();
  const preview: ProjectImportPreview = {
    fileName: 'made-up.ordproject',
    bytes: MB,
    sha256: '0'.repeat(64),
    meta: {
      name: 'Both',
      plays: replays.map(({ hash }) => ({ kind: 'replay', hash })),
      title: 'Made Up - Song [Hard]',
      subtitle: 'Replay by Nobody Alpha',
      beatmapMd5: null,
      durationMs: 1000,
      mediaCount: 0,
      createdAt: 0,
    },
    versions: 0,
    assets: { total: 0, packed: 0, named: 0 },
    replays,
    beatmap: 'in-library',
  };
  const result = {
    id: 'made-up',
    name: 'Both',
    beatmap: 'in-library',
    assets: { added: 0, missing: 0 },
    changed: [],
    refused,
    notices: [],
  };
  vi.stubGlobal('window', {
    addEventListener: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    ord: {
      invoke: async (channel: string) => ({
        ok: true,
        value: channel === 'projects.import' ? result : preview,
      }),
      on: () => () => {},
    },
  });
  openImportProjectDialog('token', () => {});
  const settled = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  };
  await settled();
  const dialog = FakeElement.body.querySelector('[data-dialog="import-project"]')!;
  return {
    text: dialog.textContent,
    lines: allOf(dialog, 'li').map((line) => line.textContent),
    async importIt() {
      dialog.querySelector('[data-action="import"]')!.click();
      await settled();
      return allOf(FakeElement.body, '.toast').map((toast) => toast.textContent);
    },
  };
}

const BEATMAP = 'The beatmap is in the library (found by its MD5).';

describe('the import dialog of a project of two plays', () => {
  it('says of each replay where it is, by its player', async () => {
    const { text, lines } = await importLines([
      { ...replayOf(FIRST, 'Nobody Alpha'), state: 'included' },
      { ...replayOf(SECOND, 'Nobody Bravo'), state: 'in-library' },
    ]);
    expect(text).toContain('Nobody Alpha vs Nobody Bravo');
    expect(lines).toEqual([
      'The replay of Nobody Alpha is in the file and is imported with it.',
      'The replay of Nobody Bravo is in the library.',
      BEATMAP,
    ]);
  });

  it('says whose replay is in neither the file nor the library', async () => {
    const { lines } = await importLines([
      { ...replayOf(FIRST, 'Nobody Alpha'), state: 'included' },
      { ...replayOf(SECOND, 'Nobody Bravo', [], false), state: 'missing' },
    ]);
    expect(lines[1]).toBe(
      'The replay of Nobody Bravo is not in the file or the library. Import it, then open the project.',
    );
  });

  it('says whose replay the library did not take, by its hash', async () => {
    const dialog = await importLines(
      [
        { ...replayOf(FIRST, 'Nobody Alpha'), state: 'missing' },
        { ...replayOf(SECOND, 'Nobody Bravo'), state: 'included' },
      ],
      [{ hash: SECOND, reason: 'Full.' }],
    );
    expect(await dialog.importIt()).toContainEqual(
      expect.stringContaining(
        'The replay of Nobody Bravo in the file could not be imported (Full.).',
      ),
    );
  });

  it('tells of a refused replay of a project of one as before', async () => {
    const dialog = await importLines(
      [{ ...replayOf(FIRST, 'Nobody Alpha'), state: 'included' }],
      [{ hash: FIRST, reason: 'Full.' }],
    );
    expect(await dialog.importIt()).toContainEqual(
      expect.stringContaining('The replay in the file could not be imported (Full.).'),
    );
  });

  it('keeps the lines of a project of one as they were', async () => {
    const { text, lines } = await importLines([{ ...replayOf(FIRST, ''), state: 'included' }]);
    expect(text).toContain('Replay by Nobody Alpha');
    expect(lines).toEqual(['The replay is in the file and is imported with it.', BEATMAP]);
  });
});
