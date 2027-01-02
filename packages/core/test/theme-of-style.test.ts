// Which styles come with a theme: the hundred and nineteen styles of the seven sets and their
// optional styles, and no other.
import { describe, expect, it } from 'vitest';
import { TWO_PLAY_LOOKS } from '../../../test-support/two-play-looks.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { themeAfterStyleChange, themeOfStyle } from '../src/theme/style-themes.ts';
import { ARC_THEME, BLOCK_THEME, BUILTIN_THEMES, CLASSIC_THEME } from '../src/theme/theme.ts';
import { withBuiltinTheme, withThemeItem } from '../src/index.ts';
import { LOOK_IDS, themeIdOfLook } from '../src/theme/looks.ts';
import { VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import { PAIR_CARD_LOOKS, VERTICAL_LOOKS } from './vertical-fixtures.ts';

/** Every built-in style that is in no set, from the style table as it is written today. */
const IN_NO_SET = [
  'builtin:playfield.stable',
  'builtin:score.skin',
  'builtin:accuracy.skin',
  'builtin:combo.skin',
  'builtin:progress.skin',
  'builtin:health.skin',
  'builtin:keys.skin',
  'builtin:skip.skin',
  'builtin:countdown.classic',
  'builtin:video.plain',
  'builtin:score.classic',
  'builtin:score.small',
  'builtin:accuracy.classic',
  'builtin:accuracy.small',
  'builtin:combo.classic',
  'builtin:combo.small',
  'builtin:combo.box',
  'builtin:progress.classic',
  'builtin:health.classic',
  'builtin:keys.classic',
  'builtin:keys.trail',
  'builtin:hitError.game',
  'builtin:hitError.classic',
  'builtin:hitError.ur',
  'builtin:judgements.classic',
  'builtin:pp.classic',
  'builtin:pp.plain',
  'builtin:pp.fc',
  'builtin:pp.box',
  'builtin:stars.classic',
  'builtin:bpm.classic',
  'builtin:strainGraph.classic',
  'builtin:strainGraph.area',
  'builtin:leaderboard.classic',
  'builtin:leaderboard.compact',
  'builtin:leaderboard.avatar',
  'builtin:leaderboard.card',
  'builtin:playerInfo.classic',
  'builtin:mapInfo.broadcast',
  'builtin:text.plain',
  'builtin:image.plain',
  'builtin:health.avatar',
  'builtin:character.ink',
  'builtin:character.horns',
];

/**
 * The seventeen kinds that have a style in each of the seven sets: thirteen HUD elements, the cards
 * and the thumbnail.
 */
const KINDS = [
  'health',
  'playerInfo',
  'stars',
  'bpm',
  'score',
  'accuracy',
  'strainGraph',
  'leaderboard',
  'keys',
  'combo',
  'hitError',
  'pp',
  'mods',
  'playerCard',
  'beatmapCard',
  'results',
  'thumbnail',
];

describe('themeOfStyle', () => {
  it('gives each of the hundred and nineteen styles of the seven sets the theme of its set', () => {
    const ids = BUILTIN_STYLES.styles.map((style) => style.id);
    const expected = KINDS.flatMap((kind) =>
      LOOK_IDS.map((set) => [`builtin:${kind}.${set}`, set] as const),
    );
    expect(expected).toHaveLength(119);
    for (const [id, set] of expected) {
      expect(ids, id).toContain(id);
      expect(themeOfStyle(id), id).toBe(themeIdOfLook(set));
    }
  });

  it('gives the optional styles of a set the theme of their set', () => {
    const ids = BUILTIN_STYLES.styles.map((style) => style.id);
    const expected = [
      ['builtin:accuracy.arc-pair', 'arc'],
      ['builtin:accuracy.arc-pair-vertical', 'arc'],
      ['builtin:accuracy.arc-vertical', 'arc'],
      ['builtin:accuracy.arcade-pair', 'arcade'],
      ['builtin:accuracy.arcade-pair-vertical', 'arcade'],
      ['builtin:accuracy.arcade-vertical', 'arcade'],
      ['builtin:accuracy.block-pair', 'block'],
      ['builtin:accuracy.block-pair-vertical', 'block'],
      ['builtin:accuracy.facet-pair', 'facet'],
      ['builtin:accuracy.facet-pair-vertical', 'facet'],
      ['builtin:accuracy.hairline-pair', 'hairline'],
      ['builtin:accuracy.hairline-pair-vertical', 'hairline'],
      ['builtin:accuracy.hairline-vertical', 'hairline'],
      ['builtin:accuracy.riso-pair', 'riso'],
      ['builtin:accuracy.riso-pair-vertical', 'riso'],
      ['builtin:accuracy.riso-vertical', 'riso'],
      ['builtin:accuracy.visor-pair', 'visor'],
      ['builtin:accuracy.visor-pair-vertical', 'visor'],
      ['builtin:accuracy.visor-vertical', 'visor'],
      ['builtin:combo.arc-track', 'arc'],
      ['builtin:combo.arc-vertical', 'arc'],
      ['builtin:combo.arcade-track', 'arcade'],
      ['builtin:combo.arcade-vertical', 'arcade'],
      ['builtin:combo.block-track', 'block'],
      ['builtin:combo.block-vertical', 'block'],
      ['builtin:combo.facet-track', 'facet'],
      ['builtin:combo.facet-vertical', 'facet'],
      ['builtin:combo.hairline-track', 'hairline'],
      ['builtin:combo.hairline-vertical', 'hairline'],
      ['builtin:combo.riso-track', 'riso'],
      ['builtin:combo.riso-vertical', 'riso'],
      ['builtin:combo.visor-track', 'visor'],
      ['builtin:combo.visor-vertical', 'visor'],
      ['builtin:comparison.arc', 'arc'],
      ['builtin:comparison.arc-vertical', 'arc'],
      ['builtin:comparison.arcade', 'arcade'],
      ['builtin:comparison.arcade-vertical', 'arcade'],
      ['builtin:comparison.block', 'block'],
      ['builtin:comparison.block-vertical', 'block'],
      ['builtin:comparison.facet', 'facet'],
      ['builtin:comparison.facet-vertical', 'facet'],
      ['builtin:comparison.hairline', 'hairline'],
      ['builtin:comparison.hairline-vertical', 'hairline'],
      ['builtin:comparison.riso', 'riso'],
      ['builtin:comparison.riso-vertical', 'riso'],
      ['builtin:comparison.visor', 'visor'],
      ['builtin:comparison.visor-vertical', 'visor'],
      ['builtin:health.hairline-vertical', 'hairline'],
      ['builtin:health.visor-vertical', 'visor'],
      ['builtin:hitError.arc-histogram', 'arc'],
      ['builtin:hitError.arc-vertical', 'arc'],
      ['builtin:hitError.arcade-histogram', 'arcade'],
      ['builtin:hitError.arcade-vertical', 'arcade'],
      ['builtin:hitError.block-histogram', 'block'],
      ['builtin:hitError.block-vertical', 'block'],
      ['builtin:hitError.facet-histogram', 'facet'],
      ['builtin:hitError.facet-vertical', 'facet'],
      ['builtin:hitError.hairline-histogram', 'hairline'],
      ['builtin:hitError.hairline-vertical', 'hairline'],
      ['builtin:hitError.riso-histogram', 'riso'],
      ['builtin:hitError.riso-vertical', 'riso'],
      ['builtin:hitError.visor-histogram', 'visor'],
      ['builtin:hitError.visor-vertical', 'visor'],
      ['builtin:judgements.arc-vertical', 'arc'],
      ['builtin:judgements.arcade-vertical', 'arcade'],
      ['builtin:judgements.block-vertical', 'block'],
      ['builtin:judgements.facet-vertical', 'facet'],
      ['builtin:judgements.hairline-vertical', 'hairline'],
      ['builtin:judgements.riso-vertical', 'riso'],
      ['builtin:judgements.visor-vertical', 'visor'],
      ['builtin:keys.arc-vertical', 'arc'],
      ['builtin:keys.arcade-vertical', 'arcade'],
      ['builtin:keys.block-vertical', 'block'],
      ['builtin:keys.facet-vertical', 'facet'],
      ['builtin:keys.hairline-vertical', 'hairline'],
      ['builtin:keys.riso-vertical', 'riso'],
      ['builtin:keys.visor-vertical', 'visor'],
      ['builtin:leaderboard.arc-chase', 'arc'],
      ['builtin:leaderboard.arc-vertical', 'arc'],
      ['builtin:leaderboard.arcade-chase', 'arcade'],
      ['builtin:leaderboard.arcade-vertical', 'arcade'],
      ['builtin:leaderboard.block-chase', 'block'],
      ['builtin:leaderboard.block-vertical', 'block'],
      ['builtin:leaderboard.facet-chase', 'facet'],
      ['builtin:leaderboard.facet-vertical', 'facet'],
      ['builtin:leaderboard.hairline-chase', 'hairline'],
      ['builtin:leaderboard.hairline-vertical', 'hairline'],
      ['builtin:leaderboard.riso-chase', 'riso'],
      ['builtin:leaderboard.riso-vertical', 'riso'],
      ['builtin:leaderboard.visor-chase', 'visor'],
      ['builtin:leaderboard.visor-vertical', 'visor'],
      ['builtin:mapInfo.arc-pair', 'arc'],
      ['builtin:mapInfo.arc-pair-vertical', 'arc'],
      ['builtin:mapInfo.arc-vertical', 'arc'],
      ['builtin:mapInfo.arcade-pair', 'arcade'],
      ['builtin:mapInfo.arcade-pair-vertical', 'arcade'],
      ['builtin:mapInfo.arcade-vertical', 'arcade'],
      ['builtin:mapInfo.block-pair', 'block'],
      ['builtin:mapInfo.block-pair-vertical', 'block'],
      ['builtin:mapInfo.block-vertical', 'block'],
      ['builtin:mapInfo.facet-pair', 'facet'],
      ['builtin:mapInfo.facet-pair-vertical', 'facet'],
      ['builtin:mapInfo.facet-vertical', 'facet'],
      ['builtin:mapInfo.hairline-pair', 'hairline'],
      ['builtin:mapInfo.hairline-pair-vertical', 'hairline'],
      ['builtin:mapInfo.hairline-vertical', 'hairline'],
      ['builtin:mapInfo.riso-pair', 'riso'],
      ['builtin:mapInfo.riso-pair-vertical', 'riso'],
      ['builtin:mapInfo.riso-vertical', 'riso'],
      ['builtin:mapInfo.visor-pair', 'visor'],
      ['builtin:mapInfo.visor-pair-vertical', 'visor'],
      ['builtin:mapInfo.visor-vertical', 'visor'],
      ['builtin:playerInfo.arc-pair', 'arc'],
      ['builtin:playerInfo.arc-pair-vertical', 'arc'],
      ['builtin:playerInfo.arc-vertical', 'arc'],
      ['builtin:playerInfo.arcade-pair', 'arcade'],
      ['builtin:playerInfo.arcade-pair-vertical', 'arcade'],
      ['builtin:playerInfo.arcade-vertical', 'arcade'],
      ['builtin:playerInfo.block-pair', 'block'],
      ['builtin:playerInfo.block-pair-vertical', 'block'],
      ['builtin:playerInfo.block-vertical', 'block'],
      ['builtin:playerInfo.facet-pair', 'facet'],
      ['builtin:playerInfo.facet-pair-vertical', 'facet'],
      ['builtin:playerInfo.facet-vertical', 'facet'],
      ['builtin:playerInfo.hairline-pair', 'hairline'],
      ['builtin:playerInfo.hairline-pair-vertical', 'hairline'],
      ['builtin:playerInfo.hairline-vertical', 'hairline'],
      ['builtin:playerInfo.riso-pair', 'riso'],
      ['builtin:playerInfo.riso-pair-vertical', 'riso'],
      ['builtin:playerInfo.riso-vertical', 'riso'],
      ['builtin:playerInfo.visor-pair', 'visor'],
      ['builtin:playerInfo.visor-pair-vertical', 'visor'],
      ['builtin:playerInfo.visor-vertical', 'visor'],
      ['builtin:pp.arc-vertical', 'arc'],
      ['builtin:pp.arcade-vertical', 'arcade'],
      ['builtin:pp.block-vertical', 'block'],
      ['builtin:pp.facet-vertical', 'facet'],
      ['builtin:pp.hairline-vertical', 'hairline'],
      ['builtin:pp.riso-vertical', 'riso'],
      ['builtin:pp.visor-vertical', 'visor'],
      ['builtin:stars.arc-badge', 'arc'],
      ['builtin:stars.arcade-badge', 'arcade'],
      ['builtin:stars.block-badge', 'block'],
      ['builtin:stars.facet-badge', 'facet'],
      ['builtin:stars.riso-badge', 'riso'],
      ['builtin:stars.visor-badge', 'visor'],
      ['builtin:strainGraph.hairline-vertical', 'hairline'],
      ['builtin:strainGraph.visor-vertical', 'visor'],
    ] as const;
    expect(VARIANT_MANIFESTS.map((manifest) => manifest.id).sort()).toEqual(
      expected.map(([id]) => id),
    );
    for (const [id, set] of expected) {
      expect(ids, id).toContain(id);
      expect(themeOfStyle(id), id).toBe(themeIdOfLook(set));
    }
  });

  it('gives no other built-in style a theme: the list of those is pinned and is every other style', () => {
    const ids = BUILTIN_STYLES.styles.map((style) => style.id);
    const sets = ids.filter((id) => themeOfStyle(id) !== null);
    // A look for vertical videos has eight elements and two cards; some looks draw the accuracy
    // again too (five of them), and two of them the health and the strain graph. Eight are for videos of two plays.
    const forTwoPlays = 8 * new Set(TWO_PLAY_LOOKS.map(({ look }) => look)).size;
    const cardsOfTwo = 4 * PAIR_CARD_LOOKS.length;
    expect(sets).toHaveLength(
      119 + 27 + VERTICAL_LOOKS.length * 10 + 5 + 4 + forTwoPlays + cardsOfTwo,
    );
    expect(ids.filter((id) => themeOfStyle(id) === null)).toEqual(IN_NO_SET);
    for (const id of IN_NO_SET) expect(themeOfStyle(id), id).toBeNull();
  });

  it('gives no theme to a style of another namespace, even one whose name ends like a set’s', () => {
    for (const id of [
      'test:pp.arc',
      'mine:results.block',
      'builtin2:pp.arc',
      'Builtin:pp.arc',
      'builtin:pp.arc.extra',
      'builtin:pp.arcade-2',
      'builtin:combo.arc-other',
      'builtin:combo.arc-track-2',
      'builtin:combo.track-arc',
      'builtin:pp.my-arc',
      'builtin:pp.',
      'builtin:.arc',
      'pp.arc',
      'arc',
      '',
    ]) {
      expect(themeOfStyle(id), id).toBeNull();
    }
  });
});

describe('themeAfterStyleChange', () => {
  it('is a copy of the set’s theme for an unedited theme, and the theme itself otherwise', () => {
    const unedited = withBuiltinTheme('arc');
    const brought = themeAfterStyleChange(unedited, 'builtin:results.block');
    expect(brought).toEqual(BLOCK_THEME);
    expect(brought).not.toBe(BLOCK_THEME);
    expect(brought.colours).not.toBe(BLOCK_THEME.colours);
    const edited = withThemeItem(unedited, 'text', '#123456');
    expect(themeAfterStyleChange(edited, 'builtin:results.block')).toBe(edited);
    expect(themeAfterStyleChange(unedited, 'builtin:results.classic')).toBe(unedited);
    expect(themeAfterStyleChange(unedited, 'builtin:text.plain')).toBe(unedited);
    expect(unedited).toEqual(ARC_THEME);
  });

  it('brings the set’s theme with an optional style of the set, like with the set’s own style', () => {
    for (const { id } of VARIANT_MANIFESTS) {
      const look = themeOfStyle(id)!;
      const unedited = withBuiltinTheme(look === 'block' ? 'arc' : 'block');
      const brought = themeAfterStyleChange(unedited, id);
      expect(brought, id).toEqual(BUILTIN_THEMES[look]);
      // Changed again to the same style, the theme it now has stays.
      expect(themeAfterStyleChange(brought, id), id).toEqual(brought);
      const edited = withThemeItem(unedited, 'text', '#123456');
      expect(themeAfterStyleChange(edited, id), id).toBe(edited);
    }
  });

  it('leaves a theme that names no built-in theme alone', () => {
    const other = { ...withBuiltinTheme('arc'), baseId: 'mine' };
    expect(themeAfterStyleChange(other, 'builtin:results.block')).toBe(other);
    expect(themeAfterStyleChange({ ...CLASSIC_THEME }, 'builtin:results.block')).toEqual(
      BLOCK_THEME,
    );
  });
});
