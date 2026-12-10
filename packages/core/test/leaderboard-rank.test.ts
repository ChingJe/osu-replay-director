import { describe, expect, it } from 'vitest';
import { rankOfPlace, rankText } from '../src/widgets/leaderboard-rank.ts';
import { followFrame } from '../src/style-packs/run/follow.ts';
import type { FollowOptions } from '../src/style-packs/run/follow.ts';
import type { Item } from '../src/style-packs/run/values.ts';

describe('the rank of a place', () => {
  it('is the 1-based place where it is known, and none where it is not', () => {
    expect(rankOfPlace(0, true)).toBe(1);
    expect(rankOfPlace(11, true)).toBe(12);
    expect(rankOfPlace(0, false)).toBeNull();
    expect(rankOfPlace(49, false)).toBeNull();
  });

  it('is written as the number, or a dash where there is none', () => {
    expect(rankText(1)).toBe('1');
    expect(rankText(150)).toBe('150');
    expect(rankText(null)).toBe('—');
  });
});

describe('every user of the rule agrees with it', () => {
  const options: FollowOptions = {
    rows: 5,
    anchor: 'middle',
    duration: 400,
    places: 4,
    stretch: 3,
  };
  const items = (liveAt: number, liveRank: number | null): Item[] => {
    const list: Item[] = [];
    for (let i = 0; i < 6; i++) list.push({ rank: i + 1, 'rank.text': String(i + 1) });
    list.splice(liveAt, 0, { rank: liveRank, live: true });
    return list;
  };

  it('writes the live row of a follow with the rank of its place', () => {
    const known = followFrame(options, items(2, 3), null, 0)!;
    const live = known.rows.at(-1)!;
    expect(live.rank).toBe(rankOfPlace(2, true));
    expect(live['rank.text']).toBe(rankText(3));
  });

  it('writes no rank where the place of the live row is not known', () => {
    const frame = followFrame(options, items(6, null), null, 0)!;
    const live = frame.rows.at(-1)!;
    expect(live.rank).toBe(rankOfPlace(6, false));
    expect(live['rank.text']).toBe(rankText(null));
  });
});
