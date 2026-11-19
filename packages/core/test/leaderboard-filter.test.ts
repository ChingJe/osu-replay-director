/**
 * The mods filter of a leaderboard: the combinations it can name, the requests it asks the
 * website for (by exact combination, with and without HD, and NC beside DT; never SD, PF or CL),
 * its text, and the choices the inspector refuses.
 */
import { describe, expect, it } from 'vitest';
import {
  COMBINATION_MODS,
  DEFAULT_MODS_FILTER,
  MAX_COMBINATIONS,
  MAX_LEADERBOARD_REQUESTS,
  MODS_OPTION_KEYS,
  combinationOf,
  combinationRefusal,
  combinationRequests,
  effectiveModsFilter,
  leaderboardRequests,
  modsFilterFromOptions,
  modsFilterLabel,
  modsFilterToOptions,
  parseCombination,
  replayCombination,
  requestCount,
} from '../src/widgets/leaderboard-filter.ts';
import type { LeaderboardModsFilter } from '../src/widgets/leaderboard-filter.ts';

const custom = (
  combos: string[],
  flags: Partial<Pick<LeaderboardModsFilter, 'hd' | 'sd' | 'pf'>> = {},
): LeaderboardModsFilter => ({ mode: 'custom', combos, hd: true, sd: true, pf: true, ...flags });
const OFF = { hd: false, sd: false, pf: false };
/** The requests as texts (`HDDT` for the mods HD and DT), for short expectations. */
const texts = (requests: string[][]): string[] => requests.map((mods) => mods.join(''));

describe('parseCombination', () => {
  it('accepts NM, the empty text and mods of the seven in their order', () => {
    expect(parseCombination('NM')).toBe('');
    expect(parseCombination('')).toBe('');
    expect(parseCombination('DT')).toBe('DT');
    expect(parseCombination('HRDT')).toBe('HRDT');
    expect(parseCombination(COMBINATION_MODS.join(''))).toBe(COMBINATION_MODS.join(''));
  });

  it('refuses other mods, the wrong order, repeats, odd lengths and lower case', () => {
    for (const bad of ['HD', 'DTHR', 'DTDT', 'DTH', 'dt', 'NC', 'CL', 'DT HR', 'NMDT']) {
      expect(parseCombination(bad)).toBeNull();
    }
  });
});

describe('effectiveModsFilter', () => {
  it('resets what the mode has no use for', () => {
    const stray = { ...custom(['DT', 'HR'], { sd: false, hd: false }) };
    expect(effectiveModsFilter({ ...stray, mode: 'global' })).toEqual({
      ...DEFAULT_MODS_FILTER,
      combos: [],
    });
    expect(effectiveModsFilter({ ...stray, mode: 'replay' })).toEqual({
      mode: 'replay',
      combos: [],
      hd: false,
      sd: false,
      pf: true,
    });
    expect(effectiveModsFilter(stray)).toEqual(stray);
  });

  it('gives a copy: the filter it is given is not changed through it', () => {
    const effective = effectiveModsFilter(DEFAULT_MODS_FILTER);
    expect(effective).not.toBe(DEFAULT_MODS_FILTER);
    expect(effective.combos).not.toBe(DEFAULT_MODS_FILTER.combos);
  });
});

describe('the stored form', () => {
  it('reads and writes the five options', () => {
    const filter = custom(['', 'DT', 'HRDT'], { sd: false });
    const options = modsFilterToOptions(filter);
    expect(options).toEqual({
      modsMode: 'custom',
      modsCombos: 'NM,DT,HRDT',
      modsHd: true,
      modsSd: false,
      modsPf: true,
    });
    expect(modsFilterFromOptions(options)).toEqual(filter);
  });

  it('reads the default from missing options', () => {
    expect(modsFilterFromOptions({})).toEqual(DEFAULT_MODS_FILTER);
    expect(Object.isFrozen(DEFAULT_MODS_FILTER)).toBe(true);
    expect(Object.isFrozen(DEFAULT_MODS_FILTER.combos)).toBe(true);
    expect(DEFAULT_MODS_FILTER).toEqual({
      mode: 'global',
      combos: [],
      hd: true,
      sd: true,
      pf: true,
    });
  });

  it('leaves out invalid and repeated combinations and reads an invalid mode as global', () => {
    const read = modsFilterFromOptions({
      [MODS_OPTION_KEYS.mode]: 'everything',
      [MODS_OPTION_KEYS.combos]: 'DT, HD,DT,,NM,NM,x,HRDT',
      [MODS_OPTION_KEYS.hd]: 'yes',
    });
    expect(read.mode).toBe('global');
    expect(read.combos).toEqual(['DT', '', 'HRDT']);
    expect(read.hd).toBe(true);
  });

  it('keeps at most eight combinations', () => {
    const many: string[] = [...COMBINATION_MODS, 'EZHR', 'NFDT'];
    const read = modsFilterFromOptions({ [MODS_OPTION_KEYS.combos]: many.join(',') });
    expect(read.combos).toHaveLength(MAX_COMBINATIONS);
    expect(read.combos).toEqual(many.slice(0, MAX_COMBINATIONS));
  });
});

