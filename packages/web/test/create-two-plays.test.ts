/** The project made of two replays as it is written, with a stand-in for the reading of the replays. */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { builtinSceneLooks, newProjectId } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { projectFolder } from '../../../test-support/project-folder.ts';
import { createNewProject, flushProjects } from '../src/project/project-files.ts';
import { createTwoPlays } from '../src/shell/compare/create-two-plays.ts';
import type * as ReadBeside from '../src/shell/compare/read-beside.ts';
import { projectMetaOf, projectOfPlay } from '../src/studio/versions/project-meta.ts';
import { md5, replay } from './library-fixtures.ts';
import { FACTS, loadProject } from './project-fixtures.ts';

const read = vi.hoisted(() => vi.fn<(replay: ReplayInfo) => Promise<unknown>>());
vi.mock('../src/shell/compare/read-beside.ts', async (original) => ({
  ...(await original<typeof ReadBeside>()),
  readPlay: read,
}));
vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const FIRST = {
  replay: replay({ id: `imported:${md5('first')}`, playerName: 'Ostrelle' }),
  setId: 'imported:1',
  filename: 'map.osu',
  title: 'Artist - Song [Normal]',
  beatmapMd5: md5('Normal'),
};
const SECOND = replay({
  id: `stable:${md5('second')}`,
  playerName: 'Marlowick',
  mods: [{ acronym: 'HR' }],
  timestamp: new Date(2026, 10, 2, 12).getTime(),
});

let folder: string;
let refuse: boolean;
let closed: AbortController;

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-create-two-plays-'));
  refuse = false;
  closed = new AbortController();
  read.mockReset();
  read.mockImplementation(async () => ({ played: { play: { data: {} } }, facts: FACTS }));
  const { ord } = projectFolder(folder, async (channel) =>
    refuse && channel === 'projects.save' ? 'WRITE_FAILED' : null,
  );
  vi.stubGlobal('window', { ord, addEventListener: () => {} });
});
afterEach(async () => {
  await flushProjects();
  vi.unstubAllGlobals();
  await rm(folder, { recursive: true, force: true });
});

const files = async () => (await readdir(folder)).filter((name) => name.endsWith('.json'));
const make = (projectName: string | null = null) =>
  createTwoPlays({ ...FIRST, projectName }, SECOND, closed.signal);
const metaOf = async (made: { id: string } | null) =>
  (JSON.parse(await readFile(path.join(folder, `${made!.id}.json`), 'utf8')) as { meta: object })
    .meta;

it('writes both replays and players, under the name of the project it is made beside', async () => {
  const plays = [md5('first'), md5('second')].map((hash) => ({ kind: 'replay', hash }));
  const players = ['Ostrelle', 'Marlowick'];
  expect(await metaOf(await make('Final cut'))).toMatchObject({
    name: 'Final cut (vs Marlowick)',
    plays,
    players,
  });
  expect(await metaOf(await make('Final cut'))).toMatchObject({
    name: 'Final cut (vs Marlowick) 2',
  });
});

it('says only the new opponent when it is made beside a comparison', async () => {
  const made = await createTwoPlays(
    { ...FIRST, projectName: 'Final cut (vs Nerisse)', opponent: 'Nerisse' },
    SECOND,
    closed.signal,
  );
  expect(await metaOf(made)).toMatchObject({ name: 'Final cut (vs Marlowick)' });
});

it('takes the name of the version the replay opens with, else the title', async () => {
  expect(await metaOf(await make())).toMatchObject({
    name: 'Artist - Song [Normal] (vs Marlowick)',
  });
  const alone = loadProject('alone', builtinSceneLooks());
  const { play, describe } = projectOfPlay(FIRST);
  const version = { name: 'First cut', createdAt: 1 };
  await createNewProject(
    newProjectId(),
    projectMetaOf(alone, play, describe(), version, new Map()),
    alone,
  );
  expect(await metaOf(await make())).toMatchObject({ name: 'First cut (vs Marlowick)' });
});

it('gives each replay the length and the end of its own play', async () => {
  const played = { play: { data: {} } };
  const { play } = FACTS;
  const fails = { ...FACTS, play: { ...play, end: 5000, failTime: 5000 } };
  read.mockResolvedValueOnce({ played, facts: FACTS });
  read.mockResolvedValueOnce({ played, facts: fails });
  const { id } = (await make())!;
  const { project } = JSON.parse(await readFile(path.join(folder, `${id}.json`), 'utf8')) as {
    project: { timeline: EditTimeline };
  };
  const { playExtent, others, video } = project.timeline;
  expect(playExtent).toEqual({ start: play.start, end: play.end });
  expect(others).toMatchObject([{ play: 2, playExtent: { start: play.start, end: 5000 } }]);
  const failures = video.flatMap(({ clips }) => clips.filter(({ kind }) => kind === 'fail'));
  expect(failures).toMatchObject([{ play: 2 }]);
});

it('writes nothing when the dialog is closed while a replay is read', async () => {
  read.mockImplementationOnce(async () => {
    closed.abort();
    return { played: { play: { data: {} } }, facts: FACTS };
  });
  expect(await make()).toBeNull();
  expect(await files()).toEqual([]);
});

it('leaves nothing when the second replay cannot be read or the disk refuses', async () => {
  read.mockResolvedValueOnce({ played: { play: { data: {} } }, facts: FACTS });
  read.mockRejectedValueOnce(new Error('No.'));
  await expect(make()).rejects.toThrow('No.');
  refuse = true;
  await expect(make()).rejects.toThrow(/^Refused by the test\.$/);
  refuse = false;
  await flushProjects();
  expect(await files()).toEqual([]);
});
