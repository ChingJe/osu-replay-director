import { describe, expect, it } from 'vitest';
import type { ReplayInfo } from '@ord/core';
import { opponentsOf, speedText } from '../src/shell/compare/opponents.ts';
import { beatmapSet, md5, replay } from './library-fixtures.ts';

const MAP = md5('map');
const OLDER = md5('older');
const id = (text: string): string => md5(text);

const sets = [
  beatmapSet({ id: 'imported:1' }, [
    { md5: MAP, version: 'Insane', objectCount: 500 },
    { md5: md5('hard'), version: 'Hard' },
  ]),
  beatmapSet({ id: 'stable:2' }, [{ md5: OLDER, version: 'Insane', objectCount: 500 }]),
  beatmapSet({ id: 'stable:3' }, [{ md5: md5('mapper'), version: 'Insane', creator: 'Another' }]),
  beatmapSet({ id: 'stable:4', title: 'Tune' }, [{ md5: md5('tune'), version: 'Insane' }]),
];
const play = (playerName: string, over: Partial<ReplayInfo> = {}): ReplayInfo =>
  replay({ id: `imported:${id(playerName)}`, playerName, beatmapMd5: MAP, ...over });

const FIRST = play('Ostrelle', { score: 900 });
const told = (first: ReplayInfo, replays: readonly ReplayInfo[]): string[] =>
  opponentsOf(first, { sets, replays }).map(({ replay: one, why }) =>
    [one.info.playerName, ...(why === null ? [] : [why])].join(': '),
  );

describe('the replays to compare one with', () => {
  it('are those of its difficulty, the ones that can be compared first, each best first', () => {
    const replays = [
      play('Quillan', { score: 990, mods: [{ acronym: 'DT' }] }),
      play('Older', { score: 980, beatmapMd5: OLDER }),
      FIRST,
      play('Tavi', { score: 100 }),
      play('Marlowick', { score: 800, mods: [{ acronym: 'HR' }] }),
      play('Hard player', { beatmapMd5: md5('hard') }),
      play('Of another mapper', { beatmapMd5: md5('mapper') }),
      play('Of another song', { beatmapMd5: md5('tune') }),
      play('Of no set', { beatmapMd5: md5('nowhere') }),
      play('Of nothing', { beatmapMd5: null }),
    ];
    expect(told(FIRST, replays)).toEqual([
      'Marlowick',
      'Tavi',
      'Quillan: 1.5× · this play is 1.0×',
      'Older: Another version of the beatmap',
      'Ostrelle: This replay',
    ]);
  });

  it('has a play that failed among those that can be compared', () => {
    const fails = play('Nerisse', { counts: { ...FIRST.counts, n300: 10 }, score: 1 });
    const [found] = opponentsOf(FIRST, { sets, replays: [FIRST, fails] });
    expect(found!.replay.failed).toBe(true);
    expect(found!.why).toBeNull();
  });

  it('goes by the speed a play runs at, not by its mod', () => {
    const custom = (rate: number) => [{ acronym: 'DT', settings: { speed_change: rate } }];
    const first = play('First', { mods: [{ acronym: 'NC' }] });
    const replays = [
      play('Same', { mods: custom(1.5), score: 3 }),
      play('Slower', { mods: custom(1.25), score: 2 }),
      play('Half', { mods: [{ acronym: 'HT' }], score: 1 }),
    ];
    expect(told(first, replays)).toEqual([
      'Same',
      'Slower: 1.25× · this play is 1.5×',
      'Half: 0.75× · this play is 1.5×',
    ]);
  });

  it('knows the first replay in any source, and finds the plays its beatmap has in all of them', () => {
    const copy = { ...FIRST, id: `stable:${id('Ostrelle')}` };
    const replays = [copy, play('Tavi', { id: `lazer:${id('Tavi')}` })];
    expect(told(FIRST, replays)).toEqual(['Tavi', 'Ostrelle: This replay']);
  });

  it('is nothing for a replay that names no beatmap', () => {
    expect(told({ ...FIRST, beatmapMd5: null }, [FIRST, play('Tavi')])).toEqual([]);
  });
});

it('writes a speed with one decimal, or two where it has them', () => {
  expect([1, 1.5, 0.75, 1.1, 1.01].map(speedText)).toEqual([
    '1.0×',
    '1.5×',
    '0.75×',
    '1.1×',
    '1.01×',
  ]);
});
