/**
 * The mods of the play, as a row of marks in the right column, above the keys: one mark for each
 * mod, in the order the game lists them, and after them the speed (`1.30×`) when the speed mod
 * runs at a rate of its own. A play with no mod draws nothing. With a skin chosen for the mods'
 * icons each mod is that skin's icon (a mod it has none for is a badge), laid over each other and
 * then drawn smaller as a whole when they do not fit, as on a leaderboard (`mod-icons.ts`).
 */

import { STYLE_PACK_LIMITS } from '../../../styles/style-pack-limits.ts';
import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { READY } from '../shared.ts';
import { cutChip, cutPlate } from '../cut-draw.ts';
import { bracketBadge, bracketMark } from './bracket-mods.ts';
import { FIT_WIDTH } from './fit.ts';
import { boxAndPlace, SET_BOXES } from './geometry.ts';
import { modIconsGroup } from './mod-icons.ts';
import type { ModBadgeLook } from './mod-icons.ts';
import { inkText, platePalette, setManifest, setText } from './tokens.ts';
import type { ModsSpeed } from './mods-tokens.ts';
import type { SetTokens } from './token-types.ts';

const HEIGHT = SET_BOXES.mods.height;

/** The three places the row can stand at in its box: which end of the box it keeps. */
const ALIGNS = ['left', 'center', 'right'] as const;
type Align = (typeof ALIGNS)[number];

/** How a row of an alignment is laid in its box, and which end of the box it stays at when drawn smaller. */
const LAYOUT_ALIGN = { left: 'start', center: 'center', right: 'end' } as const;
const ORIGIN = { left: 0, center: '50%', right: '100%' } as const;

/** What the speed is written as: the play's rate with two decimals and the sign. */
const SPEED_TEXT = '{fixed(rate, 2)}×';

/**
 * Whether the speed is written: the option is on and the play runs at a rate other than the one
 * its speed mod is known by (the mod has its own speed set).
 */
const SPEED_SHOWN = 'var(--speed) and (rate ?? 1) != (rate.normal ?? rate ?? 1)';

/** How wide the speed is, as a share of the text's size, and the room it takes when it is written (an estimate, for icons to give way). */
const SPEED_WIDTH = 3;

const SPEED_PARAM: StyleParam = {
  key: 'speed',
  kind: 'boolean',
  label: 'Speed',
  default: true,
  help: 'Writes the speed after the mods when the speed mod runs at a rate of its own (1.30×).',
};

const ALIGN_PARAM: StyleParam = {
  key: 'align',
  kind: 'enum',
  label: 'Align',
  default: 'right',
  choices: [
    { value: 'left', label: 'Left' },
    { value: 'center', label: 'Center' },
    { value: 'right', label: 'Right' },
  ],
  help: 'Which edge of the box the mods keep when there are more or fewer of them.',
};

const SHADOW_PARAM: StyleParam = { key: 'shadow', kind: 'boolean', label: 'Shadow', default: true };

/** The room each side of a mod's acronym inside its mark: the padding, and the lean of a slanted plate. */
function sideRoom(tokens: SetTokens): number {
  const { shape, padding } = tokens.mods;
  return padding + (shape.kind === 'plate' ? shape.lean : 0);
}

/** A text of the element, `size` px high, vertically centred on `y`. */
function modsText(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'size' | 'shadow' | 'weight'> & {
    readonly size?: number;
    readonly weight?: number;
    readonly plate?: Readonly<Record<string, unknown>>;
  },
): StyleNode {
  const { plate, size = tokens.mods.size, weight = tokens.mods.weight, ...rest } = spec;
  const node = setText(tokens, {
    ...rest,
    size,
    weight,
    shadow: tokens.shadow === null ? false : 'var(--shadow)',
  });
  return plate === undefined ? node : { ...node, plate };
}

/** A box `height` high that the mark's own width is fitted around; it holds the row's height. */
function strut(id: string, height: number): StyleNode {
  return { type: 'rect', id, x: 0, y: 0, width: 0, height };
}

