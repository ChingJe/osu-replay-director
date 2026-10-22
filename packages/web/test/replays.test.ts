import { describe, expect, it } from 'vitest';
import { clockRate } from '@ord/core';
import type { BeatmapSetInfo, DifficultyInfo, ReplayInfo } from '@ord/core';
import { replayNotices, replayRules } from '../src/play/replay-source.ts';
import { importSummary } from '../src/shell/messages.ts';
import { difficultyKey } from '../src/library/library-index.ts';
import { filterBySource } from '../src/shell/source-model.ts';
import {
  formatAccuracy,
  formatReplayDate,
  groupReplays,
  playerLabel,
  replayAccuracy,
  replayLabel,
  shownMods,
} from '../src/shell/replay-model.ts';

const MD5_A = 'a'.repeat(32);
const MD5_B = 'b'.repeat(32);

function replay(overrides: Partial<ReplayInfo> = {}): ReplayInfo {
  return {
    id: 'imported:1',
    fileName: 'r.osr',
    beatmapMd5: MD5_A,
    playerName: 'Player',
    client: 'stable',
    version: 20_260_412,
    mods: [{ acronym: 'CL' }],
    timestamp: new Date(2024, 4, 6, 12).getTime(),
    counts: { n300: 90, n100: 6, n50: 2, geki: 0, katu: 0, miss: 2 },
    score: 1000,
    maxCombo: 321,
    perfect: false,
    ...overrides,
  };
}

function setWith(...md5s: string[]): BeatmapSetInfo {
  return setIn('imported:set', ...md5s);
}

function setIn(id: string, ...md5s: string[]): BeatmapSetInfo {
  return {
    id,
    title: 'Song',
    artist: 'Artist',
    creator: 'Mapper',
    difficulties: md5s.map((md5) => ({ md5, filename: `${md5}.osu` }) as DifficultyInfo),
  };
}

describe('matching replays to difficulties', () => {
  it('groups replays by the MD5 of a listed difficulty, keeping their order', () => {
    const first = replay({ id: 'imported:1' });
    const second = replay({ id: 'imported:2', beatmapMd5: MD5_B });
    const third = replay({ id: 'imported:3' });
    const missing = replay({ id: 'imported:4', beatmapMd5: 'c'.repeat(32) });
    const unknown = replay({ id: 'imported:5', beatmapMd5: null });
    const groups = groupReplays(
      [setWith(MD5_A), setWith(MD5_B)],
      [first, missing, second, third, unknown],
    );
    expect(groups.byBeatmap.get(difficultyKey('imported:set', MD5_A))).toEqual([first, third]);
    expect(groups.byBeatmap.get(difficultyKey('imported:set', MD5_B))).toEqual([second]);
    expect(groups.unmatched).toEqual([missing, unknown]);
  });

  it('lists a replay under one set when several have its difficulty: its own source first', () => {
    const sets = [setIn('lazer:new', MD5_A, MD5_B), setIn('stable:old', MD5_A)];
    const fromLazer = replay({ id: 'lazer:1' });
    const fromStable = replay({ id: 'stable:2' });
    const imported = replay({ id: 'imported:3' });
    const groups = groupReplays(sets, [fromLazer, fromStable, imported]);
    expect(groups.byBeatmap.get(difficultyKey('lazer:new', MD5_A))).toEqual([fromLazer]);
    // Neither set is imported: stable comes before lazer.
    expect(groups.byBeatmap.get(difficultyKey('stable:old', MD5_A))).toEqual([
      fromStable,
      imported,
    ]);
  });

  it('puts every replay among the unmatched when there are no beatmaps', () => {
    const groups = groupReplays([], [replay()]);
    expect(groups.byBeatmap.size).toBe(0);
    expect(groups.unmatched).toHaveLength(1);
  });
});

describe('the replays without a beatmap and the source chips', () => {
  it('lets through the unmatched replays of the selected sources only', () => {
    const { unmatched } = groupReplays(
      [setWith(MD5_A)],
      [
        replay({ id: 'stable:1', beatmapMd5: MD5_B }),
        replay({ id: 'lazer:2', beatmapMd5: MD5_B }),
        replay({ id: 'stable:3', beatmapMd5: null, alsoIn: ['lazer:3'] }),
        replay({ id: 'stable:4' }),
      ],
    );
    expect(unmatched.map((r) => r.id)).toEqual(['stable:1', 'lazer:2', 'stable:3']);
    expect(filterBySource(unmatched, new Set(['lazer'])).map((r) => r.id)).toEqual([
      'lazer:2',
      'stable:3',
    ]);
    expect(filterBySource(unmatched, new Set(['imported']))).toEqual([]);
    expect(filterBySource(unmatched, new Set())).toEqual(unmatched);
  });
});

