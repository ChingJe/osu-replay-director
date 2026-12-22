import type { MediaInspection } from '@ord/core';
import { describe, expect, it } from 'vitest';
import {
  chooseSounds,
  copyFits,
  effectiveStore,
  estimateOf,
  factLabel,
  importItems,
  initialChoice,
  oneLine,
  primaryLabel,
  resultWord,
  summaryOf,
  trackDetail,
} from '../src/assets/import-model.ts';
import type { ImportChoice } from '../src/assets/import-model.ts';

const ESTIMATES = {
  efficient: { full: { bytes: 40e6 }, half: { bytes: 10e6 } },
  balanced: { full: { bytes: 62e6 }, half: { bytes: 16e6 } },
  high: { full: { bytes: 110e6 }, half: { bytes: 28e6 } },
};

function inspection(over: Partial<MediaInspection> = {}): MediaInspection {
  return {
    token: 'a'.repeat(32),
    name: 'clip.mkv',
    displayPath: '/clips/clip.mkv',
    bytes: 3e9,
    kind: 'video',
    libraryKind: null,
    durationMs: 60_000,
    shown: { width: 1920, height: 1080 },
    sounds: [
      {
        index: 0,
        name: 'Desktop Audio',
        codec: 'AAC LC',
        channels: 2,
        sampleRate: 48000,
        verdict: 'direct',
      },
      {
        index: 1,
        name: 'Mic/Aux',
        codec: 'AAC LC',
        channels: 1,
        sampleRate: 44100,
        verdict: 'direct',
      },
    ],
    facts: [
      { property: 'container', value: 'Matroska', note: null, verdict: 'direct', reason: null },
      { property: 'size', value: '1920 × 1080', note: null, verdict: 'direct', reason: null },
      { property: 'frameRate', value: '60 fps', note: null, verdict: 'direct', reason: null },
      { property: 'length', value: '1:00', note: null, verdict: 'direct', reason: null },
    ],
    outcome: 'ready',
    blockedBy: null,
    refusal: null,
    conversion: null,
    linkable: true,
    stillWriting: false,
    defaults: {
      store: 'link',
      sounds: { tracks: [0, 1], mix: false },
      quality: 'balanced',
    },
    freeBytes: 1e12,
    existing: null,
    ...over,
  };
}

const converting = (): MediaInspection =>
  inspection({
    outcome: 'convert',
    linkable: false,
    defaults: {
      store: 'copy',
      sounds: { tracks: [0, 1], mix: false },
      quality: 'balanced',
    },
    conversion: {
      label: 'HEVC HDR MOV → H.264 SDR MP4',
      also: ['Rotation applied'],
      estimates: ESTIMATES,
    },
  });

describe('the choices a file starts with', () => {
  it('are what the file and the settings suggest', () => {
    expect(initialChoice(inspection())).toEqual({
      store: 'link',
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [0, 1], mix: false },
      mixWanted: false,
    });
  });

  it('link only a file that can be linked, and name the main button by what it does', () => {
    const choice: ImportChoice = { ...initialChoice(inspection()), store: 'link' };
    expect(effectiveStore(inspection(), choice)).toBe('link');
    expect(primaryLabel(inspection(), choice)).toBe('Link file');
    expect(primaryLabel(inspection(), { ...choice, store: 'copy' })).toBe('Copy into library');
    // A file that has to be converted is always kept as the converted copy.
    expect(effectiveStore(converting(), choice)).toBe('copy');
    expect(primaryLabel(converting(), choice)).toBe('Convert & import');
    // And one that is still being written cannot be linked.
    expect(effectiveStore(inspection({ linkable: false, stillWriting: true }), choice)).toBe(
      'copy',
    );
  });
});

describe('what the panel says', () => {
  it('words a result, a time and the facts', () => {
    expect(resultWord(inspection())).toBe('Ready');
    expect(resultWord(converting())).toBe('Needs conversion');
    expect(resultWord(inspection({ outcome: 'blocked' }))).toBe('Cannot import');
    expect(resultWord(inspection({ outcome: 'refused' }))).toBe('Cannot import');
    expect(
      resultWord(inspection({ kind: 'library', libraryKind: 'replay', outcome: 'refused' })),
    ).toBe('Library');
    expect(
      factLabel({ property: 'size', value: '', note: null, verdict: 'direct', reason: null }),
    ).toBe('Picture');
    expect(
      factLabel({
        property: 'sound',
        sound: 1,
        value: '',
        note: null,
        verdict: 'direct',
        reason: null,
      }),
    ).toBe('Track 2');
    expect(oneLine(inspection())).toBe('Matroska · 1920 × 1080 · 60 fps · 1:00 · 2.8 GB');
    expect(trackDetail(inspection().sounds[1]!)).toBe('AAC LC · Mono · 44.1 kHz');
  });

  it('takes the estimate for the quality and the size chosen', () => {
    const choice: ImportChoice = { ...initialChoice(converting()), quality: 'high', size: 'half' };
    expect(estimateOf(converting(), choice)).toEqual({ bytes: 28e6 });
    expect(estimateOf(inspection(), choice)).toBeNull();
    const unknown = inspection({
      outcome: 'convert',
      conversion: { label: 'AVI → H.264 MP4', also: [], estimates: null },
    });
    expect(estimateOf(unknown, choice)).toBeNull();
  });
});