describe('combinationRequests', () => {
  it('asks for DT and NC, each without and with HD', () => {
    const requests = texts(combinationRequests(custom(['DT']), ['DT']));
    expect(requests).toHaveLength(4);
    expect(requests.sort()).toEqual(['DT', 'DTHD', 'NC', 'NCHD'].sort());
  });

  it('asks for a combination without DT with and without HD', () => {
    expect(texts(combinationRequests(custom(['HR']), ['HR']))).toEqual(['HR', 'HRHD']);
  });

  it('asks for the combination alone with HD off', () => {
    expect(texts(combinationRequests(custom(['HR'], OFF), ['HR']))).toEqual(['HR']);
    expect(texts(combinationRequests(custom(['DT'], OFF), ['DT']))).toEqual(['DT', 'NC']);
  });

  it('is not changed by the SD and PF switches', () => {
    const asked = texts(combinationRequests(custom(['DT']), ['DT']));
    for (const flags of [{ sd: false }, { pf: false }, { sd: false, pf: false }]) {
      expect(texts(combinationRequests(custom(['DT'], flags), ['DT']))).toEqual(asked);
    }
  });

  it('writes NM as the website does, and NM with a variant as that mod', () => {
    expect(combinationRequests(custom([], OFF), [])).toEqual([['NM']]);
    expect(texts(combinationRequests(custom(['']), []))).toEqual(['NM', 'HD']);
  });

  it('lists the mods in the order of the seven, then HD', () => {
    const requests = combinationRequests(custom(['EZNFHTHRDTFLSO']), [
      'EZ',
      'NF',
      'HT',
      'HR',
      'DT',
      'FL',
      'SO',
    ]);
    expect(requests[0]).toEqual(['EZ', 'NF', 'HT', 'HR', 'DT', 'FL', 'SO']);
    expect(requests.at(-1)).toEqual(['EZ', 'NF', 'HT', 'HR', 'NC', 'FL', 'SO', 'HD']);
  });

  it('never sends SD, PF or CL', () => {
    for (const request of combinationRequests(custom(['DT']), ['DT'])) {
      for (const ignored of ['SD', 'PF', 'CL']) expect(request).not.toContain(ignored);
    }
  });
});

describe('replayCombination', () => {
  it('drops HD, SD, PF and CL and counts NC as DT', () => {
    expect(replayCombination(['HD', 'NC', 'CL'])).toEqual(['DT']);
    expect(replayCombination(['HD', 'HR', 'DT', 'CL'])).toEqual(['HR', 'DT']);
    expect(replayCombination(['SD', 'PF', 'HD', 'CL'])).toEqual([]);
  });

  it('keeps a mod outside the seven as it is', () => {
    expect(replayCombination(['HR', 'TD'])).toEqual(['HR', 'TD']);
    expect(replayCombination(['DT', 'DC', 'TD'])).toEqual(['DT', 'DC', 'TD']);
  });

  it('is the same for DT and NC listed together, and for any case and order', () => {
    expect(replayCombination(['dt', 'NC'])).toEqual(['DT']);
    expect(replayCombination(['DT', 'HR'])).toEqual(['HR', 'DT']);
  });
});