describe('describing a replay', () => {
  it('computes and formats the accuracy as the game does', () => {
    const counts = { n300: 90, n100: 6, n50: 2, geki: 0, katu: 0, miss: 2 };
    // (300*90 + 100*6 + 50*2) / (300*100) = 27700 / 30000
    expect(replayAccuracy(counts)).toBeCloseTo(0.923333, 6);
    expect(formatAccuracy(replayAccuracy(counts))).toBe('92.33%');
    expect(formatAccuracy(1)).toBe('100.00%');
    // Rounded down, never up to a better accuracy.
    expect(formatAccuracy(0.99999)).toBe('99.99%');
    expect(replayAccuracy({ n300: 0, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 })).toBe(1);
  });

  it('shows the mods without Classic, NM for none', () => {
    expect(shownMods([{ acronym: 'CL' }])).toEqual(['NM']);
    expect(shownMods([])).toEqual(['NM']);
    expect(shownMods([{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }])).toEqual([
      'HD',
      'DT',
    ]);
  });

  it('labels a row with accuracy, counts, combo and date', () => {
    expect(formatReplayDate(new Date(2024, 0, 9, 23, 59).getTime())).toBe('2024-01-09');
    expect(replayLabel(replay())).toBe('92.33% · 90 / 6 / 2 / 2 · 321x · 2024-05-06');
    expect(playerLabel(replay())).toBe('Player');
    expect(playerLabel(replay({ playerName: null }))).toBe('Unknown player');
    expect(playerLabel(replay({ playerName: '  ' }))).toBe('Unknown player');
  });

  it('counts imported replays in the import summary', () => {
    expect(
      importSummary([
        { path: '/a/r.osr', ok: true, type: 'replay', id: 'imported:1', change: 'added' },
        { path: '/a/s.osr', ok: true, type: 'replay', id: 'imported:2', change: 'added' },
        { path: '/a/x.osz', ok: true, type: 'beatmapset', id: 'imported:x', change: 'added' },
        { path: '/a/k.osk', ok: true, type: 'skin', id: 'imported:k', change: 'added' },
        {
          path: '/a/bad.osr',
          ok: false,
          error: { code: 'INVALID_REPLAY', message: 'Not a valid replay.' },
        },
      ]),
    ).toEqual([
      { text: 'Imported 1 beatmap set, 1 skin and 2 replays.', kind: 'success' },
      { text: 'bad.osr: Not a valid replay.', kind: 'error' },
    ]);
    expect(
      importSummary([
        { path: '/a/r.osr', ok: true, type: 'replay', id: 'imported:1', change: 'added' },
      ]),
    ).toEqual([{ text: 'Imported 1 replay.', kind: 'success' }]);
  });
});

describe('the judgement of a replay', () => {
  it('has nothing to say about stable replays with mods that leave the beatmap alone', () => {
    for (const acronyms of [
      ['CL'],
      ['HD', 'DT', 'CL'],
      ['NC', 'FL', 'NF', 'CL'],
      ['HT', 'SO'],
      ['HD', 'HR', 'CL'],
      ['EZ', 'HD'],
    ]) {
      const mods = acronyms.map((acronym) => ({ acronym }));
      expect(replayNotices({ client: 'stable', mods }), acronyms.join()).toEqual([]);
    }
  });

  it('says when mods are not judged yet', () => {
    const notices = replayNotices({
      client: 'stable',
      mods: [{ acronym: 'HD' }, { acronym: 'MR' }, { acronym: 'CL' }],
    });
    expect(notices.map((notice) => notice.label)).toEqual(['MR: judgement later']);
    expect(notices[0]?.detail).toMatch(/MR is not supported yet/);
    expect(
      replayNotices({
        client: 'stable',
        mods: [{ acronym: 'EZ' }, { acronym: 'MR' }, { acronym: 'DA' }],
      })[0]?.label,
    ).toBe('DA, MR: judgement later');
  });

  it("says that Autopilot's cursor is only approximated", () => {
    const notices = replayNotices({ client: 'stable', mods: [{ acronym: 'AP' }] });
    expect(notices.map((notice) => notice.label)).toEqual(['AP: approximate']);
    expect(notices[0]?.detail).toMatch(/rebuilt from Auto's/);
  });

  it('says that the judgement of RX and SV2 is not verified', () => {
    const notices = replayNotices({
      client: 'stable',
      mods: [{ acronym: 'SV2' }, { acronym: 'EZ' }, { acronym: 'RX' }],
    });
    expect(notices.map((notice) => notice.label)).toEqual(['RX, SV2: not verified']);
    expect(notices[0]?.detail).toMatch(/not been checked against replays/);
  });

  it("does not call lazer's Autopilot approximate: lazer records its cursor", () => {
    expect(replayNotices({ client: 'lazer', mods: [{ acronym: 'AP' }] })).toEqual([]);
  });

  it("judges lazer replays by lazer's rules, with lazer's mods", () => {
    expect(
      replayNotices({
        client: 'lazer',
        mods: [{ acronym: 'DA', settings: { approach_rate: 9.5 } }, { acronym: 'CL' }],
      }),
    ).toEqual([]);
    const notices = replayNotices({ client: 'lazer', mods: [{ acronym: 'WU' }] });
    expect(notices.map((notice) => notice.label)).toEqual(['WU: judgement later']);
  });

  it('plays every replay by the rules of its client, with the mods’ clock rate', () => {
    const lazerDt = replayRules({
      client: 'lazer',
      mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
      version: 30_000_016,
      timestamp: Date.UTC(2026, 0, 1),
      lazer: null,
    });
    expect(lazerDt.client).toBe('lazer');
    expect(clockRate(lazerDt.mods)).toBe(1.3);
    const stableHt = replayRules({
      client: 'stable',
      mods: [{ acronym: 'HT' }, { acronym: 'CL' }],
      version: 1,
      timestamp: 0,
      lazer: null,
    });
    expect(stableHt.client).toBe('stable');
    expect(clockRate(stableHt.mods)).toBe(0.75);
  });
});
