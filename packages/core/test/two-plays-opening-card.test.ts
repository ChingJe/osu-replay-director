// The opening card of two plays: both players face to face under the beatmap they played.
import { describe, expect, it } from 'vitest';
import { statesOf } from '../src/style-folders/card-states.ts';
import type { CardState } from '../src/style-folders/card-states.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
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
        const size = node.size * node.shrink * scale;
        if (size < 28 - 1e-6) small.set(`${state}: ${node.id} ${node.text}`, size);
      }
    };
    for (const state of statesOf(manifest)) {
      // More mods than six are drawn smaller, as on every vertical card.
      if (state.time !== 'settle' || state.data.play.mods.length > 6) continue;
      for (const countryAs of ['flag', 'code']) {
        walk(settled(manifest, state.name, { countryAs }), 1, state.name);
      }
    }
    expect([...small]).toEqual([]);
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
