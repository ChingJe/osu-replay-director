/** Loading the plays a project has besides its first, with a stand-in for the load of an export. */
import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SKIN_ID } from '@ord/core';
import type { BoardQuery, KeptWebsite } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { PlaySpec } from '../src/export/export-play.ts';
import type { NamedReplay } from '../src/ui/replay-names.ts';
import { loadOtherPlays } from '../src/play/other-plays.ts';
import { PlayLoadError, SkinLoadError } from '../src/playback/load.ts';
import type { WidgetPlay } from '../src/playback/widget-sources.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { replay } from './library-fixtures.ts';

const HASH = 'b'.repeat(32);
const LISTED = {
  id: `stable:${HASH}`,
  beatmapMd5: 'c'.repeat(32),
  playerName: ' Fake Second ',
  timestamp: 1_700_000_000_000,
};
const LOOK = { skinId: 'stable:Other', ignoreBeatmapSkin: true, ignoreBeatmapColours: false };
const DATA = { manifest: {} };

const load = vi.hoisted(() => vi.fn());
const feed = vi.hoisted(() => vi.fn());
const library = vi.hoisted(() => ({ replays: [] as unknown[] }));
vi.mock('../src/export/export-play.ts', () => ({
  loadExportPlay: load,
  exportPlayFacts: () => FACTS,
}));
vi.mock('../src/playback/feed-widgets.ts', () => ({ feedWidgets: feed }));
vi.mock('../src/ipc.ts', () => ({ call: async () => library.replays }));

beforeEach(() => {
  library.replays = [LISTED];
  feed.mockReset();
  load.mockReset();
  load.mockImplementation(async ({ look }: PlaySpec) => ({
    play: { data: { skinId: look.skinId }, rules: {}, startTime: 0, replay: {} },
    target: { skinId: look.skinId },
    events: [],
    result: {},
    record: [],
  }));
});

const loadThem = (
  over: {
    timeline?: EditTimeline;
    gone?: boolean;
    website?: KeptWebsite;
    known?: NamedReplay;
  } = {},
) =>
  loadOtherPlays({
    wanted: [{ play: 2, replay: { kind: 'replay', hash: HASH }, look: LOOK as never }],
    target: { setId: 'imported:1', filename: 'f.osu', skinId: 'stable:First' },
    beside: { data: DATA as never },
    beatmapMd5: LISTED.beatmapMd5,
    skipIntro: true,
    timeline: () => over.timeline ?? null,
    kept: () => over.website,
    known: (hash) => (hash === HASH ? over.known : undefined),
    gone: () => over.gone ?? false,
  });

const skinsTried = () => load.mock.calls.map(([{ look }]) => (look as typeof LOOK).skinId);

it('loads a play as an export does, in its own skin and with the files of the first', async () => {
  const [other] = await loadThem();
  expect(load.mock.calls).toEqual([
    [
      { source: expect.objectContaining({ replayId: LISTED.id, skipIntro: true }), look: LOOK },
      expect.objectContaining({ play: { data: DATA } }),
    ],
  ]);
  expect(other).toMatchObject({ play: 2, player: 'Fake Second', facts: FACTS });
});

it('says that a replay is not in the library before it loads anything', async () => {
  library.replays = [{ ...LISTED, id: `stable:${'d'.repeat(32)}` }];
  const loading = loadThem();
  await expect(loading).rejects.toThrow(PlayLoadError);
  await expect(loading).rejects.toThrow('This project uses a replay that is not in the library.');
  expect(load).not.toHaveBeenCalled();
});

it('says which replay is not in the library where the open project had it before', async () => {
  library.replays = [];
  const known = { ...replay(LISTED), mods: [], timestamp: new Date(2026, 10, 2, 12).getTime() };
  await expect(loadThem({ known })).rejects.toThrow(
    'The replay of Fake Second (NM, 2026-11-02) is not in the library. Import it, then open the project again.',
  );
});

it('loads the play in the default skin when its own cannot be read', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  load.mockRejectedValueOnce(new SkinLoadError('No such skin.'));
  const [other] = await loadThem();
  expect(skinsTried()).toEqual([LOOK.skinId, DEFAULT_SKIN_ID]);
  expect(other!.parts.data.skinId).toBe(DEFAULT_SKIN_ID);
});

it('does not try another skin once the playback was replaced, or for another failure', async () => {
  load.mockRejectedValueOnce(new SkinLoadError('No such skin.'));
  await expect(loadThem({ gone: true })).rejects.toThrow('No such skin.');
  load.mockRejectedValueOnce(new PlayLoadError('Damaged.'));
  await expect(loadThem()).rejects.toThrow('Damaged.');
  expect(skinsTried()).toEqual([LOOK.skinId, LOOK.skinId]);
});

it('asks the website for the boards of the clips of its own play alone', async () => {
  const timeline = withSecondPlay(newTimeline());
  const board = elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
  const track = timeline.video.find(({ clips }) => clips.includes(board))!;
  const other = { ...structuredClone(board), id: 'board-2', play: 2 as const };
  const filtered = (modsCombos: string) => ({ modsMode: 'custom', modsCombos });
  board.options = { ...board.options, ...filtered('DT') };
  other.options = { ...other.options, ...filtered('HR') };
  for (const each of timeline.video) each.clips = each.clips.filter(({ kind }) => kind !== 'scene');
  timeline.video.push({ ...track, id: 'other', group: null, transitions: [], clips: [other] });
  const askedWith = async (shown?: EditTimeline): Promise<readonly BoardQuery[]> => {
    await loadThem(shown === undefined ? {} : { timeline: shown });
    const play = feed.mock.lastCall![2] as WidgetPlay;
    return (play.boards as () => { clips: readonly BoardQuery[] })().clips;
  };
  const asked = JSON.stringify(await askedWith(timeline));
  expect(asked).toContain('HR');
  expect(asked).not.toContain('DT');
  expect(await askedWith()).toEqual([]);
});

it('answers from what the project keeps of the second player, not of the first', async () => {
  const part = (username: string) => ({ value: { username } as never, fetchedAt: 1 });
  const website: KeptWebsite = {
    player: part('Fake First'),
    topPlays: { value: [], fetchedAt: 1 },
    others: [{ play: 2, player: part('Fake Second') }],
    boards: [],
    avatars: [],
    pictures: [],
  };
  const keptOf = async (data?: KeptWebsite) => {
    await loadThem(data === undefined ? {} : { website: data });
    return (feed.mock.lastCall![2] as WidgetPlay).kept!();
  };
  const kept = await keptOf(website);
  expect(kept!.player).toBe(website.others![0]!.player);
  expect(kept).not.toHaveProperty('topPlays');
  expect(kept!.boards).toBe(website.boards);
  expect(await keptOf()).toBeUndefined();
});
