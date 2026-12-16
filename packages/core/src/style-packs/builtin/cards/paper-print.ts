/**
 * Prints the Block cards' trees on paper: the second ink slipped beside the plates, the accent
 * where Block has black, and the inks of text drawn straight on the picture. The nodes of a tree
 * are found by id (the ids of the parts in `parts/`), so a part that is drawn another way keeps
 * its nodes' names.
 */

import type { StyleNode } from '../../types.ts';
import {
  before,
  copy,
  find,
  findOptional,
  inside,
  listOf,
  printing,
  rect,
  remove,
  walk,
} from '../paper-tree.ts';
import { fitSpacingIn } from '../shared.ts';
import { modColour } from './parts/mods.ts';
import type { CardPaper, CardTokens } from './tokens.ts';

type Tree = StyleNode[];

/** A rectangle of the second ink at `place`: the caller puts it right and down of the plate it goes under. */
function inkUnder(
  ink: string,
  id: string,
  place: Omit<StyleNode, 'type' | 'id' | 'fill'>,
): StyleNode {
  return rect(id, { ...place, fill: ink });
}

/**
 * Text drawn on the picture: the texts `ids` in the video ink and those in `muted` in the quieter
 * one, each with the second ink's shadow.
 */
function onVideo(
  paper: CardPaper,
  roots: Tree,
  ids: readonly string[],
  muted: readonly string[] = [],
): void {
  walk(roots, (node) => {
    if (node.type !== 'text') return;
    const id = node.id as string;
    if (ids.includes(id)) {
      node.colour = paper.onVideo;
      node.shadow = { ...paper.shadow };
    }
    if (muted.includes(id)) {
      node.colour = paper.onVideoMuted;
      node.shadow = { ...paper.shadow };
    }
  });
}

/** The second ink's copy of a repeat of columns, `off` px right and down of it and drawn under it. */
function inkColumns(paper: CardPaper, roots: Tree, repeatId: string, off = 3): void {
  const repeat = find(roots, repeatId);
  const twin = copy(repeat);
  twin.id = `${repeatId}-ink`;
  walk(inside(twin), (node) => {
    if (typeof node.id === 'string') node.id = `${node.id}-ink`;
  });
  const bar = twin.item as StyleNode;
  bar.fill = paper.secondInk;
  bar.x = `(${bar.x as string}) + ${off}`;
  bar.y = `(${bar.y as string}) + ${off}`;
  before(roots, repeatId, twin);
  (repeat.item as StyleNode).fill = 'var(--accent)';
}

/** The player card on paper. */
function playerCard(paper: CardPaper, tree: Tree): void {
  const ink = paper.secondInk;
  find(tree, 'banner-tint').fill = 'alpha(#0f2236, 0.74)';
  before(tree, 'banner', {
    type: 'group',
    id: 'banner-frame',
    children: [
      rect('banner-frame-ink', { x: 306, y: 224, width: 1340, height: 232, fill: ink }),
      rect('banner-frame-paper', {
        x: 290,
        y: 218,
        width: 1340,
        height: 232,
        fill: 'theme.surfaceSolid',
      }),
    ],
  });
  Object.assign(find(tree, 'avatar-frame'), {
    x: -8,
    y: -8,
    width: 180,
    height: 180,
    fill: 'theme.surfaceSolid',
  });
  before(
    tree,
    'avatar-frame',
    inkUnder(ink, 'avatar-ink', { x: 0, y: 0, width: 180, height: 180 }),
  );
  remove(tree, 'avatar-bar');
  find(tree, 'country-plate').fill = ink;
  onVideo(
    paper,
    tree,
    ['name', 'global-rank', 'total-pp', 'country-rank', 'country-text'],
    ['country-name'],
  );
  delete find(tree, 'country-text').shadow;
  const clip = find(tree, 'panel-clip');
  before(tree, 'panel-clip', {
    type: 'group',
    id: 'panel-shadow',
    x: 308,
    y: 448,
    width: 1320,
    height: clip.height,
    visible: clip.visible,
    children: [rect('panel-shadow-ink', { x: 0, y: 0, width: 1320, height: '100%', fill: ink })],
  });
  inkColumns(paper, tree, 'plays-area');
}

