/**
 * The built-in thumbnail style Bold: a sound pack of a thumbnail that reads only what a thumbnail
 * may, and the frame it resolves to for the thumbnail's data: the title, the artist line, the
 * player with an avatar or the disc with their initial, the status badge, the mods and the two
 * big numbers, each shown or left out by the data and the options.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { THUMBNAIL_BOLD } from '../src/style-pack/builtin/thumbnails/thumbnail-bold.ts';
import type { FrameNode, TextFrame } from '../src/style-pack/run/frame-types.ts';
import { thumbnailValues } from '../src/style-pack/run/thumbnail-values.ts';
import { colourOfHex } from '../src/style-pack/run/values.ts';
import type { Value } from '../src/style-pack/run/values.ts';
import { thumbnailData } from '../src/thumbnail/thumbnail-data.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const DEFAULTS = defaultOptions(BUILTIN_STYLES.get('builtin:thumbnail.bold')!.options);

/** The parameter values of Bold with `change`: the colour option as the renderer gives it. */
function params(change: Record<string, unknown> = {}): Record<string, Value> {
  const all = { ...DEFAULTS, ...change };
  return Object.fromEntries(
    Object.entries(all).map(([key, value]) => [
      key,
      key === 'accent'
        ? colourOfHex('#7cc4ff')!
        : key === 'image' && value === ''
          ? null
          : (value as Value),
    ]),
  );
}

interface Facts {
  values: Record<string, string>;
  status: { rank: number | null; topPlay: boolean | null; misses: number | null };
}

const FACTS: Facts = {
  values: {
    player: 'Someone',
    artist: 'An Artist',
    title: 'A Title',
    diff: 'Hard',
    stars: '5.50',
    mods: 'HDDT',
    acc: '98.50',
    pp: '412',
  },
  status: { rank: 1, topPlay: false, misses: 0 },
};

/** The frame of Bold for `facts` (and the pictures `images` says there are). */
function frame(
  change: Record<string, unknown> = {},
  facts: Facts = FACTS,
  images: { avatar?: boolean; background?: boolean } = {},
): FrameNode[] {
  const values = thumbnailValues(thumbnailData(facts, {}));
  const picture = (source: 'avatar' | 'beatmap'): Value => ({
    kind: 'image',
    source,
    id: source,
  });
  values.set('player.avatar', images.avatar === true ? picture('avatar') : null);
  values.set('beatmap.background', images.background === true ? picture('beatmap') : null);
  return frameOf(THUMBNAIL_BOLD, { values: Object.fromEntries(values), params: params(change) });
}

/** The node `id` anywhere in `nodes`; undefined when it is not drawn. */
function find(nodes: readonly FrameNode[], id: string): FrameNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    if ('children' in node) {
      const inside = find(node.children as readonly FrameNode[], id);
      if (inside !== undefined) return inside;
    }
  }
  return undefined;
}

const textOf = (nodes: readonly FrameNode[], id: string): string | undefined =>
  (find(nodes, id) as TextFrame | undefined)?.text;

