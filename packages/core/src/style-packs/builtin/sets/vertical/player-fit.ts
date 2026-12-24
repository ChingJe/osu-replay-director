/**
 * The player of a vertical video with many mods or a long global rank: the rank is written short,
 * and when that is not enough the mods stand in the row of the name.
 */

import type { StyleNode } from '../../../types.ts';
import { OWN_SPEED } from '../../shared.ts';
import { MODS_SHOWN } from './top-parts.ts';
import { fittedRow } from './geometry.ts';

/** The smallest letter and icon, px of the 1080 × 1920 frame, that reads on a phone. */
const LEAST = 26;

/** Most skins' mod icons are about square: this wide against their height. */
const ICON_ASPECT = 1.05;

/** The width of a character as a share of its size: of a rank's digits, of its commas, of a name. */
const RANK_ADVANCE = `match(theme.numbersFont, 'saira-semi-condensed', 0.54, 'outfit', 0.565, 'newsreader', 0.68, 0.6)`;
const COMMA_ADVANCE = `match(theme.numbersFont, 'jetbrains-mono', 0.6, 0.27)`;
const NAME_ADVANCE = `match(theme.displayFont, 'saira-semi-condensed', 0.55, 0.62)`;

const NAMED = 'var(--name) and player.name != null';
export const RANKED = 'var(--ranks) and player.globalRank != null';
const NAME_LENGTH = `length(ellipsis(player.name, 18))`;

/** The rank with every digit, and in three digits and a letter, never a better place than it is. */
const FULL_RANK = "player.globalRank == null ? '' : '#' + thousands(player.globalRank)";
const STEP =
  'player.globalRank < 100000 ? 100 : player.globalRank < 1000000 ? 1000 : player.globalRank < 10000000 ? 10000 : 100000';
const UNIT = 'var(--rankUp) >= 1000000 ? 1000000 : 1000';
const DECIMALS =
  'mod(var(--rankUp), var(--rankUnit)) == 0 ? 0 : mod(var(--rankUp), var(--rankUnit) / 10) == 0 ? 1 : 2';
const SHORT_RANK =
  "player.globalRank < 10000 ? var(--fullRank) : '#' + fixed(var(--rankUp) / var(--rankUnit), var(--rankDecimals)) + (var(--rankUnit) == 1000000 ? 'M' : 'K')";

/** How a rank is written: the width of its text. */
export interface RankText {
  readonly width: (size: number) => string;
  /** The count of its characters. */
  readonly chars: string;
}

/** Left free beside a name whose width is only estimated, px. */
const NAME_SPARE = 8;

/** The width of the name at `size` px, 0 without a name. */
export const nameWidth = (size: number): string =>
  `(${NAMED}) ? ${NAME_LENGTH} * ${NAME_ADVANCE} * ${size} : 0`;

/** The variable that counts the commas of a rank, by the variable that holds it. */
const COMMAS = {
  fullRank: 'fullCommas',
  shortRank: 'shortCommas',
  rankText: 'textCommas',
} as const;

/** The rank written as the variable `name` holds it. */
export const rankText = (name: keyof typeof COMMAS): RankText => {
  const chars = `length(var(--${name}))`;
  const commas = `var(--${COMMAS[name]})`;
  return {
    chars,
    width: (size) =>
      `((${chars} - ${commas}) * var(--rankAdvance) + ${commas} * var(--commaAdvance)) * ${size}`,
  };
};

/** The commas of a rank written as the variable `name` holds it: all of them, or none when short. */
const commasOf = (name: 'shortRank' | 'rankText'): string =>
  `var(--${name}) == var(--fullRank) ? var(--fullCommas) : 0`;

export interface PlayerFit {
  /** A mod's mark, the gap between two, the room a speed takes, and the size of their letters. */
  readonly mods: {
    readonly width: number;
    readonly height: number;
    readonly gap: number;
    readonly speed: number;
    readonly size: number;
    /** How far the last plate reaches past its mark. */
    readonly overhang?: number;
  };
  /** The size of the rank's letters, where the rank is drawn smaller together with the mods. */
  readonly rankSize?: number;
  /** Whether the mods (`var(--modsWidth)` wide) fit their row at `var(--fit)` of their size. */
  readonly fits: (rank: RankText) => string;
  /** The row of the name, when the mods can stand in it: its room and the size of the name. */
  readonly name?: { readonly room: string; readonly gap: number; readonly size: number };
}

/**
 * The variables of a player style: `rankText`, the global rank as written, and `modsUp`, whether
 * the mods stand in the row of the name.
 */