/** The acronym of a mod, spaced as the theme spaces its labels. */
function acronym(
  tokens: SetTokens,
  id: string,
  x: number | string,
  plate?: Readonly<Record<string, unknown>>,
): StyleNode {
  return modsText(tokens, {
    id,
    text: '{item.acronym}',
    x,
    y: HEIGHT / 2,
    letterSpacing: `theme.letterSpacing * ${tokens.mods.size}`,
    uppercase: true,
    ...(plate === undefined ? {} : { plate }),
  });
}

/**
 * Where a rule and the text after it stand in a group that starts with the rule: the rule is
 * `space` from the end of what is before it (a text's width is that of its letters; the spacing
 * after the last one is not in it), and the text is `space` after the rule.
 */
function ruleSpace(space: number): { rule: number; text: number } {
  return { rule: space, text: space + RULE_WIDTH + space };
}

/**
 * How wide a rule is, px. A rectangle with square corners is drawn on the pixel grid without
 * smoothing, so a line 1 px wide that the row is drawn smaller as a whole (or at another size of
 * the video) would be 1 px at one place and 2 px or none at another. A rectangle with rounded
 * corners is drawn smooth, so every rule has the same weight wherever it falls.
 */
const RULE_WIDTH = 1;
const RULE_RADIUS = RULE_WIDTH / 2;

/** A rule of a line style: as high as the row, at `x`. */
function rule(
  id: string,
  x: number,
  visible: string,
  fill: string,
  height: number = HEIGHT,
): StyleNode {
  return {
    type: 'rect',
    id,
    visible,
    x,
    y: 0,
    width: RULE_WIDTH,
    height,
    radius: RULE_RADIUS,
    fill,
  };
}

/** The gap between two icons: the one between two badges, and for the line style the space a rule has either side. */
function iconGap(tokens: SetTokens): number {
  const { shape } = tokens.mods;
  if (shape.kind === 'bracket') return shape.iconGap;
  return shape.kind === 'line' ? tokens.mods.padding : tokens.mods.gap;
}

/**
 * How much wider than its letters a text of the element is measured: the length of its shadow's
 * offset (a shadow that is switched off is still measured, only drawn clear).
 */
function shadowWidth(tokens: SetTokens): number {
  const { shadow } = tokens;
  return shadow === null ? 0 : Math.hypot(shadow.x, shadow.y);
}

/** The mark of one mod on its plate, or as writing with a rule before it: a group as wide as its acronym. */
function mark(tokens: SetTokens, suffix: string): StyleNode {
  const { shape } = tokens.mods;
  if (shape.kind === 'bracket') return bracketMark(tokens, shape, suffix);
  if (shape.kind === 'line') {
    const { padding } = tokens.mods;
    const space = ruleSpace(padding);
    return {
      type: 'group',
      id: `mod${suffix}`,
      hug: true,
      children: [
        strut(`mod-strut${suffix}`, HEIGHT),
        rule(`mod-rule${suffix}`, space.rule, 'index > 0', shape.rule),
        acronym(tokens, `mod-text${suffix}`, `index > 0 ? ${space.text} : 0`),
      ],
    };
  }
  if (shape.kind === 'cut') {
    return cutChip(`mod${suffix}`, {
      height: HEIGHT,
      cut: shape.cut,
      pad: tokens.mods.padding,
      fill: shape.fill,
      children: [acronym(tokens, `mod-text${suffix}`, 0)],
    });
  }
  const room = sideRoom(tokens);
  return {
    type: 'group',
    id: `mod${suffix}`,
    hug: true,
    // A text is measured with its shadow's distance added to its width, which its plate (as wide as
    // the letters) does not have: the room after it is that much less, so the plate ends where the
    // mark does.
    padding: [0, room - shadowWidth(tokens), 0, room],
    children: [
      strut(`mod-strut${suffix}`, HEIGHT),
      acronym(tokens, `mod-text${suffix}`, 0, {
        fill: shape.fill,
        radius: shape.radius,
        padding: [room, 0],
        height: HEIGHT,
        ...(shape.lean > 0 ? { slant: shape.lean } : {}),
        ...(shape.stroke === undefined ? {} : { stroke: shape.stroke }),
      }),
    ],
  };
}