describe('Bold', () => {
  it('is a pack of a thumbnail in the builtin namespace, needing only the website for the avatar', () => {
    expect(THUMBNAIL_BOLD).toMatchObject({
      id: 'builtin:thumbnail.bold',
      type: 'thumbnail',
      box: { width: 1280, height: 720, resize: 'scale' },
      place: { x: 0, y: 0 },
    });
    const style = BUILTIN_STYLES.get('builtin:thumbnail.bold')!;
    expect(style).toMatchObject({ name: 'Bold', type: 'thumbnail', needs: ['online'] });
    expect(style.options.map((option) => option.key)).toEqual([
      'accent',
      'bg',
      'image',
      'dim',
      'blur',
      'zoom',
      'titleSize',
      'upper',
      'big',
      'avatar',
      'player',
      'badge',
      'mods',
    ]);
    expect(BUILTIN_STYLES.defaultOf('thumbnail')?.id).toBe('builtin:thumbnail.bold');
  });

  it('writes the title, the artist line and the player from the thumbnail’s tokens', () => {
    const nodes = frame();
    // In capitals by default; the option turns that off.
    expect(textOf(nodes, 'title')).toBe('A TITLE');
    expect(textOf(frame({ upper: false }), 'title')).toBe('A Title');
    expect(textOf(nodes, 'artist')).toBe('An Artist  ·  [Hard]  ·  5.50★');
    expect(textOf(nodes, 'player')).toBe('Someone');
    expect((find(nodes, 'title') as TextFrame).size).toBe(104);
    expect(find(frame({ titleSize: 80 }), 'title')).toMatchObject({ size: 80 });
  });

  it('shows the big number and the small one by the option', () => {
    const pp = frame();
    expect(textOf(pp, 'pp-big')).toBe('412pp');
    expect(textOf(pp, 'acc-small')).toBe('98.50%');
    expect(find(pp, 'acc-big')).toBeUndefined();
    const acc = frame({ big: 'acc' });
    expect(textOf(acc, 'acc-big')).toBe('98.50%');
    expect(textOf(acc, 'pp-small')).toBe('412pp');
    expect(find(acc, 'pp-big')).toBeUndefined();
    const none = frame({ big: 'none' });
    for (const id of ['pp-big', 'acc-big', 'pp-small', 'acc-small']) {
      expect(find(none, id), id).toBeUndefined();
    }
    // A number the data does not have is not written.
    const missing = frame({}, { ...FACTS, values: { ...FACTS.values, pp: '' } });
    expect(find(missing, 'pp-big')).toBeUndefined();
    expect(textOf(missing, 'acc-small')).toBe('98.50%');
  });

  it('shows the status badge for the most notable fact, and not when it is off or there is none', () => {
    expect(textOf(frame(), 'badge-text')).toBe('#1');
    expect(find(frame({ badge: 'off' }), 'badge')).toBeUndefined();
    const none = { ...FACTS, status: { rank: null, topPlay: null, misses: null } };
    expect(find(frame({}, none), 'badge')).toBeUndefined();
    const fc = { ...FACTS, status: { rank: 9, topPlay: false, misses: 0 } };
    expect(textOf(frame({}, fc), 'badge-text')).toBe('FC');
    const missed = { ...FACTS, status: { rank: 9, topPlay: false, misses: 3 } };
    expect(textOf(frame({}, missed), 'badge-text')).toBe('3 MISSES');
  });

  it('shows the player’s picture, or a disc with their initial when there is none', () => {
    const without = frame();
    expect(find(without, 'avatar-disc')).toBeDefined();
    expect(textOf(without, 'avatar-initial')).toBe('S');
    expect(find(without, 'avatar-picture')).toBeUndefined();
    const withPicture = frame({}, FACTS, { avatar: true });
    expect(find(withPicture, 'avatar-picture')).toBeDefined();
    expect(find(withPicture, 'avatar-disc')).toBeUndefined();
    // Not without the option, nor for a play with no player.
    expect(find(frame({ avatar: false }), 'avatar')).toBeUndefined();
    const nobody = { ...FACTS, values: { ...FACTS.values, player: '' } };
    expect(find(frame({}, nobody), 'avatar')).toBeUndefined();
    expect(find(frame({}, nobody), 'player')).toBeUndefined();
  });

  it('puts the player where the avatar leaves room, or at the corner without one', () => {
    expect((find(frame(), 'player') as TextFrame).x).toBeGreaterThan(
      (find(frame({ avatar: false }), 'player') as TextFrame).x,
    );
  });

  it('shows a badge for each mod, or NM for a play without, or none when the option is off', () => {
    const nodes = frame();
    expect(find(nodes, 'mod-text')).toBeDefined();
    expect(find(nodes, 'nomods')).toBeUndefined();
    const none = { ...FACTS, values: { ...FACTS.values, mods: 'NM' } };
    expect(textOf(frame({}, none), 'nomod-text')).toBe('NM');
    expect(find(frame({ mods: 'off' }), 'mods')).toBeUndefined();
    expect(find(frame({ mods: 'off' }, none), 'nomods')).toBeUndefined();
  });

  it('draws the beatmap’s picture, or a custom one when the option says so and there is one', () => {
    expect(find(frame(), 'picture')).toBeUndefined();
    const nodes = frame({}, FACTS, { background: true });
    expect(find(nodes, 'picture')).toMatchObject({ type: 'image', src: { source: 'beatmap' } });
    // A custom picture is chosen from the library; none chosen leaves the beatmap's.
    expect(find(frame({ bg: 'custom' }, FACTS, { background: true }), 'picture')).toMatchObject({
      src: { source: 'beatmap' },
    });
    const custom = { kind: 'image', source: 'library', id: 'f'.repeat(64) } satisfies Value;
    const withImage = frameOf(THUMBNAIL_BOLD, {
      values: { 'beatmap.background': { kind: 'image', source: 'beatmap', id: 'background' } },
      params: { ...params({ bg: 'custom' }), image: custom },
    });
    expect(find(withImage, 'picture')).toMatchObject({ src: { source: 'library' } });
  });

  it('makes the picture larger as it is zoomed or blurred, so that a blurred edge is out of the frame', () => {
    const size = (change: Record<string, unknown>): number =>
      (find(frame(change, FACTS, { background: true }), 'picture') as { width: number }).width;
    expect(size({})).toBe(1280);
    expect(size({ zoom: 150 })).toBeCloseTo(1920);
    expect(size({ blur: 10 })).toBeCloseTo(1280 * 1.12);
    expect(size({ zoom: 150, blur: 10 })).toBeCloseTo(1920 * 1.12);
  });

  it('dims the picture by the option: black at that share', () => {
    const dimOf = (change: Record<string, unknown>) =>
      (find(frame(change), 'dim') as { fill: { r: number; g: number; b: number; a: number } }).fill;
    expect(dimOf({ dim: 50 })).toMatchObject({ r: 0, g: 0, b: 0, a: 0.5 });
    expect(dimOf({})).toMatchObject({ a: 0.3 });
  });
});
