import { describe, expect, it } from 'vitest';
import { localUtcOffset } from '../src/export/play-file-name.ts';
import { zonedDateToken } from '../src/text.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import { statusKind, statusToken, statusTokens } from '../src/text-status.ts';
import { formatTemplate } from '../src/text-template.ts';
import {
  badgeState,
  badgeText,
  beatmapFacts,
  beatmapPageUrl,
  fixedPlayTokens,
  modsOf,
  sceneFacts,
  thumbnailData,
} from '../src/thumbnail/thumbnail-data.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

const NOW = new Date(2026, 9, 30, 12).getTime();

describe('the status of a play', () => {
  it('lists #1, a new top play, then FC or the misses', () => {
    expect(statusTokens({ rank: 1, topPlay: true, misses: 0, sliderBreaks: null })).toEqual([
      '#1',
      'NEW TOP PLAY',
      'FC',
    ]);
    expect(statusTokens({ rank: 14, topPlay: true, misses: 1, sliderBreaks: null })).toEqual([
      'NEW TOP PLAY',
      '1 MISS',
    ]);
    expect(statusTokens({ rank: null, topPlay: false, misses: 3, sliderBreaks: null })).toEqual([
      '3 MISSES',
    ]);
    expect(statusTokens({ rank: null, topPlay: null, misses: null, sliderBreaks: null })).toEqual(
      [],
    );
  });

  it('colours badges by what they say', () => {
    expect(statusKind('#1')).toBe('first');
    expect(statusKind('NEW TOP PLAY')).toBe('topPlay');
    expect(statusKind('FC')).toBe('fc');
    expect(statusKind('2 MISSES')).toBe('miss');
    expect(statusKind('1 MISS')).toBe('miss');
    expect(statusKind('FAILED')).toBe('miss');
    expect(statusKind('MISSING')).toBeNull();
    expect(statusKind('GG')).toBeNull();
  });
});

