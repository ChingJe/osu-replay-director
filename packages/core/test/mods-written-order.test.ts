import { describe, expect, it } from 'vitest';
import {
  acronymsInWrittenOrder,
  inWrittenOrder,
  modAcronyms,
  modsToken,
  normalizeMods,
} from '../src/mods.ts';
import type { AppliedMod } from '../src/mods.ts';
import { modsFromLegacyBits } from '../src/replay/legacy-mods.ts';
import { hiddenModsOf, shownMods, withHiddenMods } from '../src/scenes/hidden-mods.ts';
import { addedTopPlayOfPlay } from '../src/scenes/top-plays-shown.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import {
  combinationOf,
  leaderboardRequests,
  modsFilterFromOptions,
  modsFilterLabel,
  modsFilterToOptions,
} from '../src/widgets/leaderboard-filter.ts';
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';

const mods = (...acronyms: string[]) => acronyms.map((acronym) => ({ acronym }));

const sceneOf = (play: readonly AppliedMod[]) => ({
  ...SAMPLE_SCENE_DATA,
  play: { ...SAMPLE_SCENE_DATA.play, mods: [...play] },
});

/** Every order of `list`. */
function orders(list: readonly string[]): string[][] {
  if (list.length < 2) return [[...list]];
  return list.flatMap((first, at) =>
    orders([...list.slice(0, at), ...list.slice(at + 1)]).map((rest) => [first, ...rest]),
  );
}

describe('the order mods are written in', () => {
  it.each([
    'HDDTHR',
    'HDDTHRFL',
    'EZHDDT',
    'HDNCHR',
    'EZHDHTFL',
    'HDDCHR',
    'HDDTHRFLNFSO',
    'HDDTSDPF',
  ])('writes %s so, in whatever order its mods come', (written) => {
    const list = written.match(/../g)!;
    for (const given of orders(list)) expect(acronymsInWrittenOrder(given).join('')).toBe(written);
  });

  it('keeps the canonical order for the mods players have no place for, after the others', () => {
    expect(acronymsInWrittenOrder(['MR', 'SV2', 'CL', 'TD', 'RX', 'DA', 'HR', 'NM'])).toEqual([
      'NM',
      'HR',
      'TD',
      'RX',
      'MR',
      'CL',
      'DA',
      'SV2',
    ]);
  });

  it('places a mod written with its rate by its acronym', () => {
    expect(acronymsInWrittenOrder(['HR', 'dt', 'DT(1.3x)', 'HD'])).toEqual([
      'HD',
      'dt',
      'DT(1.3x)',
      'HR',
    ]);
  });

  it('leaves the list it is given as it was', () => {
    const given = mods('HR', 'DT');
    expect(inWrittenOrder(given, (mod) => mod.acronym)).toEqual(mods('DT', 'HR'));
    expect(given).toEqual(mods('HR', 'DT'));
  });

  it('is how a play writes its mods, a card shows them and a style lists them', () => {
    const play = [...mods('HD', 'HR'), { acronym: 'DT', settings: { speed_change: 1.3 } }];
    expect(modAcronyms(play)).toEqual(['HD', 'DT(1.3x)', 'HR']);
    expect(modsToken(play)).toBe('HDDT(1.3x)HR');
    expect(shownMods(play, ['HD']).mods.map((mod) => mod.acronym)).toEqual(['DT', 'HR']);
    const values = sceneValues(sceneOf(play));
    expect(values.get('play.mods')).toBe('HD DT(1.3x) HR');
    expect(values.get('play.modList')).toEqual(mods('HD', 'DT', 'HR'));
  });
});

describe('what is stored, sent and looked up by', () => {
  it('keeps the canonical order of a play', () => {
    expect(normalizeMods(mods('HD', 'DT', 'HR'))).toEqual(mods('HD', 'HR', 'DT'));
    expect(modsFromLegacyBits(8 | 16 | 64)).toEqual(mods('HD', 'HR', 'DT'));
  });

  it('keeps the text of a combination of mods, read and written, and only shows it in the other order', () => {
    const options = { modsMode: 'custom', modsCombos: 'NM,HRDT,EZHTFL', modsHd: false };
    const filter = modsFilterFromOptions(options);
    expect(filter.combos).toEqual(['', 'HRDT', 'EZHTFL']);
    expect(modsFilterToOptions(filter).modsCombos).toBe('NM,HRDT,EZHTFL');
    expect(combinationOf(['DT', 'HR'])).toBe('HRDT');
    expect(leaderboardRequests(filter, []).map((request) => request.join(''))).toEqual([
      'NM',
      'HRDT',
      'HRNC',
      'EZHTFL',
    ]);
    expect(modsFilterLabel(filter, [])).toBe('NM, DTHR, EZHTFL');
  });

  it('keeps the order a clip lists its hidden mods in', () => {
    expect(hiddenModsOf(['HD', 'DT', 'HR'])).toEqual(['HR', 'DT', 'HD']);
    expect(withHiddenMods(['HD'], ['DT', 'HR'], true)).toEqual(['HR', 'DT', 'HD']);
  });

  it('keeps the canonical order in a best score added from the play, with its speed mod', () => {
    const play = [...mods('HD', 'HR'), { acronym: 'DT', settings: { speed_change: 1.3 } }];
    expect(addedTopPlayOfPlay('one', sceneOf(play)).mods).toBe('HDHRDT');
  });
});
