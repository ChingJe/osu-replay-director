// The opening card of two plays: both players face to face under the beatmap they played.
import { describe, expect, it } from 'vitest';
import { statesOf } from '../src/style-folders/card-states.ts';
import type { CardState } from '../src/style-folders/card-states.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
import type { Colour, Gradient } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { byId, cardFrame, lookOfCard, placed } from './card-fixtures.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';

const PAIRS = CARD_MANIFESTS.filter(({ type, plays }) => type === 'beatmapCard' && plays === 2);

function settled(
  manifest: StylePackManifest,
  name: string,
  options: CardState['options'] = {},
): FrameNode[] {
  const state = statesOf(manifest).find((one) => one.name === name)!;
  const { theme } = lookOfCard(manifest.id);
  return cardFrame(
    manifest,
    state,
    { ...state.options, ...options },
    manifest.scene!.settle!,
    theme,
    fontMeasurer(theme.fonts),
  );
}

const textsOf = (frame: readonly FrameNode[]): string[] =>
  placed(frame).flatMap(({ node }) => (node.type === 'text' ? [node.text] : []));

const textOf = (frame: readonly FrameNode[], id: string): string | undefined => {
  const node = byId(frame, id)?.node;
  return node?.type === 'text' ? node.text : undefined;
};

describe.each(PAIRS.map((manifest) => [manifest.id, manifest] as const))('%s', (_id, manifest) => {
  it('writes nothing in a vertical video smaller than a phone shows well', () => {
    if (manifest.orientation !== 'vertical') return;
    const small = new Map<string, number>();
    const walk = (nodes: readonly FrameNode[], scale: number, state: string): void => {
      for (const node of nodes) {
        if (node.type === 'group') walk(node.children, scale * node.scaleX, state);
        if (node.type !== 'text' || node.text.trim() === '') continue;
        // A username is never cut and has no least size: the widest there can be may be smaller.
        if (state.startsWith('extreme') && /^(?:left|right)-name\b/u.test(node.id ?? '')) continue;
        const size = node.size * node.shrink * scale;
        if (size < 28 - 1e-6) small.set(`${state}: ${node.id} ${node.text}`, size);
      }
    };
    for (const state of statesOf(manifest)) {
      // More mods than six are drawn smaller, as on every vertical card, and so are three of which
      // one writes a speed of its own (see the next test).
      if (state.time !== 'settle' || state.data.play.mods.length > 6) continue;
      for (const countryAs of ['flag', 'code']) {
        walk(settled(manifest, state.name, { countryAs }), 1, state.name);
      }
    }
    expect([...small]).toEqual([]);
  });

  it('writes three mods with a speed of their own at about 25 px or more', () => {
    const state = statesOf(manifest).find((one) => one.name === 'two plays, settle')!;
    const { theme } = lookOfCard(manifest.id);
    const mods = [
      { acronym: 'HD' },
      { acronym: 'DT', settings: { speed_change: 1.75 } },
      { acronym: 'HR' },
    ];
    const data = { ...state.data, play: { ...state.data.play, mods } };
    const measurer = fontMeasurer(theme.fonts);
    const time = manifest.scene!.settle!;
    const frame = cardFrame(manifest, { ...state, data }, state.options, time, theme, measurer);
    const sizes: number[] = [];
    const walk = (nodes: readonly FrameNode[], scale: number): void => {
      for (const node of nodes) {
        if (node.type === 'group') walk(node.children, scale * node.scaleX);
        else if (node.type === 'text' && node.text === 'DT(1.75x)') {
          sizes.push(node.size * node.shrink * scale);
        }
      }
    };
    walk(frame, 1);
    expect(sizes).not.toEqual([]);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24);
  });

  it('writes a username of fifteen wide letters whole', () => {
    const state = statesOf(manifest).find((one) => one.name === 'two plays, settle')!;
    const { theme } = lookOfCard(manifest.id);
    const name = 'W'.repeat(15);
    const data = { ...state.data, player: { ...state.data.player, name } };
    const measurer = fontMeasurer(theme.fonts);
    const time = manifest.scene!.settle!;
    const frame = cardFrame(manifest, { ...state, data }, state.options, time, theme, measurer);
    expect(textOf(frame, 'left-name')).toBe(name);
  });

  it('writes the beatmap once, and each player with the rank, the country and the mods', () => {
    const frame = settled(manifest, 'two plays, settle');
    const texts = textsOf(frame);
    for (const text of [
      'Copper Tide',
      'Halvard Sene',
      '[Undertow]',
      'mapped by Quenby',
      '6.42',
      '186 bpm',
      '3:12',
    ]) {
      expect(texts.filter((found) => found === text)).toEqual([text]);
    }
    expect(textOf(frame, 'left-name')).toBe('Ostrelle');
    expect(textOf(frame, 'right-name')).toBe('Marlowick');
    expect(textOf(frame, 'left-rank')).toBe('#4,812');
    expect(textOf(frame, 'right-rank')).toBe('#7,305');
    for (const side of ['left', 'right']) {
      expect(byId(frame, `${side}-flag`), side).toBeDefined();
      expect(textOf(frame, `${side}-played`), side).toBeUndefined();
    }
    expect(texts.indexOf('HD')).toBeLessThan(texts.indexOf('HR'));
  });

  it('writes the country as its code when asked', () => {
    const frame = settled(manifest, 'two plays, settle', { countryAs: 'code' });
    expect(byId(frame, 'left-flag')).toBeUndefined();
    expect(textsOf(frame)).toEqual(expect.arrayContaining(['NL', 'CA']));
  });

  it('writes the day of each play where the website gives neither rank nor country', () => {
    const frame = settled(manifest, 'without the osu! API, settled');
    expect(textOf(frame, 'left-played')).toBe('played 2026-12-21');
    expect(textOf(frame, 'right-played')).toBe('played 2026-12-23');
    expect(byId(frame, 'left-rank')).toBeUndefined();
    expect(textOf(frame, 'left-avatar-initial')).toBe('O');
  });

  it('leaves the mods out when they are off', () => {
    const texts = textsOf(settled(manifest, 'the mods off, settled'));
    expect(texts).not.toContain('HD');
    expect(texts).not.toContain('HR');
  });

  it('writes both names at one size, however long the longer is', () => {
    const frame = settled(manifest, 'long names and many mods, settled');
    const scales = ['left-name-fit', 'right-name-fit'].map((id) => {
      const fit = byId(frame, id)!.node as GroupFrame;
      return [fit.scaleX, fit.width * fit.scaleX];
    });
    expect(scales[0]).toEqual(scales[1]);
    expect(scales[0]![1]).toBeLessThanOrEqual(
      manifest.orientation === 'vertical' ? 472.01 : 760.01,
    );
  });
});