describe('the data of the project’s own play', () => {
  it('fills every token, with values only (no units)', () => {
    const facts = sceneFacts(sampleSceneData({ online: true, failed: false }), 'Clean', NOW, null);
    expect(facts.values).toEqual({
      player: 'Sample Player',
      artist: 'Lumen Drift',
      title: 'Velvet Horizon',
      diff: 'Crimson Insane',
      mapper: 'Kaelin',
      stars: '7.21',
      mods: 'HDDT',
      acc: '98.71',
      pp: '584',
      combo: '1201',
      maxcombo: '1284',
      misses: '0',
      sliderbreaks: '0',
      fcpp: '617',
      bpm: '270',
      country: 'FI',
      rank: '1',
      grade: 'S',
      skin: 'Clean',
      date: '2026-10-12',
      beatmap_url: 'https://osu.ppy.sh/beatmapsets/3001#osu/9001',
    });
    const data = thumbnailData(facts, {});
    expect(data.status).toEqual(['#1', 'NEW TOP PLAY', 'FC']);
    // The token is the last fact; an automatic badge says the first.
    expect(data.values.status).toBe('FC');
    expect(badgeText('auto', data, '')).toBe('#1');
    expect(badgeText('miss', data, '')).toBe('FC');
    expect(badgeText('topPlay', data, '')).toBe('NEW TOP PLAY');
    expect(badgeText('first', data, '')).toBe('#1');
    expect(badgeText('custom', data, 'GG')).toBe('GG');
    expect(data.mods).toEqual(['HD', 'DT']);
  });

  it('has a badge that claims a fact say it only when the data states it', () => {
    const data = (status: Parameters<typeof thumbnailData>[0]['status']) =>
      thumbnailData({ values: {}, status }, {});
    // Not first, not a new top play: the two badges have nothing to say.
    const plain = data({ rank: 3, topPlay: false, misses: 0, sliderBreaks: 0 });
    expect(badgeText('first', plain, '')).toBe('');
    expect(badgeText('topPlay', plain, '')).toBe('');
    // Unknown is not a claim either.
    const unknown = data({ rank: null, topPlay: null, misses: null, sliderBreaks: null });
    expect(badgeText('first', unknown, '')).toBe('');
    expect(badgeText('topPlay', unknown, '')).toBe('');
    // First place without a new top play, and the other way round.
    const first = data({ rank: 1, topPlay: false, misses: 0, sliderBreaks: 0 });
    expect(badgeText('first', first, '')).toBe('#1');
    expect(badgeText('topPlay', first, '')).toBe('');
    const best = data({ rank: 7, topPlay: true, misses: 0, sliderBreaks: 0 });
    expect(badgeText('first', best, '')).toBe('');
    expect(badgeText('topPlay', best, '')).toBe('NEW TOP PLAY');
  });

  it('says for each badge whether it is drawn and, when not, which fact takes it away', () => {
    const data = (
      status: Parameters<typeof thumbnailData>[0]['status'],
      fields: Parameters<typeof thumbnailData>[1] = {},
    ) => thumbnailData({ values: {}, status }, fields);
    const notDrawn = (state: ReturnType<typeof badgeState>) =>
      state.drawn ? null : { wouldSay: state.wouldSay, reason: state.reason };
    const base = { rank: 3, topPlay: false, misses: 0, sliderBreaks: 0 };

    // Drawn: the text the badge says.
    expect(badgeState('first', data({ ...base, rank: 1 }), '')).toEqual({
      drawn: true,
      text: '#1',
    });
    expect(badgeState('custom', data(base), 'GG')).toEqual({ drawn: true, text: 'GG' });

    // #1: the place it has, or why it has none.
    expect(notDrawn(badgeState('first', data(base), ''))).toEqual({
      wouldSay: '#1',
      reason: 'Not drawn: this play is #3 on the leaderboard.',
    });
    expect(notDrawn(badgeState('first', data({ ...base, rank: null }), ''))?.reason).toBe(
      'Not drawn: this play’s place on the leaderboard is not known.',
    );
    expect(notDrawn(badgeState('first', data({ ...base, rank: 0 }), ''))?.reason).toBe(
      'Not drawn: this play is not on the leaderboard.',
    );
    // New top play: no, and not known.
    expect(notDrawn(badgeState('topPlay', data(base), ''))).toEqual({
      wouldSay: 'NEW TOP PLAY',
      reason: 'Not drawn: this play is not a new top play.',
    });
    expect(notDrawn(badgeState('topPlay', data({ ...base, topPlay: null }), ''))?.reason).toBe(
      'Not drawn: whether this play is a new top play is not known.',
    );
    // FC or misses: a failed play with no miss, and misses the data does not tell.
    expect(notDrawn(badgeState('miss', data({ ...base, failed: true }), ''))).toEqual({
      wouldSay: 'FC',
      reason: 'Not drawn: a failed play with no miss is not an FC.',
    });
    expect(notDrawn(badgeState('miss', data({ ...base, misses: null }), ''))?.reason).toBe(
      'Not drawn: the number of misses is not known.',
    );
    // Auto: nothing to say about the play.
    expect(
      notDrawn(
        badgeState(
          'auto',
          data({ rank: null, topPlay: null, misses: null, sliderBreaks: null }),
          '',
        ),
      ),
    ).toEqual({
      wouldSay: 'STATUS',
      reason: 'Not drawn: the data tells no status for this play.',
    });
    // Custom: nothing written, or only blanks (its would-be text is what was written).
    expect(notDrawn(badgeState('custom', data(base), ''))).toEqual({
      wouldSay: 'TEXT',
      reason: 'Not drawn: the badge has no text.',
    });
    expect(notDrawn(badgeState('custom', data(base), '   '))?.wouldSay).toBe('TEXT');
    // A custom text whose tokens fill in to nothing is blank too; it keeps what was written.
    expect(notDrawn(badgeState('custom', data(base), '{x}', () => ' '))).toEqual({
      wouldSay: '{x}',
      reason: 'Not drawn: the badge has no text.',
    });
    // A status typed in by hand takes the claims away, whatever the play is: not "this is #1".
    const typed = data(
      { ...base, rank: 1, topPlay: true },
      { status: { kind: 'manual', value: 'WR' } },
    );
    expect(notDrawn(badgeState('first', typed, ''))?.reason).toBe(
      'Not drawn: the status was typed in by hand.',
    );
    expect(notDrawn(badgeState('topPlay', typed, ''))?.reason).toBe(
      'Not drawn: the status was typed in by hand.',
    );
    // Also an empty status typed in (an automatic badge), and a place that is not known.
    const emptied = data(base, { status: { kind: 'manual', value: '' } });
    expect(notDrawn(badgeState('auto', emptied, ''))?.reason).toBe(
      'Not drawn: the status was typed in by hand.',
    );
    const unknownPlace = data({ ...base, rank: null }, { status: { kind: 'manual', value: 'WR' } });
    expect(notDrawn(badgeState('first', unknownPlace, ''))?.reason).toBe(
      'Not drawn: the status was typed in by hand.',
    );
    // The FC / misses badge does not read the status.
    expect(
      notDrawn(
        badgeState(
          'miss',
          data({ ...base, failed: true }, { status: { kind: 'manual', value: 'WR' } }),
          '',
        ),
      )?.reason,
    ).toBe('Not drawn: a failed play with no miss is not an FC.');
  });

  it('leaves what the osu! API gives empty without it', () => {
    const data = thumbnailData(
      sceneFacts(sampleSceneData({ online: false, failed: true }), 'Clean', NOW, null),
      {},
    );
    expect(data.values.rank).toBe('');
    expect(data.values.beatmap_url).toBe('');
    expect(data.values.pp).toBe('');
    expect(data.values.grade).toBe('F');
    // A failed play says it failed; its misses stay what the miss badge says.
    expect(data.status).toEqual(['FAILED']);
    expect(data.values.status).toBe('FAILED');
    expect(data.misses).toBe('8 MISSES');
  });
});

