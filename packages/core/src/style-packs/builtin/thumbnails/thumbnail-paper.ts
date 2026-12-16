/**
 * The pieces of a thumbnail printed on paper (`ThumbnailPaper`): the star rating's tab, the pp on
 * plates, the line across, the grade's second ink and the frames of the player's block. Each is
 * built where the base thumbnail builds the piece it stands in for.
 */

import type { StyleNode } from '../../types.ts';
import { movedBy, movedExpression, rect, rounded, textOnPaper } from '../paper-draw.ts';
import { starPoints } from '../shared.ts';
import type { PaperStarTab, ThumbnailPaper } from './thumbnail-set-looks.ts';

/** The surface a plate of paper is filled with. */
const SURFACE = 'theme.surfaceSolid';

/** The star rating's tab: a block in `tab.fill` with the second ink beside it and a star on it. */
export function paperTab(tab: PaperStarTab, width: number): StyleNode {
  const { off, height, star } = tab;
  const block = (at: number): [number, number][] => [
    [at, at],
    [at + width, at],
    [at + width, at + height],
    [at, at + height],
  ];
  return {
    type: 'group',
    id: 'stars-tab',
    width,
    height,
    children: [
      { type: 'polygon', id: 'stars-plate-ink', fill: tab.second, points: block(off) },
      { type: 'polygon', id: 'stars-plate', fill: tab.fill, points: block(0) },
      {
        type: 'polygon',
        id: 'stars-star',
        x: star.x,
        y: star.y,
        fill: tab.ink,
        points: rounded(starPoints(star.radius)),
      },
    ],
  };
}

/**
 * The pp (`kind` `pp`) or the pp of a full combo (`fc`) written on a plate of paper, with the
 * second ink's copy of the plate before it. The pp itself is in the text colour.
 */
export function ppOnPaper(paper: ThumbnailPaper, text: StyleNode, kind: 'pp' | 'fc'): StyleNode[] {
  const { off, padding } = paper[kind];
  return textOnPaper(text, {
    ink: paper.secondInk,
    off,
    plate: { fill: SURFACE, padding, radius: 0 },
    ...(kind === 'pp' ? { colour: 'theme.text' } : {}),
  });
}

/** The second ink of the line across, `off` px right and down of it, `rule` being the line. */
export function ruleInk(paper: ThumbnailPaper, rule: StyleNode): StyleNode {
  return rect('rule-ink', {
    x: movedBy(rule.x as number | string, paper.rule.off),
    y: movedBy(rule.y as number | string, paper.rule.off),
    width: rule.width,
    height: rule.height,
    fill: paper.secondInk,
  });
}

/** The grade and the second ink's copy of it, `paper.grade.off` px right and down, drawn before it. */
export function gradeOnPaper(paper: ThumbnailPaper, grade: StyleNode): StyleNode[] {
  const { shadow: _shadow, ...plain } = grade;
  return [
    {
      ...plain,
      id: 'grade-ink',
      colour: paper.secondInk,
      x: movedBy(grade.x as number | string, paper.grade.off),
      y: movedExpression(grade.y as number | string, paper.grade.off),
    },
    plain,
  ];
}

/** The frame of the player's picture: the second ink and the paper, drawn under the picture. */
export function avatarFrame(paper: ThumbnailPaper, size: number): StyleNode[] {
  const { frame, off } = paper.avatar;
  return [
    rect('avatar-ink', {
      x: off - frame,
      y: off - frame,
      width: size + 2 * frame,
      height: size + 2 * frame,
      fill: paper.secondInk,
    }),
    rect('avatar-frame', {
      x: -frame,
      y: -frame,
      width: size + 2 * frame,
      height: size + 2 * frame,
      fill: SURFACE,
    }),
  ];
}

/** The name's plate in paper, with the second ink beside it (`plate` is where the plain plate stands). */
export function namePlateOnPaper(
  paper: ThumbnailPaper,
  plate: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): StyleNode[] {
  const visible = 'token.player != null';
  return [
    rect('name-plate-ink', {
      x: plate.x + paper.name.off,
      y: plate.y + paper.name.off,
      width: plate.width,
      height: plate.height,
      fill: paper.secondInk,
      visible,
    }),
    rect('name-plate', { ...plate, fill: SURFACE, visible }),
  ];
}
