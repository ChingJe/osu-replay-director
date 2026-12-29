import { describe, expect, it } from 'vitest';
import { clockRate } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import { replayNotices, replayRules } from '../src/playback/replay-source.ts';
import { importSummary } from '../src/messages.ts';
import { failedNoteContent } from '../src/shell/lists/library-parts.ts';
import { formatAccuracyPercent } from '../src/ui/score-parts.ts';
import {
  formatReplayDate,
  modsWithSpeed,
  playerLabel,
  shownMods,
} from '../src/library/replay-model.ts';

const MD5_A = 'a'.repeat(32);
const _MD5_B = 'b'.repeat(32);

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

describe('describing a replay', () => {
  it('formats the accuracy as the game does', () => {
    // (300*90 + 100*6 + 50*2) / (300*100) = 27700 / 30000
    expect(formatAccuracyPercent(27_700 / 30_000, 'lazer')).toBe('92.33%');
    expect(formatAccuracyPercent(1, 'stable')).toBe('100.00%');
    // Lazer rounds down, never up to a better accuracy; stable to the nearest hundredth.
    expect(formatAccuracyPercent(0.99999, 'lazer')).toBe('99.99%');
    expect(formatAccuracyPercent(0.97718, 'stable')).toBe('97.72%');
    expect(formatAccuracyPercent(0.97718, 'lazer')).toBe('97.71%');
  });

  it('shows the mods without Classic, NM for none', () => {
    expect(shownMods([{ acronym: 'CL' }])).toEqual(['NM']);
    expect(shownMods([])).toEqual(['NM']);
    expect(shownMods([{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }])).toEqual([
      'HD',
      'DT',
    ]);
  });

  it("adds a speed mod's speed to the mods, as Auto's show it", () => {
    expect(modsWithSpeed([{ acronym: 'CL' }])).toBe('NM');
    expect(modsWithSpeed([{ acronym: 'HD' }, { acronym: 'HR' }])).toBe('HDHR');
    expect(modsWithSpeed([{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }])).toBe(
      'HDDT 1.50×',
    );
    expect(modsWithSpeed([{ acronym: 'NC' }])).toBe('NC 1.50×');
    expect(modsWithSpeed([{ acronym: 'HT' }])).toBe('HT 0.75×');
    expect(modsWithSpeed([{ acronym: 'DC' }])).toBe('DC 0.75×');
    // lazer's custom speed.
    expect(modsWithSpeed([{ acronym: 'DT', settings: { speed_change: 1.35 } }])).toBe('DT 1.35×');
    expect(modsWithSpeed([{ acronym: 'HT', settings: { speed_change: 0.8 } }])).toBe('HT 0.80×');
  });

  it('labels a row with its date and player', () => {
    expect(formatReplayDate(new Date(2024, 0, 9, 23, 59).getTime())).toBe('2024-01-09');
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
      { text: 'bad.osr: The file is not a valid osu!standard replay.', kind: 'error' },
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
      lifeBar: [],
    });
    expect(lazerDt.client).toBe('lazer');
    expect(clockRate(lazerDt.mods)).toBe(1.3);
    const stableHt = replayRules({
      client: 'stable',
      mods: [{ acronym: 'HT' }, { acronym: 'CL' }],
      version: 1,
      timestamp: 0,
      lazer: null,
      lifeBar: [],
    });
    expect(stableHt.client).toBe('stable');
    expect(clockRate(stableHt.mods)).toBe(0.75);
  });
});

describe('the note on a failed play', () => {
  it('says how far a play that ended early got', () => {
    expect(failedNoteContent({ failed: true, wentOn: false, progress: 0.634 })?.text).toBe(
      'Failed at 63%',
    );
    expect(failedNoteContent({ failed: true, wentOn: false, progress: null })?.text).toBe('Failed');
  });

  it('says a play that failed and went on did, without a progress', () => {
    const tag = failedNoteContent({ failed: true, wentOn: true, progress: null })!;
    expect(tag.text).toBe('Failed, went on');
    expect(tag.tip).not.toContain('ended early');
  });

  it('has none for a play that did not fail', () => {
    expect(failedNoteContent({ failed: false, wentOn: false, progress: null })).toBeNull();
  });
});
