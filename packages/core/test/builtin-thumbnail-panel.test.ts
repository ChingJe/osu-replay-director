/**
 * The built-in thumbnail style Stats panel: a sound pack of a thumbnail, and the frame it
 * resolves to for the thumbnail's data: the figures in a column that closes up over a figure the
 * data lacks, the panel and the content on either side, and the options.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { THUMBNAIL_PANEL } from '../src/style-pack/builtin/thumbnails/thumbnail-panel.ts';
import type { FrameNode } from '../src/style-pack/run/frame-types.ts';
import { FACTS, find, textOf, thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import type { Facts } from './thumbnail-pack-fixtures.ts';

const frame = (
  change: Record<string, unknown> = {},
  facts: Facts = FACTS,
  images: { avatar?: boolean; background?: boolean } = {},
) => thumbnailFrame(THUMBNAIL_PANEL, change, facts, images);
const without = (...keys: string[]): Facts => ({
  ...FACTS,
  values: Object.fromEntries(Object.entries(FACTS.values).filter(([key]) => !keys.includes(key))),
});
const at = (nodes: readonly FrameNode[], id: string) =>
  find(nodes, id) as FrameNode & { x: number; y: number };

describe('Stats panel', () => {
  it('is a pack of a thumbnail with the options of its design', () => {
    expect(THUMBNAIL_PANEL).toMatchObject({
      id: 'builtin:thumbnail.panel',
      type: 'thumbnail',
      box: { width: 1280, height: 720, resize: 'scale' },
    });
    const style = BUILTIN_STYLES.get('builtin:thumbnail.panel')!;
    expect(style).toMatchObject({
      name: 'Stats panel',
      type: 'thumbnail',
      needs: ['performance', 'online'],
    });
    expect(style.options.map((option) => option.key)).toEqual([
      'accent',
      'side',
      'opacity',
      'rank',
      'avatar',
    ]);
  });

  it('writes the figures and the texts from the thumbnail’s tokens', () => {
    const nodes = frame();
    expect(textOf(nodes, 'accuracy-value')).toBe('98.50%');
    expect(textOf(nodes, 'performance-value')).toBe('412pp');
    expect(textOf(nodes, 'combo-value')).toBe('1234x');
    expect(textOf(nodes, 'rank-value')).toBe('#3');
    expect(textOf(nodes, 'rank-label')).toBe('RANK ON MAP');
    expect(textOf(nodes, 'title')).toBe('A Title');
    expect(textOf(nodes, 'artist')).toBe('An Artist');
    expect(textOf(nodes, 'diff')).toBe('[Hard]  ·  5.50★');
    expect(textOf(nodes, 'player')).toBe('Someone');
    expect(textOf(nodes, 'badge-text')).toBe('#1');
  });

  it('stacks the figures, and closes up over one the data lacks', () => {
    const all = frame();
    expect(['accuracy', 'performance', 'combo', 'rank'].map((id) => at(all, id).y)).toEqual([
      0, 156, 312, 468,
    ]);
    const noPp = frame({}, without('pp'));
    expect(find(noPp, 'performance')).toBeUndefined();
    expect(['accuracy', 'combo', 'rank'].map((id) => at(noPp, id).y)).toEqual([0, 156, 312]);
    // The rank is the option's, as well as the data's.
    expect(find(frame({ rank: false }), 'rank')).toBeUndefined();
    expect(find(frame({}, without('rank')), 'rank')).toBeUndefined();
  });

  it('puts the panel and the content on the right, or on the left by the option', () => {
    const right = frame();
    expect(at(right, 'panel').x).toBe(820);
    expect(at(right, 'stripe').x).toBe(820);
    expect(at(right, 'title').x).toBeLessThan(820);
    expect(at(right, 'figures').x).toBe(862);
    const left = frame({ side: 'left' });
    expect(at(left, 'panel').x).toBe(0);
    expect(at(left, 'stripe').x).toBe(452);
    expect(at(left, 'title').x).toBeGreaterThan(460);
    expect(at(left, 'figures').x).toBe(42);
    // What is on the content side moves by the panel's width.
    expect(at(left, 'title').x - at(right, 'title').x).toBe(460);
  });

  it('is as opaque as its option says', () => {
    const opacity = (change: Record<string, unknown>) =>
      (find(frame(change), 'panel') as { fill: { a: number } }).fill.a;
    expect(opacity({})).toBeCloseTo(0.9);
    expect(opacity({ opacity: 60 })).toBeCloseTo(0.6);
  });

  it('leaves the avatar out by the option or the data, and the player moves up to the corner', () => {
    expect(find(frame({ avatar: false }), 'avatar')).toBeUndefined();
    expect(find(frame({}, without('player')), 'player')).toBeUndefined();
    expect(at(frame(), 'player').x).toBeGreaterThan(at(frame({ avatar: false }), 'player').x);
    expect(textOf(frame(), 'avatar-initial')).toBe('S');
  });

  it('writes the difficulty line without a separator for a part the data lacks', () => {
    expect(textOf(frame({}, without('stars')), 'diff')).toBe('[Hard]');
    expect(textOf(frame({}, without('diff')), 'diff')).toBe('5.50★');
    expect(textOf(frame({}, without('diff', 'stars')), 'diff')).toBe('');
  });

  it('gives the player the width up to the panel, more when there is no avatar', () => {
    const width = (change: Record<string, unknown>, side: string) =>
      (find(frame({ ...change, side }), 'player') as { width: number }).width;
    for (const side of ['left', 'right']) {
      expect(width({}, side), side).toBe(550);
      expect(width({ avatar: false }, side), side).toBe(714);
    }
  });

  it('shows the status badge only when there is a fact to say', () => {
    const none = { ...FACTS, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } };
    expect(find(frame({}, none), 'badge')).toBeUndefined();
  });

  it('shows the mods, or NM for a play without', () => {
    expect(find(frame(), 'mod-text')).toBeDefined();
    const none = { ...FACTS, values: { ...FACTS.values, mods: 'NM' } };
    expect(textOf(frame({}, none), 'nomod-text')).toBe('NM');
  });
});