describe('the result of the project’s own play', () => {
  const sample = (play: object, failed = false) => {
    const data = sampleSceneData({ online: true, failed });
    return thumbnailData(
      sceneFacts({ ...data, play: { ...data.play, ...play } }, 'Clean', NOW, null),
      {},
    );
  };

  it('is a full combo without misses and slider breaks, and its caption says so', () => {
    const data = sample({ sliderBreaks: 0 });
    expect(data.result).toEqual({ kind: 'fc', text: 'FC', sub: null });
    expect(data.values.caption).toBe('#1 {HDDT} FC');
    expect(data.comboLabel).toBe('1201x');
  });

  it('takes the slider breaks of the play', () => {
    const data = sample({ sliderBreaks: 2 });
    expect(data.result).toEqual({ kind: 'sb', text: '2xSB', sub: null });
    expect(data.values.sliderbreaks).toBe('2');
    expect(data.comboLabel).toBe('1.2K / 1.3K');
  });

  it('follows the misses of a failed play, whose grade is F', () => {
    const data = sample({}, true);
    expect(data.values.grade).toBe('F');
    expect(data.result).toMatchObject({ kind: 'miss', text: '8x' });
  });

  it('is a full combo for Auto, whatever the engine counted', () => {
    const data = sample({
      auto: true,
      sliderBreaks: 5,
      counts: { count300: 1, count100: 0, count50: 0, countMiss: 4 },
    });
    expect(data.result).toEqual({ kind: 'fc', text: 'FC', sub: null });
    expect(data.values.sliderbreaks).toBe('0');
  });

  it('gives the country, the BPM and the pp of a full combo as values', () => {
    const { values } = sample({});
    expect(values).toMatchObject({ country: 'FI', bpm: '270', fcpp: '617' });
  });

  it('has none for a beatmap without a play', () => {
    const data = thumbnailData(
      beatmapFacts(
        { artist: 'A', title: 'T', version: 'V', creator: 'C', starRating: null },
        'Clean',
        null,
      ),
      {},
    );
    expect(data.result).toBeNull();
    expect(data.comboLabel).toBeNull();
    expect(data.values.caption).toBe('');
  });
});

