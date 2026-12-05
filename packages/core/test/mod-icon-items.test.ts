/**
 * The icons in the lists of mods of a card: a mod the clip's skin has an icon for carries it, every
 * other mod carries none, and with no skin nothing changes.
 */
import { describe, expect, it } from 'vitest';
import { modIconRef, modItem, parseModIconId } from '../src/style-packs/run/mod-icon-items.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

/** A skin that has an icon for `HD` (twice as wide as high) and `DT` (square), whatever else is asked. */
const SKIN: ModIconLookup = (acronym) =>
  acronym === 'HD'
    ? { image: modIconRef('skin:a', 'HD'), aspect: 2 }
    : acronym === 'DT'
      ? { image: modIconRef('skin:a', 'DT'), aspect: 1 }
      : null;

function items(values: Map<string, Value>, name: string): readonly Item[] {
  return values.get(name) as readonly Item[];
}

describe('the item of a mod', () => {
  it('has the icon and its aspect when the skin has one', () => {
    expect(modItem('HD', SKIN)).toEqual({
      acronym: 'HD',
      icon: { kind: 'image', source: 'modIcon', id: 'HD|skin:a' },
      'icon.aspect': 2,
    });
  });

  it('has no icon for a mod the skin has none for, for a mod written with its rate, or without a skin', () => {
    expect(modItem('HR', SKIN)).toEqual({ acronym: 'HR' });
    expect(modItem('DT(1.3x)', SKIN)).toEqual({ acronym: 'DT(1.3x)' });
    expect(modItem('HD', null)).toEqual({ acronym: 'HD' });
    expect(modItem('HD', undefined)).toEqual({ acronym: 'HD' });
  });

  it('names the skin and the mod in the id of its picture, and gives them back', () => {
    const ref = modIconRef('user:My | Skin', 'SV2');
    expect(parseModIconId(ref.id)).toEqual({ acronym: 'SV2', skinId: 'user:My | Skin' });
    expect(parseModIconId('|skin')).toBeNull();
    expect(parseModIconId('nothing')).toBeNull();
  });
});

describe('the lists of mods of a card', () => {
  it('carry the icons of the skin, and none of the rate-written mod', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const values = sceneValues(data, SKIN);
    const listed = items(values, 'play.modList');
    expect(listed.map((mod) => mod.acronym)).toEqual(['HD', 'DT']);
    expect(listed.map((mod) => mod['icon.aspect'] ?? null)).toEqual([2, 1]);
    const badges = items(values, 'play.modBadges');
    expect(badges.map((mod) => mod['icon.aspect'] ?? null)).toEqual([2, 1]);
    const topMods = items(values, 'online.topPlays.mods');
    expect(topMods.length).toBeGreaterThan(0);
    for (const mod of topMods) {
      expect('icon' in mod, String(mod.acronym)).toBe(mod.acronym === 'HD' || mod.acronym === 'DT');
    }
  });

  it('have no icon for a mod written with its rate, even when the skin has the mod', () => {
    const data = sampleSceneData({ online: false, failed: false });
    data.play.mods = [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }];
    const badges = items(sceneValues(data, SKIN), 'play.modBadges');
    expect(badges.map((mod) => mod.acronym)).toEqual(['HD', 'DT(1.3x)']);
    expect('icon' in badges[0]!).toBe(true);
    expect('icon' in badges[1]!).toBe(false);
    // `play.modList` writes the acronym only, and has no icon for the mod set to a rate either.
    const listed = items(sceneValues(data, SKIN), 'play.modList');
    expect(listed.map((mod) => mod.acronym)).toEqual(['HD', 'DT']);
    expect('icon' in listed[0]!).toBe(true);
    expect('icon' in listed[1]!).toBe(false);
  });

  it('are the same as before without a skin', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const plain = sceneValues(data);
    const withNull = sceneValues(data, null);
    for (const name of ['play.modList', 'play.modBadges', 'online.topPlays.mods']) {
      expect(items(plain, name), name).toEqual(items(withNull, name));
      for (const mod of items(plain, name)) expect(Object.keys(mod)).toEqual(['acronym']);
    }
  });
});
