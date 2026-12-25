import { describe, expect, it } from 'vitest';
import type { BeatmapSetInfo, LocalSourceStatus } from '@ord/core';
import {
  itemSources,
  newProblemNotices,
  scanFraction,
  scanSummary,
  scanText,
  showsOnboarding,
  statusText,
} from '../src/library/source-model.ts';

function set(id: string, alsoIn?: string[]): BeatmapSetInfo {
  return {
    id,
    title: id,
    artist: '',
    creator: '',
    difficulties: [],
    dateAdded: null,
    ...(alsoIn ? { alsoIn } : {}),
  };
}

function status(overrides: Partial<LocalSourceStatus> = {}): LocalSourceStatus {
  return {
    source: 'stable',
    mode: 'auto',
    path: '/osu',
    state: 'ready',
    scannedAt: 1,
    counts: { beatmapSets: 0, skins: 0, replays: 0 },
    ...overrides,
  };
}

const sets = [
  set('stable:a', ['lazer:a', 'lazer:a2']),
  set('lazer:b'),
  set('imported:c', ['stable:c']),
  set('builtin:x'),
];

describe('sources of items', () => {
  it('lists the source an item is listed under, then the others, once each', () => {
    expect(itemSources(sets[0]!)).toEqual(['stable', 'lazer']);
    expect(itemSources(set('imported:c', ['stable:c', 'lazer:c']))).toEqual([
      'imported',
      'stable',
      'lazer',
    ]);
  });
});

describe('scan texts', () => {
  it('says what is read, with counts', () => {
    expect(
      scanText({ source: 'lazer', phase: 'lazerRead', done: 1234, total: 5678 }, 'lazer'),
    ).toBe('Reading lazer database… 1,234/5,678');
    expect(scanText({ source: 'stable', phase: 'osuDb', done: 0, total: 1 }, 'stable')).toBe(
      'Reading osu!.db…',
    );
    expect(scanText(null, 'stable')).toBe('Reading osu! stable…');
    expect(scanFraction({ source: 'stable', phase: 'replays', done: 5, total: 10 })).toBe(0.5);
    expect(scanFraction(null)).toBe(0);
  });

  it('sums up a rescan', () => {
    const before = [
      status({ counts: { beatmapSets: 8, skins: 0, replays: 0 } }),
      status({ source: 'lazer', counts: { beatmapSets: 6, skins: 0, replays: 0 } }),
    ];
    expect(scanSummary(before, before)).toBe(
      'Scan finished: stable 8 sets, lazer 6 sets, nothing new',
    );
    const after = [
      before[0]!,
      status({ source: 'lazer', counts: { beatmapSets: 9, skins: 0, replays: 0 } }),
    ];
    expect(scanSummary(before, after)).toBe(
      'Scan finished: stable 8 sets, lazer 9 sets, 3 new sets',
    );
    expect(
      scanSummary(before, [status({ path: null }), status({ source: 'lazer', path: null })]),
    ).toBe('Scan finished: no osu! folder was found');
  });

  it('calls no set new when it was not known what there was before the rescan', () => {
    const counts = { beatmapSets: 8, skins: 0, replays: 0 };
    const after = [status({ counts })];
    expect(scanSummary([], after)).toBe('Scan finished: stable 8 sets');
    const none = { ...counts, beatmapSets: 0 };
    const unread = status({ state: 'scanning', scannedAt: null, counts: none });
    expect(scanSummary([unread], after)).toBe('Scan finished: stable 8 sets');
    // The first scan of a source lists what it has found so far.
    const partly = status({ state: 'scanning', scannedAt: null, counts: { ...counts } });
    const whole = [status({ counts: { ...counts, beatmapSets: 1795 } })];
    expect(scanSummary([partly], whole)).toBe('Scan finished: stable 1,795 sets');
    // A source on a drive that was away.
    for (const scannedAt of [null, 1]) {
      const away = status({ state: 'error', problem: 'unreadable', scannedAt, counts: none });
      expect(scanSummary([away], whole)).toBe('Scan finished: stable 1,795 sets');
    }
  });

  it('counts the new sets of a source that was empty, or is being read again', () => {
    const counts = { beatmapSets: 0, skins: 0, replays: 0 };
    const after = [status({ counts: { ...counts, beatmapSets: 2 } })];
    for (const state of ['ready', 'scanning', 'stale'] as const) {
      expect(scanSummary([status({ state, counts })], after)).toBe(
        'Scan finished: stable 2 sets, 2 new sets',
      );
    }
  });

  it('describes states and problems', () => {
    expect(statusText(status())).toEqual({ text: 'Detected', ok: true });
    expect(statusText(status({ mode: 'manual' }))).toEqual({ text: 'Chosen folder', ok: true });
    expect(statusText(status({ state: 'notFound', path: null }))).toEqual({
      text: 'Not found',
      ok: false,
    });
    expect(statusText(status({ state: 'stale', problem: 'busy' })).ok).toBe(false);
  });

  it('notices a problem once while it lasts, across screens', () => {
    const noticed = new Map();
    const helperMissing = status({ source: 'lazer', state: 'error', problem: 'helperMissing' });
    expect(newProblemNotices([status(), status({ source: 'lazer' })], noticed)).toEqual([]);
    const first = newProblemNotices([status(), helperMissing], noticed);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatch(/^osu! lazer: /);
    // The same problem again (the library screen shown again, say): no notice.
    expect(newProblemNotices([status(), helperMissing], noticed)).toEqual([]);
    // Gone, then back: noticed again.
    expect(newProblemNotices([status(), status({ source: 'lazer' })], noticed)).toEqual([]);
    expect(newProblemNotices([status(), helperMissing], noticed)).toHaveLength(1);
  });
});

describe('onboarding', () => {
  it('greets only when no osu! is found and nothing was imported', () => {
    const none = [
      status({ state: 'notFound', path: null }),
      status({ source: 'lazer', state: 'off', path: null }),
    ];
    expect(showsOnboarding(none, [], [])).toBe(true);
    expect(showsOnboarding(null, [], [])).toBe(false);
    expect(showsOnboarding(none, [set('imported:a')], [])).toBe(false);
    expect(showsOnboarding([status(), none[1]!], [], [])).toBe(false);
  });
});