/** The beatmap card on paper. */
function beatmapCard(paper: CardPaper, tree: Tree): void {
  const ink = paper.secondInk;
  find(tree, 'banner-tint').fill = 'alpha(#0f2236, 0.74)';
  // The banner is as high as its header, so the frame is as high as the banner: each of the two
  // rectangles is drawn in two pieces, one as high as the banner and a tail under it.
  const frame = (id: string, offset: number, fill: string): StyleNode[] => [
    rect(id, { x: offset, y: offset, width: 1340, height: '100%', fill }),
    {
      type: 'group',
      id: `${id}-tail`,
      x: 0,
      y: '100%',
      width: 0,
      height: 0,
      children: [rect(`${id}-tail-rect`, { x: offset, y: offset, width: 1340, height: 20, fill })],
    },
  ];
  (find(tree, 'banner-box').children as StyleNode[]).unshift({
    type: 'group',
    id: 'banner-frame',
    x: 0,
    y: 0,
    width: '100%',
    height: '100%',
    children: [
      ...frame('banner-frame-ink', -4, ink),
      ...frame('banner-frame-paper', -10, 'theme.surfaceSolid'),
    ],
  });
  // The frame reaches above the banner's box, and the card is centred with it.
  const stack = find(tree, 'stack');
  listOf(tree, 'stack').push(
    rect('banner-frame-reach', { x: stack.x, y: (stack.y as number) - 10, width: 1, height: 10 }),
  );
  const thumbBase = find(tree, 'thumb-base');
  delete thumbBase.shadow;
  Object.assign(thumbBase, { x: -6, y: -6, width: 262, height: 164, fill: 'theme.surfaceSolid' });
  before(tree, 'thumb-base', inkUnder(ink, 'thumb-ink', { x: 0, y: 0, width: 262, height: 164 }));
  onVideo(paper, tree, ['title', 'artist', 'creator'], ['mapped-by', 'ranked-text']);
  for (const key of ['ar', 'od', 'cs', 'hp']) {
    const id = (part: string): string => `bar-${key}-${part}`;
    find(tree, id('label')).fill = ink;
    find(tree, id('name')).colour = 'theme.surfaceSolid';
    const track = find(tree, id('track'));
    track.fill = 'theme.surfaceSolid';
    before(
      tree,
      id('track'),
      inkUnder(ink, id('ink'), {
        x: (track.x as number) + 4,
        y: ((track.y as number | undefined) ?? 0) + 4,
        width: track.width,
        height: track.height,
      }),
    );
    find(tree, id('fill')).fill = 'var(--accent)';
    const base = findOptional(tree, id('base'));
    if (base !== undefined) base.fill = 'theme.text';
    const detail = findOptional(tree, id('detail'));
    if (detail !== undefined) detail.colour = 'theme.text';
    find(tree, id('figure-block')).fill = ink;
    find(tree, id('figure')).colour = 'theme.surfaceSolid';
  }
  const panel = find(tree, 'panel');
  const clip = find(tree, 'panel-clip');
  const clipHeight = clip.height as string;
  if (!clipHeight.includes('max(0, 46 +')) {
    throw new Error(`The beatmap card's panel clip is not "max(0, 46 + …": ${clipHeight}`);
  }
  clip.height = clipHeight.replace('max(0, 46 +', 'max(0, 54 +');
  find(tree, 'panel-plate').width = 1312;
  panel.padding = [34, 0, 0, 0];
  (panel.children as StyleNode[]).unshift(
    rect('panel-ink', { x: 1312, y: 8, width: 8, height: '100%', fill: ink }),
  );
  (panel.children as StyleNode[]).push({
    type: 'group',
    id: 'panel-ink-bottom',
    width: 1320,
    height: 20,
    children: [rect('panel-ink-bottom-line', { x: 0, y: 12, width: 1320, height: 8, fill: ink })],
  });
  (find(tree, 'stars-plate').plate as StyleNode).fill = 'theme.accent';
  find(tree, 'stars-text').colour = 'theme.text';
  inkColumns(paper, tree, 'strain-layer0');
}

