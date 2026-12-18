// Which styles come with a theme: the hundred and nineteen styles of the seven sets, and no other.
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { themeAfterStyleChange, themeOfStyle } from '../src/index.ts';
import { ARC_THEME, BLOCK_THEME, CLASSIC_THEME } from '../src/theme/theme.ts';
import { withBuiltinTheme, withThemeItem } from '../src/index.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';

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
      expect(themeOfStyle(id), id).toBe(set);
    }
  });

  it('gives no other built-in style a theme: the list of those is pinned and is every other style', () => {
    const ids = BUILTIN_STYLES.styles.map((style) => style.id);
    const sets = ids.filter((id) => themeOfStyle(id) !== null);
    expect(sets).toHaveLength(119);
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

  it('leaves a theme that names no built-in theme alone', () => {
    const other = { ...withBuiltinTheme('arc'), baseId: 'mine' };
    expect(themeAfterStyleChange(other, 'builtin:results.block')).toBe(other);
    expect(themeAfterStyleChange({ ...CLASSIC_THEME }, 'builtin:results.block')).toEqual(
      BLOCK_THEME,
    );
  });
});
