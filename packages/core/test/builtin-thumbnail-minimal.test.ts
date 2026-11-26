/**
 * The built-in thumbnail style Minimal: a sound pack of a thumbnail, and the frame it resolves to
 * for the thumbnail's data: everything centred, the figures present with a dot between
 * neighbours, and the options that dim, blur and leave parts out.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { THUMBNAIL_MINIMAL } from '../src/style-pack/builtin/thumbnails/thumbnail-minimal.ts';
import type { TextFrame } from '../src/style-pack/run/frame-types.ts';
import { FACTS, find, textOf, thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import type { Facts } from './thumbnail-pack-fixtures.ts';

const frame = (
  change: Record<string, unknown> = {},
  facts: Facts = FACTS,
  images: { avatar?: boolean; background?: boolean } = {},
) => thumbnailFrame(THUMBNAIL_MINIMAL, change, facts, images);
const without = (...keys: string[]): Facts => ({
  ...FACTS,
  values: Object.fromEntries(Object.entries(FACTS.values).filter(([key]) => !keys.includes(key))),
});

describe('Minimal', () => {
  it('is a pack of a thumbnail with the options of its design', () => {
    expect(THUMBNAIL_MINIMAL).toMatchObject({
      id: 'builtin:thumbnail.minimal',
      type: 'thumbnail',
      box: { width: 1280, height: 720, resize: 'scale' },
    });
    const style = BUILTIN_STYLES.get('builtin:thumbnail.minimal')!;
    expect(style).toMatchObject({
      name: 'Minimal',
      type: 'thumbnail',
      needs: ['performance', 'online'],
    });
    expect(style.options.map((option) => option.key)).toEqual([
      'accent',
      'dim',
      'blur',
      'avatar',
      'divider',
      'mods',
    ]);
  });

  it('writes the player in capitals, the title, and the artist line, centred', () => {
    const nodes = frame();
    // The player is in capitals as the style writes it.
    expect(textOf(nodes, 'player')).toBe('SOMEONE');
    expect(find(nodes, 'player')).toMatchObject({ uppercase: true, align: 'center' });
    expect(textOf(nodes, 'title')).toBe('A Title');
    expect(textOf(nodes, 'artist')).toBe('An Artist  ·  [Hard]');
    expect((find(nodes, 'title') as TextFrame).size).toBe(100);
  });

  it('writes the accuracy, the pp and the status with a dot between the ones there are', () => {
    // The status is the most notable of the play's facts (the badge's text).
    const all = frame();
    expect(['acc', 'dot-acc', 'pp', 'dot-pp', 'status'].map((id) => textOf(all, id))).toEqual([
      '98.50%',
      '·',
      '412pp',
      '·',
      '#1',
    ]);
    // No pp: one dot, between the two that are left.
    const noPp = frame({}, without('pp'));
    expect(['acc', 'dot-acc', 'pp', 'dot-pp', 'status'].map((id) => textOf(noPp, id))).toEqual([
      '98.50%',
      '·',
      undefined,
      undefined,
      '#1',
    ]);
    // No accuracy: the dot stands between the pp and the status only.
    const noAcc = frame({}, without('acc'));
    expect(find(noAcc, 'dot-acc')).toBeUndefined();
    expect(textOf(noAcc, 'dot-pp')).toBe('·');
    // Nothing at all: no dot.
    const none = { ...without('acc', 'pp'), status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } };
    for (const id of ['acc', 'dot-acc', 'pp', 'dot-pp', 'status']) {
      expect(find(frame({}, none), id), id).toBeUndefined();
    }
  });

  it('writes the artist line without a separator for a part the data lacks', () => {
    expect(textOf(frame({}, without('diff')), 'artist')).toBe('An Artist');
    expect(textOf(frame({}, without('artist')), 'artist')).toBe('[Hard]');
    expect(textOf(frame({}, without('artist', 'diff')), 'artist')).toBe('');
  });

  it('leaves out the player, the avatar and the divider by the data and the options', () => {
    expect(find(frame({ divider: false }), 'divider')).toBeUndefined();
    expect(find(frame(), 'divider')).toBeDefined();
    expect(find(frame({ avatar: false }), 'avatar')).toBeUndefined();
    const nobody = without('player');
    expect(find(frame({}, nobody), 'avatar')).toBeUndefined();
    expect(find(frame({}, nobody), 'player')).toBeUndefined();
    // Without the player's picture, a disc with the initial.
    expect(textOf(frame(), 'avatar-initial')).toBe('S');
    expect(find(frame({}, FACTS, { avatar: true }), 'avatar-picture')).toBeDefined();
  });

  it('outlines the mods, or leaves them out', () => {
    const nodes = frame();
    expect(find(nodes, 'mod-text')).toBeDefined();
    expect(find(nodes, 'mod-plate')).toMatchObject({ fill: { a: expect.closeTo(0.55, 1) } });
    expect(find(frame({ mods: 'off' }), 'mods')).toBeUndefined();
    const none = { ...FACTS, values: { ...FACTS.values, mods: 'NM' } };
    expect(textOf(frame({}, none), 'nomod-text')).toBe('NM');
    expect(find(frame({ mods: 'off' }, none), 'nomods')).toBeUndefined();
  });

  it('dims and blurs the picture by the options, a blurred one drawn larger', () => {
    const dim = (change: Record<string, unknown>) =>
      (find(frame(change), 'dim') as { fill: { a: number } }).fill.a;
    expect(dim({})).toBeCloseTo(0.62);
    expect(dim({ dim: 40 })).toBeCloseTo(0.4);
    const width = (change: Record<string, unknown>) =>
      (find(frame(change, FACTS, { background: true }), 'picture') as { width: number }).width;
    expect(width({ blur: 0 })).toBeCloseTo(1280 * 1.04);
    expect(width({})).toBeCloseTo(1280 * 1.04 * (1 + 8 * 0.012));
  });
});
