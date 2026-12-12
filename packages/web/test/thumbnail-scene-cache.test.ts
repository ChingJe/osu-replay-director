import { describe, expect, it, vi } from 'vitest';
import { newElement, newThumbnailDesign, thumbnailData } from '@ord/core';
import type { BadgeElement, StatusFacts } from '@ord/core';

vi.mock('../src/thumbnail/style-layer.ts', () => ({
  styleRequest: () => null,
  styleBitmap: () => Promise.resolve(null),
}));

const { SceneCache } = await import('../src/thumbnail/scene-cache.ts');

const PICTURES = { background: null, avatar: null, assets: new Map() };
const THIRD: StatusFacts = { rank: 3, topPlay: false, misses: 0, sliderBreaks: 0 };
const facts = (status: StatusFacts) => ({ values: {}, status });

/** A design with a "#1 on the map" badge and a hidden one: only the first can be left out by data. */
function design() {
  const base = newThumbnailDesign();
  const first = {
    ...(newElement('badge', 'first', 'First') as BadgeElement),
    source: 'first' as const,
  };
  const hidden = {
    ...(newElement('badge', 'hidden', 'Hidden') as BadgeElement),
    source: 'first' as const,
    hidden: true,
  };
  return { ...base, layers: [first, hidden] };
}

describe('SceneCache', () => {
  it('names the badges the data leaves out, and not a hidden one', () => {
    const scene = new SceneCache().scene(design(), facts(THIRD), PICTURES);
    expect([...scene.undrawn.keys()]).toEqual(['first']);
    expect(scene.undrawn.get('first')!.reason).not.toBe('');
  });

  it('draws the badge once the data states the claim', () => {
    const won = { ...THIRD, rank: 1 };
    expect(new SceneCache().scene(design(), facts(won), PICTURES).undrawn.size).toBe(0);
  });

  it('works data and undrawn badges out once until their source changes', () => {
    const cache = new SceneCache();
    const shown = design();
    const source = facts(THIRD);
    const first = cache.scene(shown, source, PICTURES);
    const again = cache.scene(shown, source, PICTURES);
    expect(again.data).toBe(first.data);
    expect(again.undrawn).toBe(first.undrawn);
    expect(first.data).toEqual(thumbnailData(source, shown.fields, shown.player));
  });

  it('works the undrawn badges out again for a changed layer list, keeping the data', () => {
    const cache = new SceneCache();
    const shown = design();
    const source = facts(THIRD);
    const first = cache.scene(shown, source, PICTURES);
    const changed = cache.scene({ ...shown, layers: shown.layers.slice(1) }, source, PICTURES);
    expect(changed.data).toBe(first.data);
    expect(changed.undrawn.size).toBe(0);
  });

  it('works the data out again for other facts', () => {
    const cache = new SceneCache();
    const shown = design();
    const first = cache.scene(shown, facts(THIRD), PICTURES);
    const other = cache.scene(shown, facts({ ...THIRD, rank: 1 }), PICTURES);
    expect(other.data).not.toBe(first.data);
    expect(other.undrawn.size).toBe(0);
  });

  it('works data and undrawn badges out again when only the typed fields change', () => {
    const cache = new SceneCache();
    const shown = design();
    const source = facts(THIRD);
    const first = cache.scene(shown, source, PICTURES);
    const typed = { ...shown, fields: { title: { kind: 'manual' as const, value: 'Typed' } } };
    const other = cache.scene(typed, source, PICTURES);
    expect(other.data).not.toBe(first.data);
    expect(other.data.values.title).toBe('Typed');
    expect(other.undrawn).not.toBe(first.undrawn);
  });

  it('works data and undrawn badges out again when only the player overrides change', () => {
    const cache = new SceneCache();
    const shown = design();
    const source = facts(THIRD);
    const first = cache.scene(shown, source, PICTURES);
    const other = cache.scene({ ...shown, player: { country: 'JP' } }, source, PICTURES);
    expect(other.data).not.toBe(first.data);
    expect(other.undrawn).not.toBe(first.undrawn);
  });
});
