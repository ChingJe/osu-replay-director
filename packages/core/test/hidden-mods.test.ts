/**
 * The mods a card clip hides (`hiddenMods`): how a stored list is read, the mods of a play with
 * the hidden ones taken out (`play.mods`, `play.modList`, `play.modBadges`, `play.hasModIcons`),
 * what a card then draws, and that the leaderboards' own plays are not touched.
 */
import { describe, expect, it } from 'vitest';
import {
  HIDEABLE_MODS,
  checkHiddenMods,
  hiddenModsOf,
  shownMods,
  withHiddenMods,
} from '../src/scenes/hidden-mods.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { CHECKED_LOOKS, AUTO, OFFLINE, ONLINE, cardFrame, placed } from './card-fixtures.ts';

const mods = (...acronyms: string[]) => acronyms.map((acronym) => ({ acronym }));
const withMods = (list: { acronym: string }[], base: SceneData = ONLINE): SceneData =>
  ({ ...base, play: { ...base.play, mods: list } }) as SceneData;

const SKIN: ModIconLookup = (acronym) => ({ image: modIconRef('skin:a', acronym), aspect: 1 });

const textsOf = (values: Map<string, unknown>, name: string): string[] =>
  (values.get(name) as Item[]).map((item) => String(item.acronym));

describe('reading a stored list of hidden mods', () => {
  it('keeps the twelve mods that can be hidden, once each, in their order', () => {
    expect(HIDEABLE_MODS).toEqual([
      'NM',
      'EZ',
      'NF',
      'HT',
      'HR',
      'SD',
      'PF',
      'DT',
      'NC',
      'HD',
      'FL',
      'SO',
    ]);
    expect(hiddenModsOf(['FL', 'HD', 'HD', 'NM'])).toEqual(['NM', 'HD', 'FL']);
  });

  it('drops what is not among them, and reads anything but a list as none', () => {
    expect(hiddenModsOf(['hd', 'XX', 3, null, 'DT'])).toEqual(['DT']);
    for (const value of [undefined, null, 'HD', 7, { HD: true }]) {
      expect(hiddenModsOf(value)).toEqual([]);
    }
  });

  it('is checked as a short list of short texts, and not as a list of mods', () => {
    expect(() => checkHiddenMods(['HD', 'unknown'], 'clip.hiddenMods')).not.toThrow();
    expect(() => checkHiddenMods('HD', 'clip.hiddenMods')).toThrow();
    expect(() => checkHiddenMods([1], 'clip.hiddenMods')).toThrow();
    expect(() => checkHiddenMods(Array(65).fill('HD'), 'clip.hiddenMods')).toThrow();
  });

  it('hides and shows mods one at a time, with none left being no list at all', () => {
    const one = withHiddenMods(undefined, ['HD'], true);
    expect(one).toEqual(['HD']);
    expect(withHiddenMods(one, ['NM', 'FL'], true)).toEqual(['NM', 'HD', 'FL']);
    expect(withHiddenMods(one, ['HD'], false)).toBeUndefined();
    expect(withHiddenMods(one, ['EZ'], false)).toEqual(['HD']);
  });
});

describe('the mods of a play as a clip reads them', () => {
  it.each([
    ['HD of HD HR', mods('HD', 'HR'), ['HD'], ['HR']],
    ['HR of HD HR', mods('HD', 'HR'), ['HR'], ['HD']],
    ['DT of NC (hiding DT leaves NC)', mods('NC'), ['DT'], ['NC']],
    ['NC of NC', mods('NC'), ['NC'], []],
    ['FL of HD FL', mods('HD', 'FL'), ['FL'], ['HD']],
    ['NM of a play with a mod', mods('HD'), ['NM'], ['HD']],
  ])('hides %s', (_name, list, hidden, expected) => {
    expect(shownMods(list, hidden).labels).toEqual(expected);
    expect(shownMods(list, hidden).mods.map((mod) => mod.acronym)).toEqual(expected);
  });

  it('shows NM for a play with no mods, unless NM is hidden', () => {
    expect(shownMods([], []).labels).toEqual(['NM']);
    expect(shownMods([], ['HD']).labels).toEqual(['NM']);
    expect(shownMods([], ['NM']).labels).toEqual([]);
  });

  it('shows nothing, not NM, for a play whose mods are all hidden', () => {
    expect(shownMods(mods('HD', 'DT'), ['HD', 'DT']).labels).toEqual([]);
  });

  it('keeps the rate of a speed mod the clip does not hide', () => {
    const rated = [{ acronym: 'DT', settings: { speed_change: 1.3 } }, { acronym: 'HD' }];
    expect(shownMods(rated, ['HD']).labels).toEqual(['DT(1.3x)']);
  });
});