/** The speed of the play after the mods: text in the ink or the accent, or on a block in the accent, `height` high. */
function speed(tokens: SetTokens, suffix: string, height: number): StyleNode {
  const { speed: look, shape } = tokens.mods;
  if (shape.kind === 'cut') {
    return cutChip(`speed${suffix}`, {
      visible: 'var(--speedShown)',
      height,
      cut: shape.cut,
      pad: tokens.mods.padding,
      fill: 'theme.accent',
      children: [
        modsText(tokens, {
          id: `speed-text${suffix}`,
          text: SPEED_TEXT,
          x: 0,
          y: height / 2,
          weight: look.weight,
          colour: speedInk(tokens, look),
        }),
      ],
    });
  }
  const block = look.kind === 'block';
  const room = block ? look.padding : 0;
  // A line style sets the speed off with a rule, as it does the mods from each other.
  const line = shape.kind === 'line' ? shape : null;
  // A bracket style has no rule: the speed stands the lead after the last mark.
  const space =
    shape.kind === 'bracket'
      ? { rule: 0, text: look.lead }
      : line === null
        ? null
        : ruleSpace(look.lead);
  return {
    type: 'group',
    id: `speed${suffix}`,
    visible: 'var(--speedShown)',
    hug: true,
    padding: space === null ? [0, room, 0, look.lead + room] : [0, 0, 0, 0],
    children: [
      strut(`speed-strut${suffix}`, height),
      ...(space === null || line === null
        ? []
        : [rule(`speed-rule${suffix}`, space.rule, 'true', line.rule, height)]),
      modsText(tokens, {
        id: `speed-text${suffix}`,
        text: SPEED_TEXT,
        x: space === null ? 0 : space.text,
        y: height / 2,
        weight: look.weight,
        colour: speedInk(tokens, look),
        ...(block
          ? {
              plate: {
                fill: 'theme.accent',
                radius: 0,
                padding: [look.padding, 0],
                height,
              },
            }
          : {}),
      }),
    ],
  };
}

/** The colour the speed is written in. */
function speedInk(tokens: SetTokens, look: ModsSpeed): string {
  if (look.kind === 'block') return platePalette(tokens).onLight;
  return look.kind === 'accent' ? 'theme.accent' : inkText(tokens);
}

/** What stands under the room the speed takes from the icons: its lead and a few letters' width. */
function speedRoom(tokens: SetTokens): string {
  const { size, speed: look } = tokens.mods;
  const room = Math.round(
    SPEED_WIDTH * size + look.lead + (look.kind === 'block' ? 2 * look.padding : 0),
  );
  return `(var(--speedShown) ? ${room} : 0)`;
}

/** The row of marks when no mod is an icon, laid at the end of the box the alignment names. */
function plainRow(tokens: SetTokens, align: Align): StyleNode {
  const suffix = `-${align}-plain`;
  return {
    type: 'group',
    id: `row${suffix}`,
    visible: `var(--align) == '${align}' and play.hasModIcons != true`,
    width: FIT_WIDTH,
    height: HEIGHT,
    layout: { direction: 'row', gap: 0, align: LAYOUT_ALIGN[align] },
    children: [
      {
        // The marks and the speed side by side; wider than the box they are drawn smaller as a whole.
        type: 'group',
        id: `fit${suffix}`,
        hug: true,
        origin: [ORIGIN[align], '50%'],
        fitWidth: FIT_WIDTH,
        layout: { direction: 'row', gap: 0 },
        children: [
          {
            type: 'group',
            id: `run${suffix}`,
            hug: true,
            children: [
              {
                type: 'repeat',
                id: `mods${suffix}`,
                each: 'play.modList',
                max: STYLE_PACK_LIMITS.mods,
                layout: { direction: 'row', gap: tokens.mods.gap },
                x: 0,
                y: 0,
                width: 0,
                height: HEIGHT,
                item: mark(tokens, suffix),
              },
            ],
          },
          speed(tokens, suffix, HEIGHT),
        ],
      },
    ],
  };
}

