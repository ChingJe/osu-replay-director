/** The player element on paper: the picture in a frame, the name and the ranks on paper chips. */

import type { StyleNode } from '../../types.ts';
import { standInPicture } from '../shared.ts';
import { paperChip, paperLabel, paperNumber, paperPalette } from './paper.ts';
import { rect } from '../paper-draw.ts';
import type { SetTokens } from './token-types.ts';
import type { PlayerPaper } from './paper-token-types.ts';

/** The picture's group, as the other shapes draw it, with the frame, and the second ink under it. */
export function paperAvatarChildren(tokens: SetTokens, shape: PlayerPaper): StyleNode[] {
  const { avatar, initialSize, initialWeight } = tokens.playerInfo;
  const { frame, frameOff } = shape;
  const { secondInk } = paperPalette(tokens);
  const side = avatar.side + 2 * frame;
  const picture = standInPicture({
    avatar: 'player.avatar',
    side: avatar.side,
    radius: 0,
    fill: secondInk,
    pictureId: 'picture',
    initial: paperNumber(tokens, {
      id: 'initial',
      text: "{initial(player.name) ?? '?'}",
      visible: 'player.avatar == null',
      x: avatar.side / 2,
      y: avatar.side / 2,
      align: 'center',
      size: initialSize,
      weight: initialWeight,
      colour: 'theme.surface',
    }),
  });
  const image = picture[2] as StyleNode;
  delete image.radius;
  const stand = picture[0] as StyleNode;
  delete stand.radius;
  return [
    rect('frame-ink', {
      x: -frame + frameOff,
      y: -frame + frameOff,
      width: side,
      height: side,
      fill: secondInk,
    }),
    rect('frame', { x: -frame, y: -frame, width: side, height: side, fill: 'theme.surface' }),
    stand,
    picture[1] as StyleNode,
    image,
  ];
}

/** A line the width of the box with `children` in a row, `align` along it. */
function line(spec: {
  readonly id: string;
  readonly visible: string;
  readonly x?: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly align: 'start' | 'center' | 'end';
  readonly children: StyleNode[];
}): StyleNode {
  const { align, ...rest } = spec;
  return {
    type: 'group',
    id: rest.id,
    visible: rest.visible,
    ...(rest.x === undefined ? {} : { x: rest.x }),
    y: rest.y,
    width: rest.width,
    height: rest.height,
    layout: { direction: 'row', align },
    children: rest.children,
  };
}

/** The name and the two ranks, each on a chip, below and either side of the picture. */
export function paperPlayerNodes(
  tokens: SetTokens,
  shape: PlayerPaper,
  boxWidth: number,
): StyleNode[] {
  const { off, padX } = shape.chip;
  const { name, rank, tag, globe } = shape;
  const { secondInk } = paperPalette(tokens);
  const nameChip = paperChip(tokens, 'name-chip', {
    height: name.height,
    padX,
    off,
    children: [
      paperNumber(tokens, {
        id: 'name',
        text: '{ellipsis(player.name, 18)}',
        y: name.height / 2,
        font: 'theme.body',
        size: name.size,
        weight: name.weight,
        maxWidth: name.maxWidth,
        shrink: 'both',
      }),
    ],
  });
  const code = {
    ...paperLabel(tokens, tag.size, {
      id: 'code',
      text: '{player.country}',
      y: tag.height / 2 + 0.5,
      colour: 'theme.surface',
    }),
    letterSpacing: `theme.letterSpacing * ${tag.size} * ${tag.spacingShare}`,
  };
  const tagChip = paperChip(tokens, 'country', {
    height: tag.height,
    padX: tag.padX,
    off: 0,
    fill: secondInk,
    visible: 'var(--country) and player.country != null',
    y: tag.y,
    children: [code],
  });
  const row = (id: string, children: StyleNode[]): StyleNode => ({
    type: 'group',
    id,
    layout: { direction: 'row', gap: 6 },
    hug: true,
    padding: [0, 0, 0, 0],
    children,
  });
  const countryChip = paperChip(tokens, 'country-chip', {
    height: rank.height,
    padX: shape.chip.padX - 1,
    off,
    children: [
      row('country-line', [
        tagChip,
        paperNumber(tokens, {
          id: 'country-number',
          text: "{'#' + thousands(player.countryRank)}",
          y: rank.height / 2,
          size: rank.size,
          maxWidth: rank.countryRoom,
          shrink: 'both',
        }),
      ]),
    ],
  });
  const globeNode: StyleNode = {
    type: 'group',
    id: 'globe',
    width: globe.slot,
    height: rank.height,
    children: [
      {
        type: 'ellipse',
        id: 'globe-ring',
        x: 0,
        y: globe.ringY,
        width: 18,
        height: 18,
        stroke: { width: 3, colour: 'theme.text' },
      },
      {
        type: 'ellipse',
        id: 'globe-dot',
        x: globe.dotX,
        y: globe.dotY,
        width: 6,
        height: 6,
        fill: 'theme.text',
      },
    ],
  };
  const globalChip = paperChip(tokens, 'global-chip', {
    height: rank.height,
    padX: shape.chip.padX - 1,
    off,
    children: [
      row('global-line', [
        globeNode,
        paperNumber(tokens, {
          id: 'global-number',
          text: "{'#' + thousands(player.globalRank)}",
          y: rank.height / 2,
          size: rank.size,
          maxWidth: rank.globalRoom,
          shrink: 'both',
        }),
      ]),
    ],
  });
  return [
    line({
      id: 'name-line',
      visible: 'var(--name) and player.name != null',
      x: 0,
      y: name.y,
      width: boxWidth,
      height: name.height,
      align: 'center',
      children: [nameChip],
    }),
    line({
      id: 'country-rank',
      visible: 'var(--ranks) and player.countryRank != null',
      y: rank.y,
      width: rank.width,
      height: rank.height,
      align: 'end',
      children: [countryChip],
    }),
    line({
      id: 'global-rank',
      visible: 'var(--ranks) and player.globalRank != null',
      x: rank.globalX,
      y: rank.y,
      width: rank.width,
      height: rank.height,
      align: 'start',
      children: [globalChip],
    }),
  ];
}
