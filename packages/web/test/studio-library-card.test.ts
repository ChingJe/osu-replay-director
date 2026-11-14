/**
 * The card for files dropped on the studio that belong in the library: what it says and which
 * files the library is asked to import.
 */
import { describe, expect, it } from 'vitest';
import type { MediaInspection } from '@ord/core';
import { libraryCardTitle, libraryTokens } from '../src/studio/drop/library-card.ts';

const file = (name: string, libraryKind: MediaInspection['libraryKind'], token = 'a'.repeat(32)) =>
  ({ name, libraryKind, token, kind: 'library' }) as MediaInspection;

describe('the library card', () => {
  it('names the kind of one file, and counts several', () => {
    expect(libraryCardTitle([file('a.osr', 'replay')])).toBe('A replay belongs in the Library');
    expect(libraryCardTitle([file('a.osz', 'beatmap')])).toBe('A beatmap belongs in the Library');
    expect(libraryCardTitle([file('a.osk', 'skin')])).toBe('A skin belongs in the Library');
    expect(libraryCardTitle([file('a.ordlayout', 'layoutPreset')])).toBe(
      'A layout preset belongs in the Library',
    );
    expect(libraryCardTitle([file('a.osr', 'replay'), file('b.osz', 'beatmap')])).toBe(
      '2 files belong in the Library',
    );
  });

  it('asks the library to import replays, beatmaps and skins only', () => {
    const tokens = ['1', '2', '3', '4'].map((n) => n.repeat(32));
    expect(
      libraryTokens([
        file('a.osr', 'replay', tokens[0]),
        file('b.osz', 'beatmap', tokens[1]),
        file('c.ordlayout', 'layoutPreset', tokens[2]),
        file('d.osk', 'skin', tokens[3]),
        file('e.osr', 'replay', ''),
      ]),
    ).toEqual([tokens[0], tokens[1], tokens[3]]);
  });
});