describe('leaderboardRequests', () => {
  it('has none for the global leaderboard', () => {
    expect(leaderboardRequests(DEFAULT_MODS_FILTER, ['DT'])).toEqual([]);
  });

  it('has none for a custom filter without a combination', () => {
    expect(leaderboardRequests(custom([]), [])).toEqual([]);
  });

  it('asks as the replay for "same as replay"', () => {
    const filter: LeaderboardModsFilter = { ...DEFAULT_MODS_FILTER, mode: 'replay' };
    const requests = texts(leaderboardRequests(filter, ['HD', 'NC', 'CL']));
    expect(requests).toHaveLength(4);
    expect(requests).toContain('DT');
    expect(requests).toContain('NCHD');
    // The replay's own HD is a variant, not part of the combination.
    expect(leaderboardRequests({ ...filter, ...OFF }, ['HD', 'DT'])).toEqual([['DT'], ['NC']]);
  });

  it('asks for the mods outside the seven that the replay has', () => {
    const filter: LeaderboardModsFilter = { ...DEFAULT_MODS_FILTER, mode: 'replay', ...OFF };
    expect(leaderboardRequests(filter, ['HR', 'TD'])).toEqual([['HR', 'TD']]);
  });

  it('asks as NM for a replay without mods', () => {
    const filter: LeaderboardModsFilter = { ...DEFAULT_MODS_FILTER, mode: 'replay', ...OFF };
    expect(leaderboardRequests(filter, [])).toEqual([['NM']]);
    expect(leaderboardRequests(filter, ['HD', 'CL'])).toEqual([['NM']]);
  });

  it('asks for NM with HD as HD, and never repeats a request', () => {
    const requests = texts(leaderboardRequests(custom([''], { ...OFF, hd: true }), []));
    expect(requests).toEqual(['NM', 'HD']);
    const many = texts(leaderboardRequests(custom(['HR', 'DT', 'HRDT']), []));
    expect(new Set(many).size).toBe(many.length);
  });

  it('does not ask for more than the limit of one minute', () => {
    // Eight combinations with DT would take 32 requests.
    const filter = custom(['DT', 'HRDT', 'EZDT', 'NFDT', 'EZNFDT', 'HRDTFL', 'DTSO', 'HRDTSO']);
    expect(requestCount(filter, [])).toBe(32);
    expect(leaderboardRequests(filter, [])).toHaveLength(MAX_LEADERBOARD_REQUESTS);
  });

  it('keeps the order of the combinations, then of the forms', () => {
    const requests = texts(leaderboardRequests(custom(['HR', 'DT'], OFF), []));
    expect(requests).toEqual(['HR', 'DT', 'NC']);
  });
});

describe('requestCount', () => {
  it('is one for the global leaderboard', () => {
    expect(requestCount(DEFAULT_MODS_FILTER, [])).toBe(1);
  });

  it('counts the requests of each mode', () => {
    expect(requestCount(custom(['HR']), [])).toBe(2);
    expect(requestCount(custom([]), [])).toBe(0);
    expect(requestCount({ ...DEFAULT_MODS_FILTER, mode: 'replay' }, ['HR', 'DT'])).toBe(4);
  });
});

describe('modsFilterLabel', () => {
  it('is empty for the global leaderboard', () => {
    expect(modsFilterLabel(DEFAULT_MODS_FILTER, ['DT'])).toBe('');
  });

  it('joins the combinations with a comma and writes NM out', () => {
    expect(modsFilterLabel(custom(['', 'DT', 'HRDT']), [])).toBe('NM, DT, HRDT');
    expect(modsFilterLabel(custom([]), [])).toBe('');
  });

  it("is the replay's combination for same as replay", () => {
    const filter: LeaderboardModsFilter = { ...DEFAULT_MODS_FILTER, mode: 'replay' };
    expect(modsFilterLabel(filter, ['HD', 'NC', 'HR', 'CL'])).toBe('HRDT');
    expect(modsFilterLabel(filter, ['HD'])).toBe('NM');
  });
});

describe('the choices of the inspector', () => {
  it('writes the mods picked as a combination', () => {
    expect(combinationOf(['DT', 'HR'])).toBe('HRDT');
    expect(combinationOf([])).toBe('');
    expect(combinationOf(new Set(['SO', 'EZ']))).toBe('EZSO');
  });

  it('refuses a combination that is in the list', () => {
    expect(combinationRefusal(custom(['DT']), 'DT')).toBe('duplicate');
    expect(combinationRefusal(custom(['']), '')).toBe('duplicate');
    expect(combinationRefusal(custom(['DT']), 'HR')).toBeNull();
  });

  it('refuses the ninth combination', () => {
    const eight = custom(['EZ', 'NF', 'HT', 'HR', 'FL', 'SO', 'EZNF', 'EZHT'], OFF);
    expect(eight.combos).toHaveLength(MAX_COMBINATIONS);
    expect(combinationRefusal(eight, 'NFHT')).toBe('full');
  });

  it('refuses a combination that takes the requests past the limit', () => {
    // Seven combinations with DT take 28 requests (allowed); the eighth would take 32.
    const seven = ['DT', 'HRDT', 'EZDT', 'NFDT', 'EZNFDT', 'HRDTFL', 'DTSO'];
    expect(requestCount(custom(seven), [])).toBe(28);
    expect(combinationRefusal(custom(seven), 'HRDTSO')).toBe('requests');
    expect(combinationRefusal(custom(seven.slice(0, 6)), 'DTSO')).toBeNull();
    // With HD off nothing comes near the limit.
    expect(combinationRefusal(custom(seven, OFF), 'HRDTSO')).toBeNull();
  });
});
