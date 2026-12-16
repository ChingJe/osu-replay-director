/**
 * Prints the thumbnail's tree on paper: the second ink slipped beside the plates, the accent
 * where the base look has near-black, and the inks of text drawn on the picture. The nodes are
 * found by the ids `thumbnail-sets.ts` writes.
 */

import type { StyleNode } from '../../types.ts';
import { before, copy, find, printing, rect, remove, walk } from '../paper-tree.ts';
import { starPoints } from '../shared.ts';
import type { ThumbnailPaper } from './thumbnail-set-looks.ts';

/** A copy of `source` that is only a plate of the second ink: no text of its own, `plate` in the ink. */
function inkPlate(
  source: StyleNode,
  id: string,
  ink: string,
  offset: { readonly x: number; readonly y: number },
): StyleNode {
  const twin = copy(source);
  twin.id = id;
  twin.colour = 'alpha(#000000, 0)';
  twin.plate = { ...(source.plate as StyleNode), fill: ink };
  twin.x =
    typeof source.x === 'number' ? source.x + offset.x : `(${source.x as string}) + ${offset.x}`;
  twin.y = `(${source.y as string}) + ${offset.y}`;
  return twin;
}

/** Prints the thumbnail `root` on paper. */
export function printThumbnailOnPaper(paper: ThumbnailPaper, root: StyleNode[]): void {
  printing('the thumbnail', () => print(paper, root));
}

function print(paper: ThumbnailPaper, root: StyleNode[]): void {
  const ink = paper.secondInk;
  walk(root, (node) => {
    if (node.type !== 'text') return;
    if ((node.weight as number) > 900) node.weight = 900;
    if (node.shadow !== undefined) node.shadow = { ...paper.shadow };
  });
  const at = (id: string): StyleNode => find(root, id);
  const result = at('result-text');
  result.weight = 900;
  result.colour = `match(result.kind, 'miss', ${paper.miss}, 'sb', ${paper.muted}, theme.accent)`;
  const sub = at('result-sub');
  sub.weight = 900;
  sub.colour = paper.muted;
  // the stars: an accent tab with a star on it, the second ink beside it
  const tabPlate = at('stars-plate');
  tabPlate.points = [
    [0, 0],
    [92, 0],
    [92, 68],
    [0, 68],
  ];
  tabPlate.fill = 'theme.accent';
  at('stars-tab').height = 68;
  before(root, 'stars-plate', {
    type: 'polygon',
    id: 'stars-plate-ink',
    fill: ink,
    points: [
      [6, 6],
      [98, 6],
      [98, 74],
      [6, 74],
    ],
  });
  const star: StyleNode = {
    type: 'polygon',
    id: 'stars-star',
    x: 46,
    y: 34,
    fill: 'theme.text',
    points: starPoints(22).map(([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))]),
  };
  const tab = at('stars-tab');
  tab.children = (tab.children as StyleNode[])
    .filter((child) => !(child.id as string).startsWith('stars-chevron'))
    .concat(star);
  const value = at('stars-value');
  value.colour = paper.onVideo;
  value.weight = 900;
  // the pp on paper
  const pp = at('pp-text');
  pp.weight = 900;
  pp.colour = 'theme.text';
  pp.plate = { fill: 'theme.surfaceSolid', padding: [26, 10], radius: 0 };
  before(root, 'pp-text', inkPlate(pp, 'pp-text-ink', ink, { x: 8, y: 8 }));
  const fc = at('pp-fc');
  fc.weight = 900;
  fc.colour = 'theme.accent';
  fc.plate = { fill: 'theme.surfaceSolid', padding: [12, 4], radius: 0 };
  before(root, 'pp-fc', inkPlate(fc, 'pp-fc-ink', ink, { x: 5, y: 5 }));
  delete fc.shadow;
  delete pp.shadow;
  // the line across, with the second ink under it
  const rule = at('rule');
  rule.fill = 'theme.accent';
  before(
    root,
    'rule',
    rect('rule-ink', {
      x: (rule.x as number) + 4,
      y: (rule.y as number) + 4,
      width: rule.width,
      height: rule.height,
      fill: ink,
    }),
  );
  for (const key of ['combo', 'diff', 'bpm']) {
    const plate = at(`${key}-plate`);
    plate.radius = 0;
    plate.fill = 'theme.surfaceSolid';
    delete plate.stroke;
    before(
      root,
      `${key}-plate`,
      rect(`${key}-plate-ink`, { x: 5, y: 5, width: '100%', height: '100%', fill: ink }),
    );
    const text = at(`${key}-text`);
    text.colour = 'theme.text';
    text.weight = 700;
  }
  const title = at('title');
  title.colour = paper.onVideo;
  title.weight = 900;
  const grade = at('grade');
  grade.weight = 900;
  grade.colour = 'theme.accent';
  delete grade.shadow;
  const gradeInk = copy(grade);
  gradeInk.id = 'grade-ink';
  gradeInk.colour = ink;
  gradeInk.x = (grade.x as number) + 12;
  gradeInk.y = `(${grade.y as string}) + 12`;
  before(root, 'grade', gradeInk);
  const accuracy = at('acc');
  accuracy.colour = paper.onVideo;
  accuracy.weight = 900;
  const rank = at('rank-text');
  rank.colour = 'theme.accent';
  rank.weight = 900;
  // the player's picture in a paper frame
  at('avatar-disc').radius = 0;
  at('avatar-picture').radius = 0;
  before(
    root,
    'avatar-disc',
    rect('avatar-ink', { x: 2, y: 2, width: 166, height: 166, fill: ink }),
  );
  before(
    root,
    'avatar-disc',
    rect('avatar-frame', { x: -8, y: -8, width: 166, height: 166, fill: 'theme.surfaceSolid' }),
  );
  const country = at('country-plate');
  country.fill = ink;
  country.radius = 0;
  at('country-text').colour = 'theme.surfaceSolid';
  // the name
  const namePlate = at('name-plate');
  namePlate.fill = 'theme.surfaceSolid';
  before(
    root,
    'name-plate',
    rect('name-plate-ink', {
      x: (namePlate.x as number) + 6,
      y: (namePlate.y as number) + 6,
      width: namePlate.width,
      height: namePlate.height,
      fill: ink,
      visible: namePlate.visible,
    }),
  );
  remove(root, 'name-bar');
  const name = at('name');
  name.colour = 'theme.text';
  name.weight = 700;
  name.font = 'theme.body';
  delete name.shadow;
  // the mods
  for (const [plate, text, inkId] of [
    ['mod-plate', 'mod-text', 'mod-ink'],
    ['mod-badge-plate', 'mod-badge-text', 'mod-badge-ink'],
  ] as const) {
    const node = at(plate);
    node.fill = 'theme.accent';
    node.radius = 0;
    before(root, plate, rect(inkId, { x: 5, y: 5, width: '100%', height: '100%', fill: ink }));
    const label = at(text);
    label.colour = 'theme.text';
    label.weight = 900;
  }
  at('caption-plain').colour = paper.onVideo;
  at('caption-plain').weight = 900;
  at('caption-accent').weight = 900;
}