/**
 * What a mod the skin has no icon for is: the style's own mark (its plate round the letters, the
 * same as in the row without icons), or for the line style a faint plate with the letters on it.
 */
function badgeLook(tokens: SetTokens, height: number): ModBadgeLook {
  const { shape, icons } = tokens.mods;
  if (shape.kind === 'bracket') return bracketBadge(tokens, shape, height);
  if (shape.kind === 'cut') {
    return {
      plate: ({ id, width }) => cutPlate(id, { width, height, cut: shape.cut, fill: shape.fill }),
      text: (spec) => modsText(tokens, { ...spec, align: 'center', shrink: 'both' }),
    };
  }
  if (shape.kind === 'plate') {
    // The plate is as wide as the room the badge takes in the row, so the gaps are the marks' own
    // (a text's plate is as wide as its letters and would hang over into the gap).
    const plateWidth = (width: string): StyleNode =>
      shape.lean > 0
        ? {
            type: 'polygon',
            id: '',
            fill: shape.fill,
            points: [
              [shape.lean, 0],
              [width, 0],
              [`${width} - ${shape.lean}`, height],
              [0, height],
            ],
          }
        : {
            type: 'rect',
            id: '',
            width,
            height,
            radius: shape.radius,
            fill: shape.fill,
            ...(shape.stroke === undefined ? {} : { stroke: shape.stroke }),
          };
    return {
      plate: ({ id, width }) => ({ ...plateWidth(width), id }),
      text: (spec) => modsText(tokens, { ...spec, align: 'center', shrink: 'both' }),
    };
  }
  return {
    fill: icons.badge.fill,
    text: (spec) =>
      modsText(tokens, {
        ...spec,
        align: 'center',
        weight: icons.badge.weight,
        shrink: 'both',
        colour: icons.badge.ink,
      }),
  };
}

/** The row of icons (and badges for the mods that have none) at the end of the box the alignment names. */
function iconRow(tokens: SetTokens, align: Align): StyleNode {
  const { icons } = tokens.mods;
  const suffix = `-${align}-icons`;
  return modIconsGroup({
    x: 0,
    y: 0,
    column: FIT_WIDTH,
    reserve: speedRoom(tokens),
    gap: iconGap(tokens),
    height: HEIGHT,
    iconHeight: icons.height,
    badgeLetter: Math.round(tokens.mods.size * 0.64 * 10) / 10,
    badgeRoom: 2 * sideRoom(tokens),
    visible: `var(--align) == '${align}' and play.hasModIcons`,
    each: 'play.modList',
    max: STYLE_PACK_LIMITS.mods,
    align: LAYOUT_ALIGN[align],
    suffix,
    badge: badgeLook(tokens, icons.height),
    after: { gap: 0, nodes: [speed(tokens, suffix, icons.height)] },
  });
}

/** The mods of the play and, when it has one of its own, the speed. */
export function modsSet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'mods', {
    description: 'The mods of the play, with the speed when it is not the speed mod’s usual one.',
    ...boxAndPlace('mods'),
    params: [SPEED_PARAM, ALIGN_PARAM, ...(tokens.shadow === null ? [] : [SHADOW_PARAM])],
    vars: { speedShown: SPEED_SHOWN },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: `${READY} and (length(play.modList) ?? 0) > 0`,
        width: FIT_WIDTH,
        height: HEIGHT,
        children: ALIGNS.flatMap((align) => [plainRow(tokens, align), iconRow(tokens, align)]),
      },
    ],
  });
}