describe('the status with slider breaks', () => {
  const status = (misses: number | null, sliderBreaks: number | null, more = {}) => ({
    rank: null,
    topPlay: null,
    misses,
    sliderBreaks,
    ...more,
  });

  it('says the slider breaks, not FC, for a play with no miss', () => {
    expect(statusTokens(status(0, 1))).toEqual(['1 SLIDER BREAK']);
    expect(statusTokens(status(0, 2))).toEqual(['2 SLIDER BREAKS']);
    expect(statusToken(status(0, 2))).toBe('2 SLIDER BREAKS');
    expect(statusKind('2 SLIDER BREAKS')).toBe('miss');
    expect(statusKind('1 SLIDER BREAK')).toBe('miss');
  });

  it('keeps the misses when there are some, and FC when there is nothing', () => {
    expect(statusTokens(status(3, 2))).toEqual(['3 MISSES']);
    expect(statusTokens(status(0, 0))).toEqual(['FC']);
    expect(statusTokens(status(0, null))).toEqual(['FC']);
  });

  it('reaches the badges and the thumbnail’s data', () => {
    const facts = { values: {}, status: status(0, 2) };
    const data = thumbnailData(facts, {});
    expect(data.status).toEqual(['2 SLIDER BREAKS']);
    expect(data.misses).toBe('2 SLIDER BREAKS');
    expect(badgeText('miss', data, '')).toBe('2 SLIDER BREAKS');
    expect(data.values.status).toBe('2 SLIDER BREAKS');
  });

  it('is never FC for a failed play without a miss or a slider break', () => {
    const facts = { values: { grade: 'F', mods: 'HD' }, status: status(0, 0, { failed: true }) };
    const data = thumbnailData(facts, {});
    expect(data.result).toBeNull();
    // It says that it failed, and nothing of how it went.
    expect(data.status).toEqual(['FAILED']);
    expect(data.values.status).toBe('FAILED');
    expect(data.misses).toBe('');
    expect(data.values.caption).toBe('{HD}');
    // With a miss or a slider break it is told as for any play.
    expect(
      thumbnailData({ ...facts, status: status(2, 0, { failed: true }) }, {}).result?.kind,
    ).toBe('miss');
    expect(
      thumbnailData({ ...facts, status: status(0, 1, { failed: true }) }, {}).result?.kind,
    ).toBe('sb');
  });

  it('takes the failure from the play', () => {
    const data = sampleSceneData({ online: true, failed: true });
    const facts = sceneFacts(
      { ...data, play: { ...data.play, counts: { ...data.play.counts, countMiss: 0 } } },
      'Clean',
      NOW,
      null,
    );
    expect(thumbnailData(facts, {}).result).toBeNull();
  });
});

describe('the BPM of a beatmap alone', () => {
  it('is the difficulty’s main BPM, rounded', () => {
    const difficulty = { artist: 'A', title: 'T', version: 'V', creator: 'C', starRating: null };
    expect(beatmapFacts({ ...difficulty, bpm: 174.5 }, 'Clean', null).values.bpm).toBe('175');
    expect(beatmapFacts({ ...difficulty, bpm: null }, 'Clean', null).values.bpm).toBe('');
    expect(beatmapFacts(difficulty, 'Clean', null).values.bpm).toBe('');
  });
});

describe('values typed by the user', () => {
  it('drive the result like the play’s own: typed misses and slider breaks', () => {
    const facts = sceneFacts(sampleSceneData({ online: false, failed: false }), 'Clean', NOW, null);
    const typed = (fields: Parameters<typeof thumbnailData>[1]) => thumbnailData(facts, fields);
    expect(typed({ misses: { kind: 'manual', value: '3' } }).result).toMatchObject({
      kind: 'miss',
      text: '3x',
    });
    expect(
      typed({
        misses: { kind: 'manual', value: '3' },
        sliderbreaks: { kind: 'manual', value: '2' },
      }).result,
    ).toEqual({ kind: 'miss', text: '3x', sub: '2xSB' });
    expect(typed({ sliderbreaks: { kind: 'manual', value: '1' } }).result).toEqual({
      kind: 'sb',
      text: '1xSB',
      sub: null,
    });
    // A typed value that cannot be read is not taken: the source's stays.
    expect(typed({ misses: { kind: 'manual', value: '' } }).result).toEqual({
      kind: 'fc',
      text: 'FC',
      sub: null,
    });
    expect(typed({ sliderbreaks: { kind: 'manual', value: 'many' } }).result?.kind).toBe('fc');
    // Typed counts read like typed combos: a thousands separator, a K and a unit after the number.
    expect(typed({ misses: { kind: 'manual', value: '1,000' } }).result?.text).toBe('1000x');
    expect(typed({ sliderbreaks: { kind: 'manual', value: '1.2K' } }).result?.text).toBe('1200xSB');
    expect(typed({ misses: { kind: 'manual', value: '12 keys' } }).result?.text).toBe('12x');
    expect(typed({ misses: { kind: 'manual', value: 'lots' } }).misses).toBe('FC');
  });

  it('replace the caption, and its default follows what was typed', () => {
    const facts = sceneFacts(sampleSceneData({ online: true, failed: false }), 'Clean', NOW, null);
    expect(
      thumbnailData(facts, { caption: { kind: 'manual', value: 'my {words}' } }).values.caption,
    ).toBe('my {words}');
    const data = thumbnailData(facts, {
      rank: { kind: 'manual', value: '#12' },
      mods: { kind: 'manual', value: 'FL' },
      misses: { kind: 'manual', value: '1' },
    });
    expect(data.values.caption).toBe('#12 {FL} 1x');
  });
});