/** Gives the texts drawn straight on the picture the video inks; the subtrees of `skip` stay as they are. */
function retintVideo(paper: CardPaper, roots: Tree, skip: readonly string[]): void {
  const go = (node: StyleNode, off: boolean): void => {
    const here = off || skip.includes(node.id as string);
    if (!here && node.type === 'text') {
      if (node.colour === 'theme.text') node.colour = paper.onVideo;
      else if (node.colour === 'theme.muted') node.colour = paper.onVideoMuted;
    }
    for (const child of inside(node)) go(child, here);
  };
  for (const node of roots) go(node, false);
}

/**
 * The caption `id` on a plate of the accent, `TAG_SIDE` px past the text either side and
 * `TAG_HEIGHT` high, with the second ink's copy of the plate slipped beside it.
 */
function tagOnPaper(paper: CardPaper, tree: Tree, id: string): void {
  const text = find(tree, id);
  text.x = ((text.x as number | undefined) ?? 0) + TAG_SIDE;
  text.y = ((text.y as number | undefined) ?? 0) + TAG_HEIGHT / 2;
  text.valign = 'middle';
  text.textEdge = 'cap';
  text.colour = 'theme.text';
  text.plate = { fill: 'theme.accent', radius: 0, padding: [TAG_SIDE, 0], height: TAG_HEIGHT };
  const twin = copy(text);
  twin.id = `${id}-ink`;
  twin.colour = 'alpha(#000000, 0)';
  twin.plate = { ...(text.plate as StyleNode), fill: paper.secondInk };
  twin.translate = [3, 3];
  before(tree, id, twin);
}
const TAG_SIDE = 10;
const TAG_HEIGHT = 30;

/** The second ink beside the plate of the label `id` (`<id>-plate`), drawn under it. */
function inkLabel(paper: CardPaper, tree: Tree, id: string, off: number): void {
  before(
    tree,
    `${id}-plate`,
    rect(`${id}-ink`, {
      width: '100%',
      height: '100%',
      fill: paper.secondInk,
      translate: [off, off],
    }),
  );
}

/**
 * The difficulty chart on a plate of paper, the title and the key of the skills in its top line:
 * `plate` is its box, `title` and `key` the ids of the title and of the node that holds the key
 * (`legend` the id of the key's own row), `chart` the id of the node that holds the chart.
 */
function difficultyOnPaper(
  paper: CardPaper,
  fit: string,
  tree: Tree,
  parts: {
    readonly plate: { x: number; y: number; width: number; height: number | string };
    readonly title: string;
    readonly key: string;
    readonly legend: string;
    readonly chart: string;
    readonly chartY: number | string;
    readonly keyY: number;
    readonly titleY: number;
  },
): void {
  const { plate } = parts;
  before(
    tree,
    parts.title,
    rect(`${parts.legend}-ink`, {
      ...plate,
      x: plate.x + 4,
      y: plate.y + 4,
      fill: paper.secondInk,
    }),
  );
  before(
    tree,
    parts.title,
    rect(`${parts.legend}-paper`, { ...plate, fill: 'theme.surfaceSolid' }),
  );
  const title = find(tree, parts.title);
  title.size = 12;
  title.weight = 800;
  title.colour = 'theme.text';
  title.letterSpacing = 'theme.letterSpacing * 12';
  title.fitSpacing = fit;
  title.y = parts.titleY;
  find(tree, parts.key).y = parts.keyY;
  const chart = find(tree, parts.chart);
  chart.y = parts.chartY;
  walk(inside(chart), (node) => {
    if (node.type === 'text') node.colour = 'theme.muted';
  });
  const row = find(tree, parts.legend);
  (row.layout as StyleNode).gap = 10;
  walk(inside(row), (node) => {
    const id = node.id as string;
    if (node.type === 'rect' && id.endsWith('-swatch')) {
      node.width = 10;
      node.height = 8;
      node.y = 6;
      node.radius = 0;
    }
    if (node.type === 'text' && id.endsWith('-name')) {
      node.size = 11;
      node.weight = 800;
      node.colour = 'theme.text';
      node.uppercase = 'theme.uppercase';
      node.letterSpacing = 'theme.letterSpacing * 11';
      node.fitSpacing = fit;
      node.y = 3;
    }
  });
}

