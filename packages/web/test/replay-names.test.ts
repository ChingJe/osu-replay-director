import { afterEach, expect, it, vi } from 'vitest';
import { layoutPresetTracksOf, withoutPlayerNames } from '@ord/core/edit';
import type { PlayNames } from '@ord/core/edit';
import { partFailSounds } from '../../core/src/edit/fail-sound-track.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo } from '../../core/test/two-plays-fixtures.ts';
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
afterEach(() => vi.unstubAllEnvs());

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

it.each(['Ostrelle', 'Ostrelle The Unusually Long Of Name'])(
  'stays out of a layout preset saved in another time zone than the project was made in: %s',
  (playerName) => {
    const mods = ['HD', 'DT', 'HR', 'FL'].map((acronym) => ({ acronym }));
    const plays = [replay({ playerName, mods }), replay({ playerName, mods, timestamp: 0 })];
    const namesIn = (zone: string): PlayNames => {
      vi.stubEnv('TZ', zone);
      const [first, second] = playerNames(plays);
      return [first!, second!];
    };
    const [there, here] = [namesIn('Pacific/Kiritimati'), namesIn('Pacific/Pago_Pago')];
    expect(there[0]).not.toBe(here[0]);
    const failed = facts({ end: 30_000, failTime: 30_000 });
    const video = newVideo(failed, facts({}), { players: there });
    partFailSounds(video, there);
    for (const track of video.audio) if (track.id.endsWith('-fail')) track.clips = [];
    expect(JSON.stringify([video.groups, video.audio])).toContain('Ostrelle');
    const saved = withoutPlayerNames(layoutPresetTracksOf(video, 20), here);
    expect(JSON.stringify(saved)).not.toContain('Ostrelle');
    expect(saved).toEqual(withoutPlayerNames(layoutPresetTracksOf(video, 20), there));
  },
);
