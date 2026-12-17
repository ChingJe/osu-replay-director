/**
 * The mods on the cards when the card's skin has icons for them: the chips under the grade and
 * on the right of the player card, and the mods of each best score on the results card. An icon
 * for each mod that has one, a chip or the coloured text for each that has none (and for `NM`
 * and for a mod written with its rate), and the card as it always was when no mod has an icon.
 */
import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { CHECKED_LOOKS, OFFLINE, ONLINE, cardFrame, placed } from './card-fixtures.ts';
import type { Placed } from './card-fixtures.ts';

const WIDE = 1.3;

/** A skin with an icon for each mod but `HR` and `CL`, whatever else is asked (also a mod written with its rate). */
const SKIN: ModIconLookup = (acronym) =>
  acronym === 'HR' || acronym === 'CL'
    ? null
    : { image: modIconRef('skin:a', acronym), aspect: WIDE };

/** A skin that has icons for nothing. */
const NOTHING: ModIconLookup = () => null;

const looksOf = (type: string) =>
  CARD_MANIFESTS.filter((entry) => entry.type === type).map((manifest) => {
    const look = CHECKED_LOOKS.find((entry) => manifest.id.endsWith(`.${entry.tokens.id}`))!;
    return [manifest.id, manifest, look.theme] as const;
  });

const nodesOf = (frame: readonly FrameNode[], id: string): Placed[] =>
  placed(frame).filter((entry) => entry.node.id === id);

/** The play of the sample with `mods` (acronyms written the way the card reads them). */
function withMods(mods: { acronym: string; settings?: Record<string, unknown> }[]) {
  return { ...ONLINE, play: { ...ONLINE.play, mods } } as typeof ONLINE;
}

