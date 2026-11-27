import { describe, expect, it } from 'vitest';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';

describe('SAMPLE_SCENE_DATA', () => {
  it('is a passed play with the website’s data and everything a card can show', () => {
    const { player, beatmap, play, online } = SAMPLE_SCENE_DATA;
    expect(play.failed).toBeNull();
    expect(player.online).not.toBeNull();
    expect(beatmap.online).not.toBeNull();
    expect(beatmap.strains).not.toBeNull();
    expect(online?.topPlays.length).toBeGreaterThan(3);
    expect(online?.topPlayIndex).not.toBeNull();
    expect(player.online!.monthlyPlayCounts.length).toBeGreaterThan(24);
  });

  it('gives a card’s values, none of them missing', () => {
    const values = sceneValues(SAMPLE_SCENE_DATA);
    for (const key of ['player.name.text', 'beatmap.title.text', 'play.pp.text', 'scene.online']) {
      expect(values.get(key), key).not.toBeNull();
      expect(values.get(key), key).not.toBeUndefined();
    }
    expect(values.get('scene.online')).toBe(true);
  });

  it('is made up, and has no picture to fetch', () => {
    expect(SAMPLE_SCENE_DATA.player.name).toBe('nightwhisk');
    expect(SAMPLE_SCENE_DATA.player.online?.avatarUrl).toBeNull();
    expect(SAMPLE_SCENE_DATA.player.online?.coverUrl).toBeNull();
    expect(SAMPLE_SCENE_DATA.beatmap.backgroundUrl).toBeNull();
    expect(SAMPLE_SCENE_DATA.pictures).toEqual({});
    for (const score of SAMPLE_SCENE_DATA.online!.topPlays) {
      expect(score.beatmap?.coverUrl).toBeNull();
    }
  });

  it('is the play of the card designs: its numbers, its best scores and its curves', () => {
    const { player, beatmap, play, online } = SAMPLE_SCENE_DATA;
    expect(play.auto).toBe(false);
    expect(beatmap.base).toMatchObject({ ar: 9, od: 8, bpm: { main: 180 }, lengthMs: 192_600 });
    expect(player.online!.countryName).toBe('Finland');
    expect(player.online!.badgeList).toHaveLength(player.online!.badges);
    expect(online!.topPlays.map((score) => score.beatmap?.title)).toHaveLength(8);
    expect(online!.topPlayIndex).toBe(3);
    // The play (584pp) sits between the 598pp and the 571pp score.
    expect(online!.topPlays[2]!.pp).toBeGreaterThan(play.pp!);
    expect(online!.topPlays[3]!.pp).toBeLessThan(play.pp!);
    const values = sceneValues(SAMPLE_SCENE_DATA);
    expect(values.get('player.monthlyPlays.span')).toBe('2018 – 2026');
    expect((values.get('player.monthlyPlays') as readonly Item[]).find((m) => m.peak)?.count).toBe(
      2410,
    );
    expect(values.get('beatmap.strainCurve.ticks')).toHaveLength(5);
    expect(values.get('beatmap.strainCurve.flashlight')).toBe(false);
  });
});
