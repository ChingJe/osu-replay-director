import { expect, it } from 'vitest';
import { playerNames, replayInWords, replayNames } from '../src/ui/replay-names.ts';
import type { NamedReplay } from '../src/ui/replay-names.ts';

const PLAYED = new Date(2026, 10, 8, 21, 4).getTime();

const replay = (over: Partial<NamedReplay> = {}): NamedReplay => ({
  playerName: 'Ostrelle',
  mods: [{ acronym: 'CL' }],
  client: 'stable',
  counts: { n300: 97, n100: 3, n50: 0, geki: 0, katu: 0, miss: 0 },
  timestamp: PLAYED,
  ...over,
});
const FULL = { n300: 100, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 };

it('names replays by player and mods where that tells them apart', () => {
  expect(replayNames([replay()])).toEqual(['Ostrelle · NM']);
  expect(replayNames([replay(), replay({ mods: [{ acronym: 'HR' }] })])).toEqual([
    'Ostrelle · NM',
    'Ostrelle · HR',
  ]);
  expect(replayNames([replay(), replay({ playerName: 'Marlowick' })])).toEqual([
    'Ostrelle · NM',
    'Marlowick · NM',
  ]);
});

it('adds the accuracy to both where player and mods are the same', () => {
  expect(replayNames([replay(), replay({ counts: FULL })])).toEqual([
    'Ostrelle · NM · 98.00%',
    'Ostrelle · NM · 100.00%',
  ]);
  expect(replayNames([replay({ accuracy: 0.9746 }), replay()])[0]).toBe('Ostrelle · NM · 97.46%');
});

it('adds the time instead where the accuracy as written is the same too', () => {
  const later = PLAYED + 86_400_000;
  expect(replayNames([replay(), replay({ accuracy: 0.980_001, timestamp: later })])).toEqual([
    'Ostrelle · NM · 2026-11-08 21:04',
    'Ostrelle · NM · 2026-11-09 21:04',
  ]);
});

it('calls the players by name, and one player as the replays are told apart', () => {
  expect(playerNames([replay({ playerName: ' ' }), replay()])).toEqual([
    'Unknown player',
    'Ostrelle',
  ]);
  const both = [replay(), replay({ mods: [{ acronym: 'HR' }] })];
  expect(playerNames(both)).toEqual(replayNames(both));
});

it('says which replay a message is about by its player, mods and date', () => {
  const timestamp = new Date(2026, 10, 2, 12).getTime();
  const mods = [{ acronym: 'HD' }, { acronym: 'HR' }, { acronym: 'CL' }];
  expect(replayInWords(replay({ playerName: 'Marlowick', mods, timestamp }))).toBe(
    'The replay of Marlowick (HDHR, 2026-11-02)',
  );
});