describe.each(looksOf('results'))('%s mods', (_id, manifest, theme) => {
  const at = manifest.scene!.settle!;
  const frameOf = (data = ONLINE, icons: ModIconLookup | null = SKIN) =>
    cardFrame(manifest, data, {}, at, theme, undefined, icons);

  it('draws an icon 64 high for each mod the skin has, and no chip for it', () => {
    const frame = frameOf(withMods([{ acronym: 'HD' }, { acronym: 'DT' }]));
    const icons = nodesOf(frame, 'result-mods-icon');
    expect(icons).toHaveLength(2);
    for (const { node } of icons) {
      expect(node.type).toBe('image');
      expect(node.height).toBeCloseTo(64, 6);
      expect(node.width).toBeCloseTo(64 * WIDE, 6);
    }
    expect(nodesOf(frame, 'result-mods-badge-chip')).toHaveLength(0);
    expect(nodesOf(frame, 'result-mods-chip')).toHaveLength(0);
  });

  it('draws the chip of its own look for a mod with no icon, beside the icons', () => {
    const frame = frameOf(withMods([{ acronym: 'HD' }, { acronym: 'HR' }]));
    expect(nodesOf(frame, 'result-mods-icon')).toHaveLength(1);
    const texts = nodesOf(frame, 'result-mods-badge-text').map(
      (entry) => (entry.node as TextFrame).text,
    );
    expect(texts).toEqual(['HR']);
  });

  it('draws a mod written with its rate as a chip, even when the skin has the mod', () => {
    const frame = frameOf(
      withMods([{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }]),
    );
    expect(nodesOf(frame, 'result-mods-icon')).toHaveLength(1);
    const texts = nodesOf(frame, 'result-mods-badge-text').map(
      (entry) => (entry.node as TextFrame).text,
    );
    expect(texts).toEqual(['DT(1.3x)']);
  });

  it('keeps the whole row within its width and centred however many mods there are', () => {
    const many = ['HD', 'DT', 'FL', 'SD', 'SO', 'EZ', 'NF', 'HT'].map((acronym) => ({ acronym }));
    const frame = frameOf(withMods(many));
    const icons = nodesOf(frame, 'result-mods-icon');
    expect(icons.length).toBeGreaterThan(5);
    const row = nodesOf(frame, 'grade-mods')[0]!;
    for (const icon of icons) {
      const right = icon.x + icon.node.width * Math.abs(icon.node.scaleX);
      expect(right).toBeLessThanOrEqual(row.x + 600 + 0.5);
      expect(icon.x).toBeGreaterThanOrEqual(row.x - 0.5);
    }
  });

  it('is the card as it was when the skin has no icon for any mod, and with no skin', () => {
    const plain = JSON.stringify(frameOf(ONLINE, null));
    expect(JSON.stringify(frameOf(ONLINE, NOTHING))).toBe(plain);
    // A skin that has an icon for a mod nowhere on the card (no best score, not the play) changes nothing.
    const flashlight: ModIconLookup = (acronym) =>
      acronym === 'FL' ? { image: modIconRef('skin:a', 'FL'), aspect: WIDE } : null;
    for (const data of [ONLINE, withMods([]), withMods([{ acronym: 'HR' }])]) {
      expect(JSON.stringify(frameOf(data, flashlight))).toBe(JSON.stringify(frameOf(data, null)));
    }
  });

  it('draws the mods of a best score 22 high, each row with its own icons', () => {
    const frame = frameOf(ONLINE);
    const icons = [...nodesOf(frame, 'row-mod-icon-plain'), ...nodesOf(frame, 'row-mod-icon-lit')];
    expect(icons.length).toBeGreaterThan(0);
    for (const { node } of icons) {
      expect(node.type).toBe('image');
      expect(node.height).toBe(22);
      expect(node.width).toBeCloseTo(22 * WIDE, 6);
    }
    // A mod with no icon stays the coloured text of the row (HR here), and a row with none the old boxes.
    const texts = [
      ...nodesOf(frame, 'row-mod-plain-icons'),
      ...nodesOf(frame, 'row-mod-lit-icons'),
    ].map((entry) => (entry.node as TextFrame).text);
    expect(texts).toContain('HR');
    expect(texts).not.toContain('HD');
  });

  it('keeps every mod of a row with more mods than it has room for as icons, as text', () => {
    // The first best score has `mods`; the rows are the website's, each with its own.
    const firstWith = (mods: string[]) => {
      const website = ONLINE.online!;
      const topPlays = website.topPlays.map((score, at) =>
        at === 0 ? { ...score, mods: mods.map((acronym) => ({ acronym })) } : score,
      );
      return { ...ONLINE, online: { ...website, topPlays } } as typeof ONLINE;
    };
    const six = ['NF', 'SD', 'PF', 'SO', 'TD', 'RX'];
    const written = (f: FrameNode[]) =>
      ['row-mod-lit', 'row-mod-plain'].flatMap((id) =>
        nodesOf(f, id).map((entry) => (entry.node as TextFrame).text),
      );
    const icons = (f: FrameNode[]) =>
      nodesOf(f, 'row-mod-icon-lit').length + nodesOf(f, 'row-mod-icon-plain').length;
    const many = frameOf(firstWith(six));
    // The row has an icon for each of the six, yet more than icons can hold: all six are text.
    for (const acronym of six) expect(written(many), acronym).toContain(acronym);
    // Within the room for icons the same row is icons, and none of its mods is text.
    const few = frameOf(firstWith(six.slice(0, 3)));
    expect(icons(few)).toBeGreaterThan(icons(many));
    for (const acronym of six.slice(0, 3)) expect(written(few), acronym).not.toContain(acronym);
  });

  it('draws every mod of a row at the most it can hold as icons, and one more as text', () => {
    // The looks on a plate hold four icons in a row, the others five.
    const cap = /\.(block|arcade|riso|facet)$/.test(manifest.id) ? 4 : 5;
    const pool = ['NF', 'SD', 'PF', 'SO', 'TD', 'RX', 'FL', 'EZ'];
    const firstWith = (mods: string[]) => {
      const website = ONLINE.online!;
      const topPlays = website.topPlays.map((score, at) =>
        at === 0 ? { ...score, mods: mods.map((acronym) => ({ acronym })) } : score,
      );
      return { ...ONLINE, online: { ...website, topPlays } } as typeof ONLINE;
    };
    const textsOf = (f: FrameNode[]) =>
      ['row-mod-lit', 'row-mod-plain'].flatMap((id) =>
        nodesOf(f, id).map((entry) => (entry.node as TextFrame).text),
      );
    const iconsIn = (f: FrameNode[]) =>
      nodesOf(f, 'row-mod-icon-lit').length + nodesOf(f, 'row-mod-icon-plain').length;
    // The other rows draw the same whatever the first has: one mod of it is one icon.
    const one = frameOf(firstWith(['HD']));
    const others = iconsIn(one) - 1;
    for (const count of [cap, cap + 1]) {
      const mods = pool.slice(0, count);
      const frame = frameOf(firstWith(mods));
      const asText = textsOf(frame).filter((text) => mods.includes(text));
      const asIcons = iconsIn(frame) - others;
      // Every mod once, as an icon at the cap and as text above it, and never both or neither.
      expect(asText.length + asIcons, `${count} mods`).toBe(count);
      expect(asText.length, `${count} mods as text`).toBe(count > cap ? count : 0);
    }
  });
});