describe('values typed by the user, in the status', () => {
  const facts = sceneFacts(sampleSceneData({ online: false, failed: false }), 'Clean', NOW, null);

  it('take the place of the source’s, and the status follows them', () => {
    const data = thumbnailData(facts, {
      player: { kind: 'manual', value: 'Someone Else' },
      rank: { kind: 'manual', value: '#1' },
      misses: { kind: 'manual', value: '2' },
      mods: { kind: 'manual', value: '+HD, HR' },
      title: { kind: 'source' },
    });
    expect(data.values.player).toBe('Someone Else');
    expect(data.values.title).toBe('Velvet Horizon');
    expect(data.status).toEqual(['#1', '2 MISSES']);
    expect(data.values.status).toBe('2 MISSES');
    expect(data.misses).toBe('2 MISSES');
    expect(data.mods).toEqual(['HD', 'HR']);
  });

  it('give a typed status to automatic badges', () => {
    const data = thumbnailData(facts, { status: { kind: 'manual', value: 'WORLD FIRST' } });
    expect(data.values.status).toBe('WORLD FIRST');
    expect(badgeText('auto', data, '')).toBe('WORLD FIRST');
  });

  it('fill templates through the one token syntax, unknown tokens kept and reported', () => {
    const data = thumbnailData(facts, {});
    expect(formatTemplate('{pp}pp {{x}} {nope}', data.values, { purpose: 'thumbnail' })).toEqual({
      text: '584pp {x} {nope}',
      unknownTokens: ['{nope}'],
      missingFields: [],
    });
  });

  it('gives no place when the leaderboard is filtered by mods, as it is not a place on the map', () => {
    const scene = sampleSceneData({ online: true, failed: false });
    const withFilter = (leaderboardFilter: string | null) => ({
      ...scene,
      online: { ...scene.online!, leaderboardFilter },
    });
    const plain = thumbnailData(sceneFacts(withFilter(null), 'Clean', NOW, null), {});
    expect(plain.values.rank).toBe('1');
    expect(plain.status[0]).toBe('#1');
    const filtered = thumbnailData(sceneFacts(withFilter('HDDT'), 'Clean', NOW, null), {});
    expect(filtered.values.rank).toBe('');
    expect(filtered.status).not.toContain('#1');
    expect(filtered.values.caption).not.toContain('#1');
  });

  it('calls a play a new top play only when it is new', () => {
    const scene = sampleSceneData({ online: true, failed: false });
    const withNew = (topPlayIsNew: boolean) => ({
      ...scene,
      online: { ...scene.online!, topPlayIsNew },
    });
    const newer = thumbnailData(sceneFacts(withNew(true), 'Clean', NOW, null), {});
    expect(newer.status).toContain('NEW TOP PLAY');
    const older = thumbnailData(sceneFacts(withNew(false), 'Clean', NOW, null), {});
    expect(older.status).not.toContain('NEW TOP PLAY');
  });

  it('write the star rating as every other text of the same map does', () => {
    // 5.996 is 5.99 as lazer shows it, in the card's text and in the thumbnail's alike.
    const scene = sampleSceneData({ online: true, failed: false });
    const data = { ...scene, beatmap: { ...scene.beatmap, stars: 5.996 } };
    expect(sceneText(data, 'beatmap.stars')).toBe('5.99');
    expect(thumbnailData(sceneFacts(data, 'Clean', NOW, null), {}).values.stars).toBe('5.99');
  });

  it('read mods however they are written', () => {
    expect(modsOf('HDDT')).toEqual(['HD', 'DT']);
    expect(modsOf('hd dt')).toEqual(['HD', 'DT']);
    expect(modsOf('NM')).toEqual([]);
    expect(modsOf('')).toEqual([]);
  });
});

describe('the data of a beatmap alone', () => {
  const difficulty = {
    artist: 'Lumen Drift',
    title: 'Velvet Horizon',
    version: 'Crimson Insane',
    creator: 'Kaelin',
    starRating: 5.5,
  };

  it('leaves the play’s tokens empty for a beatmap alone', () => {
    const data = thumbnailData(beatmapFacts(difficulty, 'Clean', null), {});
    expect(data.values.player).toBeUndefined();
    expect(data.values.stars).toBe('5.50');
    expect(data.status).toEqual([]);
    expect(formatTemplate('{player}|{title}', data.values, { purpose: 'thumbnail' }).text).toBe(
      '|Velvet Horizon',
    );
  });
});