/** The results card on paper. */
function resultsCard(paper: CardPaper, fit: string, tree: Tree): void {
  const ink = paper.secondInk;
  retintVideo(paper, tree, [
    'best-scores',
    'counts-at',
    'grade-mods',
    'pp-label',
    'failed-label',
    'grade-circle',
  ]);
  // the star rating keeps the colours of its rating; the second ink is slipped beside its plate
  const stars = find(tree, 'stars-plate');
  const starsInk = copy(stars);
  starsInk.id = 'stars-ink';
  starsInk.colour = 'alpha(#000000, 0)';
  starsInk.plate = { ...(stars.plate as StyleNode), fill: ink };
  starsInk.translate = [4, 4];
  before(tree, 'stars-plate', starsInk);
  // each difficulty meter keeps its colour on a paper track
  for (const key of ['cs', 'ar', 'od', 'hp']) {
    const track = find(tree, `diff-${key}-track`);
    const trackInk = copy(track);
    trackInk.id = `diff-${key}-ink`;
    trackInk.fill = ink;
    trackInk.translate = [3, 3];
    before(tree, `diff-${key}-track`, trackInk);
    track.fill = 'theme.surfaceSolid';
    track.radius = 0;
    find(tree, `diff-${key}-fill`).radius = 0;
  }
  const frame = find(tree, 'result-avatar-frame');
  Object.assign(frame, { fill: 'theme.surfaceSolid', x: -8, y: -8, width: 100, height: 100 });
  before(
    tree,
    'result-avatar-frame',
    inkUnder(ink, 'result-avatar-ink', { x: -2, y: -2, width: 100, height: 100 }),
  );
  remove(tree, 'result-avatar-bar');
  // the difficulty chart on a plate of paper, in both layouts
  difficultyOnPaper(paper, fit, tree, {
    plate: { x: 70, y: 320, width: 344, height: 202 },
    title: 'difficulty-title',
    key: 'difficulty-legend',
    legend: 'legend',
    chart: 'difficulty-chart',
    chartY: 358,
    keyY: 330,
    titleY: 332,
  });
  difficultyOnPaper(paper, fit, tree, {
    plate: { x: 70, y: 366, width: 700, height: 'play.failedAt != null ? 356 : 316' },
    title: 'graph-title',
    key: 'graph-legend',
    legend: 'graph-key',
    chart: 'graph-chart',
    chartY: 'play.failedAt != null ? 446 : 406',
    keyY: 378,
    titleY: 380,
  });
  const failed = find(tree, 'failed-share');
  failed.colour = 'theme.muted';
  const layerFill: Record<number, string> = { 3: 'var(--accent)', 2: ink, 1: 'theme.text' };
  for (const prefix of ['skills', 'graph']) {
    for (const index of [0, 1, 2, 3]) {
      const fill = layerFill[index];
      if (fill !== undefined) find(tree, `${prefix}-layer${index}-bar`).fill = fill;
    }
  }
  for (const [id, fill] of [
    ['legend-aim', 'var(--accent)'],
    ['legend-speed', ink],
    ['legend-reading', 'theme.text'],
    ['graph-key-aim', 'var(--accent)'],
    ['graph-key-speed', ink],
    ['graph-key-reading', 'theme.text'],
  ] as const) {
    find(tree, `${id}-swatch`).fill = fill;
  }
  // the player's best scores: one plate of paper for the list with the second ink beside it, the
  // play's own row in the accent on it
  tagOnPaper(paper, tree, 'best-title');
  tagOnPaper(paper, tree, 'rank-title');
  before(
    tree,
    'best-rows',
    rect('best-ink', { x: -12, y: 40, width: 400, height: 472, fill: ink }),
  );
  before(
    tree,
    'best-rows',
    rect('best-paper', { x: -16, y: 36, width: 400, height: 472, fill: 'theme.surfaceSolid' }),
  );
  remove(tree, 'row-plate');
  const lit = find(tree, 'lit-plate');
  before(
    tree,
    'lit-plate',
    inkUnder(ink, 'lit-ink', {
      x: (lit.x as number) + 3,
      y: 3,
      width: lit.width,
      height: lit.height,
    }),
  );
  lit.fill = 'theme.accent';
  for (const prefix of ['row', 'lit']) {
    find(tree, `${prefix}-grade`).colour = `item.live ? theme.text : ${ink}`;
  }
  walk(inside(find(tree, 'best-scores')), (node) => {
    if (node.type === 'text' && typeof node.colour === 'string') {
      node.colour = node.colour.replaceAll('theme.surfaceSolid', 'theme.text');
    }
  });
  const counts = find(tree, 'counts-plate');
  before(tree, 'counts-plate', inkUnder(ink, 'counts-ink', { x: 4, y: 4, width: 97, height: 84 }));
  counts.fill = 'theme.surfaceSolid';
  const name = find(tree, 'counts-name');
  name.plate = { fill: name.colour, radius: 0, padding: [5, 0] };
  name.colour = 'theme.text';
  find(tree, 'grade-frame').fill = 'theme.surfaceSolid';
  before(
    tree,
    'grade-frame',
    inkUnder(ink, 'grade-ink', { x: 10, y: 10, width: 556, height: 556 }),
  );
  remove(tree, 'grade-bar');
  const letter = find(tree, 'grade-letter');
  const letterInk = copy(letter);
  letterInk.id = 'grade-letter-ink';
  letterInk.colour = ink;
  letterInk.x = `(${letter.x as string}) + 10`;
  letterInk.y = `(${letter.y as string}) + 10`;
  letter.colour = 'theme.accent';
  before(tree, 'grade-letter', letterInk);
  // the mods keep the colour of their kind: a chip of it, the second ink beside it
  for (const id of ['result-mods', 'result-mods-badge']) {
    before(
      tree,
      `${id}-plate`,
      rect(`${id}-ink`, { width: '100%', height: '100%', fill: ink, translate: [3, 3] }),
    );
  }
  find(tree, 'score-tag-plate').fill = 'theme.accent';
  find(tree, 'score-tag-text').colour = 'theme.text';
  inkLabel(paper, tree, 'score-tag', 3);
  inkLabel(paper, tree, 'pp-label', 4);
  walk(inside(find(tree, 'best-scores')), (node) => {
    if (node.type === 'repeat' && /^(row|lit)-mods-/.test((node.id as string | undefined) ?? '')) {
      (node.layout as StyleNode).gap = 8;
    }
    if (node.type === 'text' && /^(row|lit)-mod-/.test((node.id as string | undefined) ?? '')) {
      node.colour = 'theme.text';
      node.plate = { fill: modColour('item.acronym'), radius: 0, padding: [3, 0], height: 20 };
    }
  });
}

/** The nodes of the card `kind`, printed on paper when the look is one of paper. */
export function onPaperIfAsked(
  tokens: CardTokens,
  kind: 'playerCard' | 'beatmapCard' | 'results',
  nodes: StyleNode[],
): StyleNode[] {
  const { paper } = tokens;
  if (paper === undefined) return nodes;
  printing(`the ${kind} card`, () => {
    if (kind === 'playerCard') playerCard(paper, nodes);
    else if (kind === 'beatmapCard') beatmapCard(paper, nodes);
    else resultsCard(paper, fitSpacingIn(tokens.fitSpacing), nodes);
  });
  return nodes;
}