describe.each(looksOf('playerCard'))('%s mods', (_id, manifest, theme) => {
  it('draws the chips of the card without the website as icons 64 high', () => {
    const data = {
      ...OFFLINE,
      play: { ...OFFLINE.play, mods: [{ acronym: 'HD' }, { acronym: 'DT' }] },
    };
    const frame = cardFrame(manifest, data, {}, manifest.scene!.settle!, theme, undefined, SKIN);
    const icons = nodesOf(frame, 'mods-icon');
    expect(icons).toHaveLength(2);
    for (const { node } of icons) expect(node.height).toBeCloseTo(64, 6);
    // Unchanged for no skin.
    const none = cardFrame(manifest, data, {}, manifest.scene!.settle!, theme, undefined, null);
    expect(nodesOf(none, 'mods-icon')).toHaveLength(0);
  });

  const frameWith = (mods: string[], icons: ModIconLookup | null) =>
    cardFrame(
      manifest,
      { ...OFFLINE, play: { ...OFFLINE.play, mods: mods.map((acronym) => ({ acronym })) } },
      {},
      manifest.scene!.settle!,
      theme,
      undefined,
      icons,
    );
  const textsIn = (frame: FrameNode[], id: string) =>
    nodesOf(frame, id).map((entry) => (entry.node as TextFrame).text);

  it('draws the plain chips, and only them, when the skin has an icon for none of the mods', () => {
    const frame = frameWith(['HR'], SKIN);
    expect(textsIn(frame, 'mods-text')).toEqual(['HR']);
    expect(nodesOf(frame, 'mods-icon')).toHaveLength(0);
    expect(textsIn(frame, 'mods-badge-text')).toEqual([]);
  });

  it('draws icons for the mods that have one and chips for the rest, with no plain row beside them', () => {
    const frame = frameWith(['HD', 'HR', 'DT'], SKIN);
    expect(nodesOf(frame, 'mods-icon')).toHaveLength(2);
    expect(textsIn(frame, 'mods-badge-text')).toEqual(['HR']);
    expect(textsIn(frame, 'mods-text')).toEqual([]);
  });
});

describe('the best scores’ mods in the values of a card', () => {
  const list = (values: Map<string, Value>, name: string): Item[] => values.get(name) as Item[];

  it('have no icon for a mod written with its rate, in any row, even when the skin answers for it', () => {
    const data = sampleSceneData({ online: true, failed: false });
    data.play.mods = [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }];
    // A skin that answers for every acronym, also one written with its rate.
    const everything: ModIconLookup = (acronym) => ({
      image: modIconRef('skin:a', acronym),
      aspect: 1,
    });
    const values = sceneValues(data, everything);
    const rows = list(values, 'online.topPlays');
    const mods = list(values, 'online.topPlays.mods');
    const live = rows.find((row) => row.live === true)!;
    const own = mods.slice(live.modStart as number, live.modEnd as number);
    expect(own.map((mod) => mod.acronym)).toEqual(['HD', 'DT(1.3x)']);
    expect(own.map((mod) => mod.icon !== undefined)).toEqual([true, false]);
    for (const mod of mods) {
      if (/\(/.test(String(mod.acronym))) expect(mod.icon, String(mod.acronym)).toBeUndefined();
    }
    // The row says whether any of its mods is an icon; a row with none does not say so.
    expect(live.hasModIcons).toBe(true);
  });

  it('say nothing of icons for a row none of whose mods has one, though the skin has others', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const website = data.online!;
    website.topPlays = website.topPlays.map((score, at) =>
      at === 0 ? { ...score, mods: [{ acronym: 'HR' }] } : score,
    );
    const noHr: ModIconLookup = (acronym) =>
      acronym === 'HR' ? null : { image: modIconRef('skin:a', acronym), aspect: 1 };
    const values = sceneValues(data, noHr);
    const rows = list(values, 'online.topPlays');
    const mods = list(values, 'online.topPlays.mods');
    const bare = rows.find(
      (row) =>
        row.modEnd !== row.modStart &&
        mods
          .slice(row.modStart as number, row.modEnd as number)
          .every((mod) => mod.acronym === 'HR'),
    )!;
    expect(bare).toBeDefined();
    expect(Object.hasOwn(bare, 'hasModIcons')).toBe(false);
    // Another row of the same list, with mods that have icons, says so.
    expect(rows.some((row) => row.hasModIcons === true)).toBe(true);
  });

  it('say nothing of icons without a skin', () => {
    const values = sceneValues(sampleSceneData({ online: true, failed: false }));
    for (const row of list(values, 'online.topPlays'))
      expect(row).not.toHaveProperty('hasModIcons');
    expect(values.get('play.hasModIcons')).toBe(false);
  });
});