describe('the values a card reads', () => {
  const read = (data: SceneData, hidden: string[], icons: ModIconLookup | null = null) =>
    sceneValues(data, icons, hidden);

  it('leaves the four values as they were when nothing is hidden', () => {
    const values = read(withMods(mods('HD', 'HR', 'DT')), []);
    expect(textsOf(values, 'play.modBadges')).toEqual(['HD', 'HR', 'DT']);
    expect(textsOf(values, 'play.modList')).toEqual(['HD', 'HR', 'DT']);
    expect(values.get('play.mods')).toBe('HD HR DT');
  });

  it('takes a hidden mod out of play.mods, play.modList, play.modBadges and play.hasModIcons', () => {
    const data = withMods(mods('HD', 'HR', 'DT'));
    const values = read(data, ['HR', 'DT'], SKIN);
    expect(values.get('play.mods')).toBe('HD');
    expect(textsOf(values, 'play.modList')).toEqual(['HD']);
    expect(textsOf(values, 'play.modBadges')).toEqual(['HD']);
    expect(values.get('play.hasModIcons')).toBe(true);
    // The icons of the mods left over are not asked for the hidden ones: with all hidden none is read.
    const none = read(data, ['HD', 'HR', 'DT'], SKIN);
    expect(none.get('play.hasModIcons')).toBe(false);
    expect(textsOf(none, 'play.modBadges')).toEqual([]);
    expect(none.get('play.mods')).toBeNull();
  });

  it('draws NM for a play with no mods, and none when NM is hidden', () => {
    expect(textsOf(read(withMods([]), []), 'play.modBadges')).toEqual(['NM']);
    expect(textsOf(read(withMods([]), ['NM']), 'play.modBadges')).toEqual([]);
  });

  it('does not touch the mods of the best scores', () => {
    const data = withMods(mods('HD'));
    const tops = (values: Map<string, unknown>) => JSON.stringify(values.get('online.topPlays'));
    expect(tops(read(data, ['HD']))).toBe(tops(read(data, [])));
  });
});

describe('what the cards draw', () => {
  /** The ids of the texts that write the mods of the play, by the kind of card. */
  const CHIPS = { results: /^result-mods/, playerCard: /^mods/, beatmapCard: /^beatmap-mods/ };
  for (const kind of ['results', 'playerCard', 'beatmapCard'] as const) {
    for (const manifest of CARD_MANIFESTS.filter((entry) => entry.type === kind)) {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      const at = manifest.scene!.settle!;
      const written = (hidden: string[]): string[] => {
        // The player card draws the chips on the card that has no website data.
        const data = withMods(mods('HD', 'HR'), kind === 'playerCard' ? OFFLINE : ONLINE);
        const frame = cardFrame(manifest, data, {}, at, theme, undefined, null, hidden);
        return placed(frame)
          .filter((entry) => entry.node.type === 'text' && CHIPS[kind].test(entry.node.id ?? ''))
          .map((entry) => (entry.node as TextFrame).text);
      };

      it(`${manifest.id}: a hidden mod is not written and the others are`, () => {
        expect(written([])).toEqual(expect.arrayContaining(['HD', 'HR']));
        expect(written(['HR'])).toEqual(expect.arrayContaining(['HD']));
        expect(written(['HR'])).not.toContain('HR');
        expect(written(['HD', 'HR'])).toEqual([]);
      });
    }
  }

  it.each(CARD_MANIFESTS.filter((entry) => entry.type === 'results'))(
    '$id: the line of an Auto play has no separator left when every mod is hidden',
    (manifest) => {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      const at = manifest.scene!.settle!;
      const auto = withMods(mods('HD'), AUTO);
      const written = (hidden: string[]): string[] =>
        placed(cardFrame(manifest, auto, {}, at, theme, undefined, null, hidden))
          .filter((entry) => entry.node.id === 'player-client')
          .map((entry) => (entry.node as TextFrame).text);
      const shown = written([]);
      expect(shown).toHaveLength(1);
      expect(shown[0]).toBe('Auto · HD');
      expect(written(['HD'])).toEqual(['Auto']);
    },
  );
});

describe('a beatmap card whose mods are hidden', () => {
  for (const manifest of CARD_MANIFESTS.filter((entry) => entry.type === 'beatmapCard')) {
    const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
    const at = manifest.scene!.settle!;
    const gapOf = (hidden: string[]): { chips: number; gap: number } => {
      const frame = cardFrame(
        manifest,
        withMods(mods('HD')),
        {},
        at,
        theme,
        undefined,
        null,
        hidden,
      );
      const texts = placed(frame).filter((entry) => entry.node.type === 'text');
      const y = (id: string) => texts.find((entry) => entry.node.id === id)!.y;
      const chips = texts.filter((entry) => entry.node.id === 'beatmap-mods-text').length;
      return {
        chips,
        gap:
          y('ranked-text') -
          y(
            manifest.id.endsWith('visor') || manifest.id.endsWith('facet')
              ? 'rating-number'
              : 'stars-text',
          ),
      };
    };

    it(`${manifest.id}: draws no chip and no gap for them when every mod is hidden`, () => {
      const shown = gapOf([]);
      const none = gapOf(['HD']);
      expect(shown.chips).toBe(1);
      expect(none.chips).toBe(0);
      expect(none.gap).toBeLessThan(shown.gap);
    });
  }
});