describe('the tokens a play keeps as it goes', () => {
  it('are its own date, the skin and the page by the `.osu` ids, else the website’s', () => {
    const ids = { beatmapSetId: 12, beatmapId: 34 };
    const online = { beatmapsetId: 56, beatmapId: 78 };
    expect(fixedPlayTokens({ playedAt: NOW, skin: 'Clean', ids, online })).toEqual({
      date: '2026-10-30',
      skin: 'Clean',
      beatmap_url: 'https://osu.ppy.sh/beatmapsets/12#osu/34',
    });
    expect(
      fixedPlayTokens({
        playedAt: null,
        skin: '',
        ids: { beatmapSetId: null, beatmapId: null },
        online,
      }),
    ).toEqual({ date: '', skin: '', beatmap_url: 'https://osu.ppy.sh/beatmapsets/56#osu/78' });
    expect(fixedPlayTokens({ playedAt: null, skin: '', ids: null, online: null }).beatmap_url).toBe(
      '',
    );
  });

  it('write the date in the zone given, the same in any zone of this computer', () => {
    const late = Date.UTC(2026, 9, 31, 23, 30);
    const date = (utcOffset: number | null) =>
      fixedPlayTokens({ playedAt: late, utcOffset, skin: '', ids: null, online: null }).date;
    const zone = process.env.TZ;
    try {
      for (const here of ['Asia/Tokyo', 'America/Los_Angeles', 'UTC']) {
        process.env.TZ = here;
        expect([date(540), date(0), date(-480)]).toEqual([
          '2026-11-01',
          '2026-10-31',
          '2026-10-31',
        ]);
        // Without a zone: this computer's, as the thumbnail and the player write it.
        expect(date(null)).toBe(zonedDateToken(late, localUtcOffset(late)));
      }
      process.env.TZ = 'Asia/Tokyo';
      expect(localUtcOffset(late)).toBe(540);
      process.env.TZ = 'UTC';
      expect(Object.is(localUtcOffset(late), 0)).toBe(true);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('give the short status the last fact of the status', () => {
    expect(statusToken({ rank: 1, topPlay: true, misses: 0, sliderBreaks: null })).toBe('FC');
    expect(statusToken({ rank: null, topPlay: null, misses: 2, sliderBreaks: null })).toBe(
      '2 MISSES',
    );
    expect(statusToken({ rank: 1, topPlay: null, misses: null, sliderBreaks: null })).toBe('#1');
    expect(statusToken({ rank: null, topPlay: null, misses: null, sliderBreaks: null })).toBe('');
  });
});

describe('the beatmap’s page', () => {
  it('is by the ids the .osu gives, before the website’s', () => {
    expect(beatmapPageUrl({ beatmapSetId: 12, beatmapId: 34 })).toBe(
      'https://osu.ppy.sh/beatmapsets/12#osu/34',
    );
    expect(beatmapPageUrl({ beatmapSetId: 12, beatmapId: null })).toBe(
      'https://osu.ppy.sh/beatmapsets/12',
    );
    expect(beatmapPageUrl({ beatmapSetId: null, beatmapId: 34 })).toBe('');
    expect(beatmapPageUrl(null)).toBe('');
    const local = { beatmapSetId: 77, beatmapId: 88 };
    const online = sampleSceneData({ online: true, failed: false });
    expect(sceneFacts(online, 'Clean', NOW, local).values.beatmap_url).toBe(
      'https://osu.ppy.sh/beatmapsets/77#osu/88',
    );
    const offline = sampleSceneData({ online: false, failed: false });
    expect(sceneFacts(offline, 'Clean', NOW, { beatmapSetId: 77 }).values.beatmap_url).toBe(
      'https://osu.ppy.sh/beatmapsets/77',
    );
    const difficulty = {
      artist: 'A',
      title: 'T',
      version: 'V',
      creator: 'C',
      starRating: null,
    };
    expect(beatmapFacts(difficulty, 'Clean', local).values.beatmap_url).toBe(
      'https://osu.ppy.sh/beatmapsets/77#osu/88',
    );
  });
});
