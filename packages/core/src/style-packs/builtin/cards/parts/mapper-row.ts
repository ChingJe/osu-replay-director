/**
 * The row of a beatmap's version, "mapped by" and the mapper's name, on one baseline. Text cannot
 * be measured in an expression, so the room of each is worked out from what is known: the name
 * from its characters (at most as wide as a name of the length osu! allows), "mapped by" as a
 * constant, and the version has the rest. The name is a username, so it is only ever made smaller
 * to fit its room; the version shrinks and is then cut.
 */

import { ACCENT, num, present } from '../expr.ts';
import type { StyleNode } from '../../../types.ts';
import { baselineAt, cardText } from './common.ts';
import type { PartContext, PictureInks } from './common.ts';

/** The width of a glyph of a name as a share of its size, at most. */
const NAME_GLYPH = 0.62;
/** "mapped by" is nine characters of that width, and the text's shadow adds a few px (at least this many). */
const MAPPED_BY_CHARS = 9;
const SHADOW_ROOM = 3;
const GAP = 10;

export interface MapperRowSpec {
  /** The size of the three texts, px. */
  readonly size: number;
  /** The width of the whole row, px, or an expression of it. */
  readonly width: number | string;
  /** The widest the mapper's name is given, px. */
  readonly nameMost: number;
  /** The row stands on the picture: "mapped by" is written in `muted` and the name in `ink`. */
  readonly onPicture?: PictureInks;
}

/** The width given to the name: its characters at their widest, up to the most. */
function nameRoom(context: PartContext, spec: MapperRowSpec): string {
  const glyphs = `length(beatmap.creator.text ?? '') * ${num(NAME_GLYPH * spec.size)}`;
  return context.tests.use(`min(${spec.nameMost}, ${glyphs})`);
}

/** The width given to the version: what is left of the row after "mapped by" and the name. */
function versionRoom(context: PartContext, spec: MapperRowSpec): string {
  const { paper } = context.tokens;
  const shadow = Math.max(
    SHADOW_ROOM,
    paper.kind === 'none' ? 0 : Math.ceil(Math.hypot(paper.shadow.x, paper.shadow.y)),
  );
  const mappedBy = Math.ceil(MAPPED_BY_CHARS * NAME_GLYPH * spec.size) + shadow;
  const taken = mappedBy + 2 * GAP;
  const rest =
    typeof spec.width === 'number' ? num(spec.width - taken) : `(${spec.width}) - ${taken}`;
  return context.tests.use(`${rest} - ${nameRoom(context, spec)}`);
}

/** The row, a group with no box of its own that lays its texts out from the left. */
export function mapperRow(context: PartContext, spec: MapperRowSpec): StyleNode {
  const weight = 700;
  const text = {
    y: baselineAt(context, spec.size, weight),
    valign: 'baseline',
    size: spec.size,
    weight,
  } as const;
  return {
    type: 'group',
    id: 'mapper-row',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    layout: { direction: 'row', gap: GAP },
    children: [
      cardText(context, {
        ...text,
        id: 'version',
        visible: present('beatmap.version.text'),
        text: '[{beatmap.version.text}]',
        colour: ACCENT,
        cut: versionRoom(context, spec),
      }),
      cardText(context, {
        ...text,
        id: 'mapped-by',
        visible: present('beatmap.creator.text'),
        text: 'mapped by',
        colour: 'theme.muted',
        ...(spec.onPicture === undefined ? {} : { onPicture: spec.onPicture.muted }),
      }),
      cardText(context, {
        ...text,
        id: 'creator',
        visible: present('beatmap.creator.text'),
        text: '{beatmap.creator.text}',
        colour: 'theme.text',
        ...(spec.onPicture === undefined ? {} : { onPicture: spec.onPicture.ink }),
        evenFit: nameRoom(context, spec),
      }),
    ],
  };
}
