/**
 * How a text writes a play's mods: the acronyms as osu! writes them, and the rate of a speed mod
 * only when it is not the default one.
 */
import { describe, expect, it } from 'vitest';
import { modAcronyms, modLabel, modsToken } from '../src/mods.ts';
import type { AppliedMod } from '../src/mods.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import { modsOf, thumbnailData } from '../src/thumbnail/thumbnail-data.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

const rate = (acronym: string, speed?: number): AppliedMod =>
  speed === undefined ? { acronym } : { acronym, settings: { speed_change: speed } };

describe('the label of a mod', () => {
  it('is the acronym for every mod but a speed mod with a rate of its own', () => {
    expect(modLabel({ acronym: 'hd' })).toBe('HD');
    expect(modLabel(rate('DT'))).toBe('DT');
    expect(modLabel(rate('NC'))).toBe('NC');
    expect(modLabel(rate('HT'))).toBe('HT');
    // The default rate is not written, whether it is set or not.
    expect(modLabel(rate('DT', 1.5))).toBe('DT');
    expect(modLabel(rate('HT', 0.75))).toBe('HT');
    expect(modLabel({ acronym: 'HD', settings: { speed_change: 1.3 } })).toBe('HD');
  });

  it('writes the rate of a speed mod set to another one', () => {
    expect(modLabel(rate('DT', 1.3))).toBe('DT(1.3x)');
    expect(modLabel(rate('NC', 1.25))).toBe('NC(1.25x)');
    expect(modLabel(rate('HT', 0.6))).toBe('HT(0.6x)');
    expect(modLabel(rate('DC', 0.9))).toBe('DC(0.9x)');
    // The rate is the one the play runs at: clamped to the mod's range, as the clock does.
    expect(modLabel(rate('DT', 3))).toBe('DT(2x)');
  });
});

describe('the mods of a play in a text', () => {
  const mods = [{ acronym: 'HD' }, rate('DT', 1.3), { acronym: 'CL' }];

  it('keeps the plain acronyms and adds the custom rate in the file name and the tokens', () => {
    expect(modsToken([{ acronym: 'HD' }, rate('DT')])).toBe('HDDT');
    expect(modsToken(mods)).toBe('HDDT(1.3x)');
    expect(modsToken([])).toBe('NM');
  });

  it('lists the acronyms with or without the rate, never Classic, NM when none is left', () => {
    expect(modAcronyms(mods)).toEqual(['HD', 'DT(1.3x)']);
    expect(modAcronyms(mods, { rates: false })).toEqual(['HD', 'DT']);
    expect(modAcronyms([{ acronym: 'cl' }], { rates: false })).toEqual(['NM']);
    expect(modAcronyms([])).toEqual(['NM']);
  });

  it('says the same in the cards’ text', () => {
    const scene = sampleSceneData({ online: true, failed: false });
    const play = (list: AppliedMod[]) => ({ ...scene, play: { ...scene.play, mods: list } });
    expect(sceneText(play([{ acronym: 'HD' }, rate('DT')]), 'play.mods')).toBe('HD DT');
    expect(sceneText(play(mods), 'play.mods')).toBe('HD DT(1.3x)');
  });

  it('is read back by the thumbnail, the rate staying with its mod', () => {
    expect(modsOf('HDDT(1.3x)')).toEqual(['HD', 'DT(1.3x)']);
    expect(modsOf('hd dt(1.25x) fl')).toEqual(['HD', 'DT(1.25x)', 'FL']);
    expect(modsOf('+HDDT')).toEqual(['HD', 'DT']);
    // The acronym of three letters is read whole, not cut into `SV` and a stray `2`.
    expect(modsOf('SV2')).toEqual(['SV2']);
    expect(modsOf('HDSV2')).toEqual(['HD', 'SV2']);
    expect(modsOf('sv2 hd dt(1.3x)')).toEqual(['SV2', 'HD', 'DT(1.3x)']);
    expect(modsOf('SV2DT(1.3x)')).toEqual(['SV2', 'DT(1.3x)']);
    const data = thumbnailData(
      {
        values: { mods: 'HDDT(1.3x)' },
        status: { rank: null, topPlay: null, misses: 0, sliderBreaks: 0 },
      },
      {},
    );
    expect(data.mods).toEqual(['HD', 'DT(1.3x)']);
    expect(data.values.caption).toBe('{HDDT(1.3x)} FC');
  });
});
