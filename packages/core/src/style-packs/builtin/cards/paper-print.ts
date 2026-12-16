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
      if (typeof node.size === 'number' && node.size >= 40 && node.colour === paper.onVideo) {
        node.shadow = { ...paper.shadow };
      }
    }
    for (const child of inside(node)) go(child, here);
  };
  for (const node of roots) go(node, false);
}

/** The results card on paper. */
function resultsCard(paper: CardPaper, tree: Tree): void {
  const ink = paper.secondInk;
  retintVideo(paper, tree, [
    'best-scores',
    'counts-at',
    'grade-mods',
    'pp-label',
    'failed-label',
    'grade-circle',
  ]);
  walk(tree, (node) => {
    if (node.type !== 'text' || !(node.id as string | undefined)?.startsWith('stars')) return;
    if (node.plate !== undefined) (node.plate as StyleNode).fill = 'theme.accent';
    if (node.colour === 'beatmap.stars.textColour') node.colour = 'theme.text';
  });
  for (const key of ['cs', 'ar', 'od', 'hp']) {
    const track = find(tree, `diff-${key}-track`);
    track.fill = `alpha(${paper.onVideo}, 0.22)`;
    track.radius = 0;
    const fill = find(tree, `diff-${key}-fill`);
    fill.fill = 'var(--accent)';
    fill.radius = 0;
  }
  const frame = find(tree, 'result-avatar-frame');
  Object.assign(frame, { fill: 'theme.surfaceSolid', x: -8, y: -8, width: 100, height: 100 });
  before(
    tree,
    'result-avatar-frame',
    inkUnder(ink, 'result-avatar-ink', { x: -2, y: -2, width: 100, height: 100 }),
  );
  remove(tree, 'result-avatar-bar');
  const layerFill: Record<number, string> = { 3: 'var(--accent)', 2: ink, 1: paper.onVideo };
  for (const prefix of ['skills', 'graph']) {
    for (const index of [0, 1, 2, 3]) {
      const fill = layerFill[index];
      if (fill !== undefined) find(tree, `${prefix}-layer${index}-bar`).fill = fill;
    }
  }
  for (const [id, fill] of [
    ['legend-aim', 'var(--accent)'],
    ['legend-speed', ink],
    ['legend-reading', paper.onVideo],
    ['graph-key-aim', 'var(--accent)'],
    ['graph-key-speed', ink],
    ['graph-key-reading', paper.onVideo],
  ] as const) {
    const swatch = find(tree, `${id}-swatch`);
    swatch.fill = fill;
    swatch.radius = 0;
  }
  for (const prefix of ['row', 'lit']) {
    const plate = find(tree, `${prefix}-plate`);
    before(
      tree,
      `${prefix}-plate`,
      inkUnder(ink, `${prefix}-ink`, {
        x: (plate.x as number) + 3,
        y: 3,
        width: plate.width,
        height: plate.height,
      }),
    );
    plate.fill = 'item.live ? theme.accent : theme.surfaceSolid';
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
  for (const id of ['result-mods-plate', 'result-mods-badge-plate']) {
    const plate = find(tree, id);
    plate.fill = 'theme.surfaceSolid';
    plate.stroke = { width: 2, colour: 'theme.text' };
  }
  find(tree, 'score-tag-plate').fill = 'theme.accent';
  find(tree, 'score-tag-text').colour = 'theme.text';
  walk(inside(find(tree, 'best-scores')), (node) => {
    if (node.type === 'text' && /^(row|lit)-mod-/.test((node.id as string | undefined) ?? '')) {
      node.colour = 'theme.text';
    }
  });
  for (const id of ['result-mods-text', 'result-mods-badge-text']) {
    const text = findOptional(tree, id);
    if (text !== undefined) text.colour = 'theme.text';
  }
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
    else resultsCard(paper, nodes);
  });
  return nodes;
}
