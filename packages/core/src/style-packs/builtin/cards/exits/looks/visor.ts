/** Visor closes its large brackets on each other, or lets them go. */

import type { StyleNode } from '../../../../types.ts';
import { idOf, walk } from '../card-parts.ts';
import type { CardKind } from '../card-parts.ts';
import type { ExitScene } from '../writer.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

/** A bracket set narrower than this goes out with the text: what moves is the large frames. */
const LARGE_PX = 156;
/** How much of the half width each side of a closing frame travels. */
const CLOSES = 0.9;

/**
 * The widths of the sets drawn into a group that hugs or fills its place, as they stand on the
 * card at rest.
 */
const HUG_WIDTHS: Readonly<Partial<Record<CardKind, Readonly<Record<string, number>>>>> = {
  player: { 'panel-frame': 1320, 'panel-offline-frame': 1320 },
  beatmap: { 'panel-frame': 1320, 'rating-br': 202 },
  results: { 'pp-label-br': 164 },
};

const CORNER = /^(.*)-(tl|tr|bl|br)(-edge)?$/;

interface Bracket {
  readonly node: StyleNode;
  readonly left: boolean;
  readonly top: boolean;
  /** The width of its set, px; 0 for a set that only goes out with the text. */
  readonly width: number;
}

/** The brackets of the card's large frames. */
function largeBrackets({ kind, card }: ExitScene): Map<StyleNode, Bracket> {
  const found = new Map<StyleNode, Bracket>();
  walk(card, (group) => {
    for (const node of (group.children as StyleNode[] | undefined) ?? []) {
      const corner = node.type === 'polygon' ? CORNER.exec(idOf(node)) : null;
      if (corner === null) continue;
      const [, set, at] = corner;
      const own = idOf(group) === set && typeof group.width === 'number' ? group.width : 0;
      const width = HUG_WIDTHS[kind]?.[set!] ?? own;
      if (width < LARGE_PX) continue;
      found.set(node, { node, left: at!.endsWith('l'), top: at!.startsWith('t'), width });
    }
  });
  return found;
}

/** Every node that draws something itself, but for the large brackets. */
function rest(card: StyleNode, brackets: Map<StyleNode, Bracket>): StyleNode[] {
  const nodes: StyleNode[] = [];
  walk(card, (node) => {
    const drawn = node.type !== 'group' && node.type !== 'repeat';
    if (drawn && !/(strut|span|reach)$/.test(idOf(node)) && !brackets.has(node)) nodes.push(node);
  });
  return nodes;
}

export const VISOR_EXITS: CardExits = [
  {
    value: 'bracketsClose',
    label: 'Brackets close',
    ms: 410,
    write(scene) {
      const brackets = largeBrackets(scene);
      for (const { node, left, width } of brackets.values()) {
        const half = Math.round((width / 2) * CLOSES);
        const target = { translate: moved(node, left ? half : -half, 0) };
        scene.move(node, target, { at: 40, ms: 340, ease: 'ease-in-out' });
        scene.move(node, { opacity: 0 }, { at: 320, ms: 90, ease: 'linear' });
      }
      for (const node of rest(scene.card, brackets)) {
        scene.move(node, { opacity: 0 }, { at: 40, ms: 200, ease: 'linear' });
      }
    },
  },
  {
    value: 'bracketsOpen',
    label: 'Brackets open',
    ms: 360,
    write(scene) {
      const brackets = largeBrackets(scene);
      for (const { node, left, top } of brackets.values()) {
        const target = { translate: moved(node, left ? -28 : 28, top ? -22 : 22) };
        scene.move(node, target, { ms: 360, ease: 'out-cubic' });
        scene.move(node, { opacity: 0 }, { at: 220, ms: 140, ease: 'linear' });
      }
      for (const node of rest(scene.card, brackets)) {
        scene.move(node, { opacity: 0 }, { ms: 210, ease: 'linear' });
      }
    },
  },
];