/** The looks that break a title of two lines into lines of about the same length. */
const BALANCED = PAIRS.filter(({ id }) =>
  /\.(block|hairline|arcade|riso|visor|facet)-pair/.test(id),
);

describe.each(BALANCED.map((manifest) => [manifest.id, manifest] as const))(
  '%s',
  (_id, manifest) => {
    it('breaks a long title into lines about as long as each other', () => {
      const state = statesOf(manifest).find((one) => one.name === 'two plays, settle')!;
      const title = 'Copper Tide (The Lighthouse Keeper’s Extended Cut)';
      const data = { ...state.data, beatmap: { ...state.data.beatmap!, title } };
      const { theme } = lookOfCard(manifest.id);
      const frame = cardFrame(
        manifest,
        { ...state, data },
        state.options,
        manifest.scene!.settle!,
        theme,
        fontMeasurer(theme.fonts),
      );
      const node = byId(frame, 'title')!.node;
      const widths = node.type === 'text' ? node.lines.map((line) => line.width) : [];
      expect(widths).toHaveLength(2);
      expect(Math.min(...widths) / Math.max(...widths)).toBeGreaterThan(0.6);
    });
  },
);

type Rgb = readonly [number, number, number];

const over = (under: Rgb, { r, g, b, a }: Colour): Rgb => [
  under[0] + (r - under[0]) * a,
  under[1] + (g - under[1]) * a,
  under[2] + (b - under[2]) * a,
];

/** The colour of a gradient from top to bottom at `share` of the way down. */
function colourAt({ stops }: Gradient, share: number): Colour {
  const next = stops.findIndex((stop) => stop.at! >= share);
  if (next <= 0) return stops[next === 0 ? 0 : stops.length - 1]!.colour;
  const [from, to] = [stops[next - 1]!, stops[next]!];
  const t = (share - from.at!) / (to.at! - from.at!);
  return { ...from.colour, a: from.colour.a + (to.colour.a - from.colour.a) * t };
}

/** The relative luminance of an sRGB colour, as WCAG counts it. */
function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** The banner's colour `y` px down the frame, over a picture that is white. */
function bannerAt(frame: readonly FrameNode[], y: number): Rgb {
  let colour: Rgb = [255, 255, 255];
  for (const id of ['banner-tint', 'banner-shade']) {
    const found = byId(frame, id);
    if (found === undefined || found.node.type !== 'rect') continue;
    const fill = found.node.fill!;
    const share = (y - found.y) / found.node.height;
    colour = over(colour, fill.kind === 'gradient' ? colourAt(fill, share) : fill);
  }
  return colour;
}

/** The contrast of the text `id` with the banner behind the top of its letters. */
function onWhite(frame: readonly FrameNode[], id: string): number {
  const { node, y } = byId(frame, id)!;
  if (node.type !== 'text' || node.colour.kind !== 'colour') throw new Error(id);
  const top = node.lines.length > 0 ? y + node.lines[0]!.y : y - node.size * 0.36;
  const behind = bannerAt(frame, top);
  const [light, dark] = [luminance(over(behind, node.colour)), luminance(behind)];
  return (light + 0.05) / (dark + 0.05);
}

describe.each(PAIRS.map((one) => [one.id, one] as const))('%s', (_id, manifest) => {
  it.each(['two plays, settle', 'long names and many mods, settled'])(
    'can be read on a white picture (%s)',
    (name) => {
      const frame = settled(manifest, name);
      expect(onWhite(frame, 'title')).toBeGreaterThanOrEqual(3);
      // The mapper stands beside the difficulty, or under it where the two do not fit a line.
      const mapper = ['mapper', 'mapper-below'].filter((id) => byId(frame, id) !== undefined);
      expect(mapper).toHaveLength(1);
      for (const id of ['artist', 'version', ...mapper]) {
        expect(onWhite(frame, id), id).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
