/**
 * The mods a Mods element draws: a stable play always carries Classic, which is left out, so a
 * stable play without mods draws nothing; the Inspector's note about an empty element asks the same
 * function.
 */
import { describe, expect, it } from 'vitest';
import { drawnMods } from '../src/render/pack/mod-items.ts';

const mods = (...acronyms: string[]) => acronyms.map((acronym) => ({ acronym }));

describe('the mods the Mods element draws', () => {
  it('are none for a stable play without mods, which carries only Classic', () => {
    expect(drawnMods(mods('CL'), 'stable')).toEqual([]);
  });

  it('are the one mod of a stable play, without Classic', () => {
    expect(drawnMods(mods('HD', 'CL'), 'stable')).toEqual(['HD']);
  });

  it('keep Classic for a lazer play, where it is a choice', () => {
    expect(drawnMods(mods('CL'), 'lazer')).toEqual(['CL']);
  });

  it('are none for a lazer play without mods, and for an Auto project without them', () => {
    expect(drawnMods([], 'lazer')).toEqual([]);
    expect(drawnMods([], 'stable')).toEqual([]);
  });

  it('are the mods of an Auto project with some', () => {
    expect(drawnMods(mods('HD', 'DT'), 'stable')).toEqual(['HD', 'DT']);
  });
});
