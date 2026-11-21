import { describe, expect, it } from 'vitest';
import { sceneValues } from '../src/style-pack/run/scene-values.ts';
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

  it('is made up: a sample name, and no picture to fetch', () => {
    expect(SAMPLE_SCENE_DATA.player.name).toBe('Sample Player');
    expect(SAMPLE_SCENE_DATA.player.online?.avatarUrl).toBeNull();
    expect(SAMPLE_SCENE_DATA.beatmap.backgroundUrl).toBeNull();
  });
});