export function playerFitVars({ mods, fits, rankSize, name }: PlayerFit): Record<string, string> {
  const each = `(play.hasModIcons ? ${mods.height * ICON_ASPECT} : ${mods.width})`;
  // Beside icons, the cell of a speed also holds what a plate would lean over.
  const speed =
    mods.overhang === undefined
      ? `${mods.speed}`
      : `${mods.speed} + (play.hasModIcons ? ${mods.overhang} : 0)`;
  const iconBound = Math.max(LEAST / mods.height, rankSize === undefined ? 0 : LEAST / rankSize);
  const crowded = (rank: 'fullRank' | 'shortRank'): string =>
    `${RANKED} and (${MODS_SHOWN}) and not (${fits(rankText(rank))})`;
  const named =
    name === undefined
      ? 'false'
      : `var(--modsWidth) + ((${NAMED}) ? ${name.gap + NAME_SPARE} : 0) + (${nameWidth(LEAST)}) <= ${name.room}`;
  return {
    // A row of icons is held to the bounds of the icons and of a rank that shrinks with them;
    // beside a speed, which is letters, to the letters' bound.
    fit: `play.hasModIcons and not (${OWN_SPEED}) ? ${iconBound} : ${LEAST / mods.size}`,
    modsWidth: `(length(play.modList) ?? 0) * (${each} + ${mods.gap}) - ${mods.gap} + ${mods.overhang ?? 0} + (${OWN_SPEED} ? ${speed} : 0)`,
    rankUp: `player.globalRank == null ? 0 : ceil(player.globalRank / (${STEP})) * (${STEP})`,
    rankUnit: UNIT,
    rankDecimals: DECIMALS,
    fullRank: FULL_RANK,
    fullCommas: 'player.globalRank >= 1000000 ? 2 : player.globalRank >= 1000 ? 1 : 0',
    shortCommas: commasOf('shortRank'),
    textCommas: commasOf('rankText'),
    rankAdvance: RANK_ADVANCE,
    commaAdvance: COMMA_ADVANCE,
    shortRank: SHORT_RANK,
    fullCrowded: crowded('fullRank'),
    shortCrowded: crowded('shortRank'),
    modsUp: `var(--shortCrowded) and ${named}`,
    rankText: 'not var(--modsUp) and var(--fullCrowded) ? var(--shortRank) : var(--fullRank)',
  };
}

/** Where the mods stand in their own row: unless they are in the row of the name. */
export const MODS_IN_LINE = `(${MODS_SHOWN}) and not var(--modsUp)`;

/** The name in its own row, which it has alone. */
export function aloneName(name: StyleNode): StyleNode {
  return { ...name, visible: `${NAMED} and not var(--modsUp)` };
}

/** `node` and its children under ids ending in `-up`. */
function renamed(node: StyleNode): StyleNode {
  const item = node.item as StyleNode | undefined;
  return {
    ...node,
    ...(node.id === undefined ? {} : { id: `${String(node.id)}-up` }),
    ...(node.children === undefined
      ? {}
      : { children: (node.children as readonly StyleNode[]).map(renamed) }),
    ...(item === undefined ? {} : { item: renamed(item) }),
  };
}

/** The row of the name with the mods before it, drawn when they stand there. */
export function nameRow(spec: {
  readonly mods: StyleNode;
  readonly name: StyleNode;
  readonly gap: number;
  /** The baseline of the name and the size of its letters, which the mods are centred on. */
  readonly baseline: number;
  readonly size: number;
  readonly modsHeight: number;
  readonly x?: number | string;
  readonly width: number | string;
  readonly room: string;
  readonly align?: 'center' | 'end';
}): StyleNode {
  const top = Math.round(spec.baseline - spec.size * 0.36 - spec.modsHeight / 2);
  const height = spec.modsHeight + top;
  return {
    ...fittedRow({
      id: 'name-row',
      fitId: 'name-fit',
      ...(spec.x === undefined ? {} : { x: spec.x }),
      width: spec.width,
      height,
      room: spec.room,
      gap: spec.gap,
      ...(spec.align === undefined ? {} : { align: spec.align }),
      keeps: '50%',
      children: [
        { ...renamed(spec.mods), visible: MODS_SHOWN, y: top },
        {
          ...renamed(spec.name),
          visible: NAMED,
          x: 0,
          y: spec.baseline,
          align: 'left',
          maxWidth: `${spec.room} - var(--modsWidth) - ${spec.gap}`,
        },
      ],
    }),
    visible: 'var(--modsUp)',
  };
}
