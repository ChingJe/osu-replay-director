/**
 * The mods filter of a leaderboard: the combinations it can name, the requests it asks the
 * website for (by exact combination, with HD/SD/PF variants and NC beside DT), its text, and the
 * choices the inspector refuses.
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
    const many = COMBINATION_MODS.map((mod) => mod).concat(['EZHR', 'NFDT']);
    const read = modsFilterFromOptions({ [MODS_OPTION_KEYS.combos]: many.join(',') });
    expect(read.combos).toHaveLength(MAX_COMBINATIONS);
    expect(read.combos).toEqual(many.slice(0, MAX_COMBINATIONS));
  });
});

describe('combinationRequests', () => {
  it('asks for DT with every variant, and for NC likewise', () => {
    // The example of the design: DT and NC, each without and with HD, without, with SD or PF.
    const requests = texts(combinationRequests(custom(['DT']), ['DT']));
    expect(requests).toHaveLength(12);
    expect(requests.sort()).toEqual(
      [
        'DT',
        'DTSD',
        'DTPF',
        'DTHD',
        'DTHDSD',
        'DTHDPF',
        'NC',
        'NCSD',
        'NCPF',
        'NCHD',
        'NCHDSD',
        'NCHDPF',
      ].sort(),
    );
  });

  it('asks for one request per variant of a combination without DT', () => {
    expect(texts(combinationRequests(custom(['HR']), ['HR'])).sort()).toEqual(
      ['HR', 'HRSD', 'HRPF', 'HRHD', 'HRHDSD', 'HRHDPF'].sort(),
    );
  });

  it('asks for the combination alone with every variant off', () => {
    expect(texts(combinationRequests(custom(['HR'], OFF), ['HR']))).toEqual(['HR']);
    expect(texts(combinationRequests(custom(['DT'], OFF), ['DT']))).toEqual(['DT', 'NC']);
  });

  it('switches each variant on its own', () => {
    expect(texts(combinationRequests(custom(['HR'], { ...OFF, hd: true }), ['HR']))).toEqual([
      'HR',
      'HRHD',
    ]);
    expect(texts(combinationRequests(custom(['HR'], { ...OFF, sd: true }), ['HR']))).toEqual([
      'HR',
      'HRSD',
    ]);
    expect(texts(combinationRequests(custom(['HR'], { ...OFF, pf: true }), ['HR']))).toEqual([
      'HR',
      'HRPF',
    ]);
  });

  it('never asks for SD and PF together', () => {
    for (const request of combinationRequests(custom(['HR']), ['HR'])) {
      expect(request.includes('SD') && request.includes('PF')).toBe(false);
    }
  });

  it('writes NM as the website does, and NM with a variant as that mod', () => {
    expect(combinationRequests(custom([], OFF), [])).toEqual([['NM']]);
    expect(texts(combinationRequests(custom(['']), [])).sort()).toEqual(
      ['NM', 'SD', 'PF', 'HD', 'HDSD', 'HDPF'].sort(),
    );
  });

  it('lists the mods in the order of the seven, then the variants', () => {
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
    expect(requests.at(-1)).toEqual(['EZ', 'NF', 'HT', 'HR', 'NC', 'FL', 'SO', 'HD', 'PF']);
  });

  it('never sends CL', () => {
    for (const request of combinationRequests(custom(['DT']), ['DT'])) {
      expect(request).not.toContain('CL');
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
    expect(requests).toHaveLength(12);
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

  it('asks once for a request that two combinations share', () => {
    // NM with HD and HD alone are the same request, as are DT's NC form and the NC of HT-less ones.
    const requests = texts(leaderboardRequests(custom([''], { ...OFF, hd: true }), []));
    expect(requests).toEqual(['NM', 'HD']);
    const twice = texts(leaderboardRequests(custom(['HR', 'HR']), []));
    expect(twice).toHaveLength(6);
  });

  it('does not ask for more than the limit of one minute', () => {
    // Three combinations with DT take 36 requests.
    const filter = custom(['DT', 'HRDT', 'EZDT']);
    expect(requestCount(filter, [])).toBe(36);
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
    expect(requestCount(custom(['HR']), [])).toBe(6);
    expect(requestCount(custom([]), [])).toBe(0);
    expect(requestCount({ ...DEFAULT_MODS_FILTER, mode: 'replay' }, ['HR', 'DT'])).toBe(12);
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
    // 6 + 12 = 18 now; adding another DT takes it to 30 (allowed), a third to 42.
    expect(combinationRefusal(custom(['HR', 'DT']), 'EZDT')).toBeNull();
    expect(combinationRefusal(custom(['HR', 'DT', 'EZDT']), 'NFDT')).toBe('requests');
    expect(combinationRefusal(custom(['DT', 'HRDT']), 'EZDT')).toBe('requests');
  });
});
