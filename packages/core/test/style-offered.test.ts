/** Which of the application's styles a project of each shape of video lists. */
import { describe, expect, it } from 'vitest';
import { packIdOf, TWO_PLAY_LOOKS } from '../../../test-support/two-play-looks.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { elementClipsOf, newElementLook } from '../src/edit/element-look.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { ELEMENT_TYPES, THUMBNAIL_TYPE } from '../src/styles/element-types.ts';
import type { StyledType } from '../src/styles/element-types.ts';
import type { FrameShape } from '../src/styles/reference-frame.ts';
import { styleDrawsSkin } from '../src/styles/skin-reads.ts';
import { isOfferedIn, shapeOfStyle } from '../src/styles/style-shape.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';
import { gameplay, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';

const CARDS = ['playerCard', 'beatmapCard', 'results'] as const;
const TYPES: readonly StyledType[] = [
  ...ELEMENT_TYPES.filter((type) => type !== 'comparison'),
  ...CARDS,
  THUMBNAIL_TYPE,
];

/** The kinds every look draws for vertical videos too. */
const VERTICAL_ONLY: readonly StyledType[] = [
  'mapInfo',
  'playerInfo',
  'combo',
  'pp',
  'leaderboard',
  'hitError',
  'judgements',
  'keys',
  'beatmapCard',
  'results',
];

/** The looks that draw a kind for vertical videos too, of the kinds not every look does. */
const SOME: Readonly<Partial<Record<StyledType, readonly LookId[]>>> = {
  health: ['hairline', 'visor'],
  accuracy: ['arc', 'hairline', 'arcade', 'riso', 'visor'],
  strainGraph: ['hairline', 'visor'],
};

const ONE_PLAY = {
  horizontal: { shape: 'horizontal', twoPlays: false },
  vertical: { shape: 'vertical', twoPlays: false },
} as const;

const offered = (type: StyledType, shape: FrameShape): string[] =>
  BUILTIN_STYLES.stylesOf(type)
    .filter((style) => isOfferedIn(BUILTIN_STYLES, style, ONE_PLAY[shape]))
    .map((style) => style.id);

/** The styles for videos of two plays, which a project of one play does not list. */
const FOR_TWO_PLAYS = [
  ...TWO_PLAY_LOOKS.flatMap(({ look, shape }) =>
    ['accuracy', 'comparison', 'mapInfo', 'playerInfo'].map((type) => packIdOf(type, look, shape)),
  ),
  ...CARD_MANIFESTS.filter(({ plays }) => plays === 2).map(({ id }) => id),
];

const stylesOf = (type: StyledType) =>
  BUILTIN_STYLES.stylesOf(type).filter(({ id }) => !FOR_TWO_PLAYS.includes(id));

const all = (type: StyledType, shape: FrameShape): string[] =>
  stylesOf(type)
    .filter((style) => shapeOfStyle(style) === shape || styleDrawsSkin(style))
    .map((style) => style.id);

describe('the styles a project lists', () => {
  it.each(TYPES)('has some of %s in both shapes', (type) => {
    for (const shape of ['horizontal', 'vertical'] as const) {
      expect(offered(type, shape), shape).not.toEqual([]);
    }
  });

  it('has none of the styles for two plays', () => {
    const listed = [...ELEMENT_TYPES, ...CARDS].flatMap((type) => [
      ...offered(type, 'horizontal'),
      ...offered(type, 'vertical'),
    ]);
    const unlisted = BUILTIN_STYLES.styles
      .filter(({ id, type }) => type !== THUMBNAIL_TYPE && !listed.includes(id))
      .map(({ id }) => id);
    expect(unlisted.sort()).toEqual([...FOR_TWO_PLAYS].sort());
  });

  it('gives a comparison the style of the shape, though no list of one play has it', () => {
    for (const [shape, id] of [
      ['horizontal', 'builtin:comparison.arc'],
      ['vertical', 'builtin:comparison.arc-vertical'],
    ] as const) {
      expect(newElementLook('comparison', null, BUILTIN_STYLES, shape)!.styleId).toBe(id);
    }
  });

  it('has no vertical style in a horizontal project', () => {
    for (const type of TYPES) {
      expect(offered(type, 'horizontal'), type).toEqual(all(type, 'horizontal'));
    }
  });

  it.each(VERTICAL_ONLY)('has the vertical styles of %s alone in a vertical project', (type) => {
    expect(offered(type, 'vertical')).toEqual(all(type, 'vertical'));
    for (const look of LOOK_IDS) {
      expect(offered(type, 'vertical')).toContain(`builtin:${type}.${look}-vertical`);
    }
  });

  it.each(Object.entries(SOME) as [StyledType, readonly LookId[]][])(
    'has the vertical styles of %s in place of the horizontal ones of their looks',
    (type, looks) => {
      const replaced = looks.map((look) => `builtin:${type}.${look}`);
      const list = offered(type, 'vertical');
      for (const id of replaced) expect(list).toContain(`${id}-vertical`);
      expect(list).toEqual(
        stylesOf(type)
          .map((style) => style.id)
          .filter((id) => !replaced.includes(id)),
      );
    },
  );

  it('has the whole list of a kind without a vertical drawing in a vertical project', () => {
    const rest = TYPES.filter((type) => !VERTICAL_ONLY.includes(type) && !(type in SOME));
    expect(rest).toContain('playerCard');
    expect(rest).toContain('stars');
    for (const type of rest) {
      expect(offered(type, 'vertical'), type).toEqual(stylesOf(type).map((style) => style.id));
    }
  });

  it('lists a style drawn with the skin in both shapes', () => {
    const skinned = TYPES.flatMap((type) => BUILTIN_STYLES.stylesOf(type)).filter(styleDrawsSkin);
    expect(skinned.length).toBeGreaterThan(5);
    for (const style of skinned) {
      expect(isOfferedIn(BUILTIN_STYLES, style, ONE_PLAY.vertical), style.id).toBe(true);
      expect(isOfferedIn(BUILTIN_STYLES, style, ONE_PLAY.horizontal), style.id).toBe(true);
    }
  });

  it.each(BUILTIN_LAYOUT_PRESETS)('lists every style $name uses', ({ shape, parts }) => {
    const used = [
      ...parts.tracks.video.flatMap((track) =>
        'clips' in track ? track.clips.map(({ type, styleId }) => ({ type, styleId })) : [],
      ),
      ...Object.entries(parts.scenes).flatMap(([type, looks]) =>
        looks.map(({ styleId }) => ({ type: type as StyledType, styleId })),
      ),
    ];
    expect(used.length).toBeGreaterThan(2);
    for (const { type, styleId } of used) {
      expect(offered(type, shape ?? 'horizontal'), styleId).toContain(styleId);
    }
  });

  it('gives an element added to a project a style that the project lists', () => {
    for (const type of ELEMENT_TYPES) {
      if (type === 'playfield' || type === 'comparison') continue;
      for (const shape of ['horizontal', 'vertical'] as const) {
        const look = newElementLook(type, null, BUILTIN_STYLES, shape);
        expect(offered(type, shape), `${type} ${shape}`).toContain(look!.styleId);
      }
      expect(newElementLook(type, null)!.styleId).toBe(BUILTIN_STYLES.defaultOf(type)!.id);
    }
    expect(newElementLook('combo', null, BUILTIN_STYLES, 'vertical')!.styleId).toBe(
      'builtin:combo.arc-vertical',
    );
  });

  it('adds an element to a vertical time line in a vertical style', () => {
    const was = {
      shape: 'vertical' as const,
      ...timeline({ video: [videoTrack('playfield', [gameplay('play', 0, 1000, 9000)])] }),
    };
    const result = applyEdit(was, { op: 'addElement', type: 'combo', at: 0 }, CTX);
    if (!result.ok) throw new Error(result.reason);
    expect(elementClipsOf(result.timeline).map(({ styleId }) => styleId)).toEqual([
      'builtin:combo.arc-vertical',
    ]);
  });
});