describe('what is imported', () => {
  const ready = inspection({ token: '1'.repeat(32) });
  const convert = { ...converting(), token: '2'.repeat(32), name: 'phone.mov' };
  const blocked = inspection({ token: '3'.repeat(32), outcome: 'blocked', linkable: false });
  const library = inspection({
    token: '4'.repeat(32),
    kind: 'library',
    libraryKind: 'replay',
    outcome: 'refused',
  });
  const all = [ready, convert, blocked, library];
  const choices = new Map(all.map((entry) => [entry.token, initialChoice(entry)]));

  it('mixes two sound tracks or more, and remembers the wish while fewer are checked', () => {
    const choice = initialChoice(ready);
    chooseSounds(choice, [1, 0], true);
    expect(choice.sounds).toEqual({ tracks: [0, 1], mix: true });
    chooseSounds(choice, [1], choice.mixWanted);
    expect(choice.sounds).toEqual({ tracks: [1], mix: false });
    chooseSounds(choice, [0, 1], choice.mixWanted);
    expect(choice.sounds).toEqual({ tracks: [0, 1], mix: true });
  });

  it('is every file that can be, with the choices made, and never a file that cannot', () => {
    expect(importItems(all, choices)).toEqual([
      {
        token: ready.token,
        store: 'link',
        quality: 'balanced',
        size: 'full',
        sounds: { tracks: [0, 1], mix: false },
      },
      {
        token: convert.token,
        store: 'copy',
        quality: 'balanced',
        size: 'full',
        sounds: { tracks: [0, 1], mix: false },
      },
    ]);
    const changed = new Map(choices);
    changed.set(ready.token, {
      ...initialChoice(ready),
      store: 'copy',
      sounds: { tracks: [1], mix: false },
    });
    expect(importItems([ready], changed)).toEqual([
      {
        token: ready.token,
        store: 'copy',
        quality: 'balanced',
        size: 'full',
        sounds: { tracks: [1], mix: false },
      },
    ]);
  });

  it('is summed up by how many are ready, to convert, blocked and not media', () => {
    expect(summaryOf(all, choices)).toBe(
      '1 ready · 1 to convert · 1 cannot be imported · 1 not media',
    );
    expect(summaryOf([ready], choices)).toBe('1 ready');
  });
});

describe('the room for a copy', () => {
  it('counts the margin the main process keeps, and links a file that cannot be copied when it can be', () => {
    const MB = 1024 * 1024;
    const big = inspection({ bytes: 1000 * MB, freeBytes: 1040 * MB });
    const choice: ImportChoice = { ...initialChoice(big), store: 'copy' };
    // 1000 MB and a margin of 100 MB do not fit in 1040 MB (the file alone would).
    expect(copyFits(big, choice)).toBe(false);
    expect(effectiveStore(big, choice)).toBe('link');
    expect(primaryLabel(big, choice)).toBe('Link file');
    expect(copyFits({ ...big, freeBytes: 1100 * MB }, choice)).toBe(true);
    expect(effectiveStore({ ...big, freeBytes: 1100 * MB }, choice)).toBe('copy');
    // A file that cannot be linked stays a copy (and fails with the disk's own message), and the room unknown fits.
    expect(effectiveStore({ ...big, linkable: false }, choice)).toBe('copy');
    expect(copyFits({ ...big, freeBytes: 0 }, choice)).toBe(true);
  });

  it('asks a conversion for one and a half times its estimated size', () => {
    const converting = inspection({
      outcome: 'convert',
      linkable: false,
      conversion: { label: 'x', also: [], estimates: ESTIMATES },
      freeBytes: 62e6 * 1.5 + 100 * 1024 * 1024 - 1,
    });
    expect(copyFits(converting, initialChoice(converting))).toBe(false);
    expect(
      copyFits({ ...converting, freeBytes: converting.freeBytes + 2 }, initialChoice(converting)),
    ).toBe(true);
  });
});
