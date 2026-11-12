import { describe, expect, it } from 'vitest';
import type { ReplayInfo } from '../src/api-library.ts';
import { localUtcOffset, zonedDateToken } from '../src/export/play-file-name.ts';
import { formatTemplate } from '../src/text-template.ts';
import {
  badgeText,
  beatmapFacts,
  beatmapPageUrl,
  fixedPlayTokens,
  modsOf,
  replayFacts,
  sceneFacts,
  statusKind,
  statusToken,
  statusTokens,
  thumbnailData,
} from '../src/thumbnail/thumbnail-data.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

const NOW = new Date(2026, 9, 30, 12).getTime();

describe('the status of a play', () => {
  it('lists #1, a new top play, then FC or the misses', () => {
    expect(statusTokens({ rank: 1, topPlay: true, misses: 0 })).toEqual([
      '#1',
      'NEW TOP PLAY',
      'FC',
    ]);
    expect(statusTokens({ rank: 14, topPlay: true, misses: 1 })).toEqual([
      'NEW TOP PLAY',
      '1 MISS',
    ]);
    expect(statusTokens({ rank: null, topPlay: false, misses: 3 })).toEqual(['3 MISSES']);
    expect(statusTokens({ rank: null, topPlay: null, misses: null })).toEqual([]);
  });

  it('colours badges by what they say', () => {
    expect(statusKind('#1')).toBe('first');
    expect(statusKind('NEW TOP PLAY')).toBe('topPlay');
    expect(statusKind('FC')).toBe('fc');
    expect(statusKind('2 MISSES')).toBe('miss');
    expect(statusKind('1 MISS')).toBe('miss');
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

  it('leaves what the osu! API gives empty without it', () => {
    const data = thumbnailData(
      sceneFacts(sampleSceneData({ online: false, failed: true }), 'Clean', NOW, null),
      {},
    );
    expect(data.values.rank).toBe('');
    expect(data.values.beatmap_url).toBe('');
    expect(data.values.pp).toBe('');
    expect(data.values.grade).toBe('F');
    expect(data.status).toEqual(['8 MISSES']);
    expect(data.misses).toBe('8 MISSES');
  });
});

describe('values typed by the user', () => {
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

  it('read mods however they are written', () => {
    expect(modsOf('HDDT')).toEqual(['HD', 'DT']);
    expect(modsOf('hd dt')).toEqual(['HD', 'DT']);
    expect(modsOf('NM')).toEqual([]);
    expect(modsOf('')).toEqual([]);
  });
});

describe('the data of the library', () => {
  const replay: ReplayInfo = {
    id: 'imported:0000000000000000',
    fileName: 'x.osr',
    beatmapMd5: 'a'.repeat(32),
    playerName: 'Sample Player',
    client: 'stable',
    version: 20260101,
    mods: [{ acronym: 'HR' }, { acronym: 'CL' }],
    timestamp: new Date(2026, 0, 2, 3).getTime(),
    counts: { n300: 100, n100: 0, n50: 0, geki: 0, katu: 0, miss: 1 },
    score: 1,
    maxCombo: 77,
    perfect: false,
    starRating: 6.183,
    pp: 612.49,
  };
  const difficulty = {
    artist: 'Lumen Drift',
    title: 'Velvet Horizon',
    version: 'Crimson Insane',
    creator: 'Kaelin',
    starRating: 5.5,
  };

  it('fills a replay’s tokens from what the library lists', () => {
    const facts = replayFacts(replay, difficulty, 'A', 'Clean', null);
    expect(facts.values).toMatchObject({
      player: 'Sample Player',
      title: 'Velvet Horizon',
      mapper: 'Kaelin',
      stars: '6.18',
      mods: 'HR',
      acc: '99.01',
      pp: '612',
      combo: '77',
      misses: '1',
      grade: 'A',
      date: '2026-01-02',
    });
    expect(facts.values.rank).toBeUndefined();
    expect(thumbnailData(facts, {}).status).toEqual(['1 MISS']);
  });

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
    expect(statusToken({ rank: 1, topPlay: true, misses: 0 })).toBe('FC');
    expect(statusToken({ rank: null, topPlay: null, misses: 2 })).toBe('2 MISSES');
    expect(statusToken({ rank: 1, topPlay: null, misses: null })).toBe('#1');
    expect(statusToken({ rank: null, topPlay: null, misses: null })).toBe('');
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
