/**
 * Writes a card, described as elements on a 1920 × 1080 card (`card-spec.ts`), as a style pack:
 * each element a group that is shown while its data is there and enters by its motion, a panel a
 * group that hugs what is drawn of its content, a row of the card a frame-sized group that
 * centres what is left of it, and the whole card a group that centres itself vertically, as the
 * description is. A card that has a choice of layouts (left or centred) is one such group for each,
 * shown by the parameter that makes the choice.
 */

import { builtinManifest } from '../shared.ts';
import type { StylePackManifest, StyleNode, StyleParam } from '../../types.ts';
import { arrange } from './card-arrange.ts';
import type { ArrangedItem } from './card-arrange.ts';
import { elementParts } from './card-elements.ts';
import { GROW, GROW_EXPRESSION, shownTest } from './card-expression.ts';
import { entranceProperties, progressVars } from './card-motion.ts';
import { cardPlate } from './card-plates.ts';
import type { CardBackground, CardElement } from './card-spec.ts';

const FRAME = { width: 1920, height: 1080 } as const;

/** One layout of a card: its elements, and the expression that says when this layout is the one shown. */
export interface CardLayout {
  /** Makes the ids of the layout's nodes and variables; letters and digits only. */
  readonly key: string;
  readonly when?: string;
  readonly elements: readonly CardElement[];
}

export interface CardPackSpec {
  /** The style's id without the namespace (`playerCard.classic`). */
  readonly styleId: string;
  readonly type: StylePackManifest['type'];
  readonly name: string;
  readonly description: string;
  readonly params: readonly StyleParam[];
  /** The length the card is made for, ms. */
  readonly natural: number;
  readonly background: CardBackground;
  readonly layouts: readonly CardLayout[];
}

/** What building one layout adds to the pack. */
interface Built {
  readonly root: StyleNode;
}

/**
 * The variables of a pack: those that parts of the card ask for, and one for each long test of
 * whether an element is shown (the same test in several places is one variable).
 */
class PackVars {
  readonly vars: Record<string, string> = {};
  readonly #tests = new Map<string, string>();

  /** A test, as the expression to write where it is used: itself when short, else a variable's. */
  test(expression: string): string {
    if (expression.length <= 40) return expression;
    let name = this.#tests.get(expression);
    if (name === undefined) {
      name = `t${this.#tests.size}`;
      this.#tests.set(expression, name);
      this.vars[name] = expression;
    }
    return `var(--${name})`;
  }
}

function entering(element: CardElement): Record<string, unknown> {
  const { rect } = element;
  return entranceProperties(
    element.enter,
    rect.x + rect.width / 2 > FRAME.width / 2 ? 'right' : 'left',
  );
}

/** The group of an element: where it is, when it is shown, how it enters, and what it draws. */
function elementGroup(element: CardElement, key: string, pack: PackVars): StyleNode {
  const parts = elementParts(element, key);
  Object.assign(pack.vars, parts.vars);
  const shown = shownTest(element);
  const visible = shown === null ? null : pack.test(shown);
  return {
    type: 'group',
    id: `${key}group`,
    ...(visible === null ? {} : { visible }),
    x: element.rect.x,
    y: element.rect.y,
    width: element.rect.width,
    height: element.rect.height,
    ...entering(element),
    children: parts.nodes,
  };
}

/** The group of a panel with what it holds, or of an element outside any panel. */
function itemNode(
  item: ArrangedItem,
  key: string,
  index: Map<CardElement, number>,
  pack: PackVars,
): StyleNode {
  const nameOf = (element: CardElement): string => `${key}${index.get(element)!}`;
  const { element, content, margins } = item;
  if (element.type !== 'panel') return elementGroup(element, nameOf(element), pack);
  if (margins === null) throw new RangeError(`The panel ${element.id} holds nothing`);
  // A panel is drawn only while some content that counts is.
  const own = shownTest(element);
  const counted = item.counted.map(shownTest);
  const any = counted.includes(null) ? null : counted.map((test) => pack.test(test!)).join(' or ');
  const visible = [own, any === null ? null : `(${any})`]
    .filter((part) => part !== null)
    .join(' and ');
  return {
    type: 'group',
    id: `${nameOf(element)}group`,
    ...(visible === '' ? {} : { visible }),
    hug: true,
    padding: [...margins],
    children: [
      ...cardPlate(nameOf(element), entering(element)),
      ...content.map((child) => elementGroup(child, nameOf(child), pack)),
    ],
  };
}

function buildLayout(layout: CardLayout, pack: PackVars): Built {
  const { key, elements } = layout;
  const arrangement = arrange(elements);
  const index = new Map(elements.map((element, at) => [element, at] as const));
  const rows = arrangement.rows.map((row, at): StyleNode => ({
    type: 'group',
    id: `${key}row${at}`,
    x: 0,
    y: 0,
    width: FRAME.width,
    height: FRAME.height,
    ...(row.centred ? { centerX: true } : {}),
    children: row.items.map((item) => itemNode(item, key, index, pack)),
  }));
  const root: StyleNode = {
    type: 'group',
    id: `${key}card`,
    ...(layout.when === undefined ? {} : { visible: layout.when }),
    x: 0,
    y: 0,
    width: FRAME.width,
    height: FRAME.height,
    ...(arrangement.centredVertically ? { centerY: true } : {}),
    children: rows,
  };
  return { root };
}

/** The style pack of a card. */
export function cardPack(spec: CardPackSpec): StylePackManifest {
  const pack = new PackVars();
  const built = spec.layouts.map((layout) => buildLayout(layout, pack));
  const motions = spec.layouts.flatMap((layout) => layout.elements.map((element) => element.enter));
  // Every entrance is done when the last element has appeared.
  const settle = Math.max(0, ...motions.map((motion) => motion.delay + motion.duration));
  return builtinManifest({
    styleId: spec.styleId,
    type: spec.type,
    name: spec.name,
    description: spec.description,
    box: { width: FRAME.width, height: FRAME.height },
    place: { x: 0, y: 0 },
    scene: { natural: spec.natural, settle, background: { ...spec.background } },
    params: [...spec.params],
    vars: {
      [GROW]: GROW_EXPRESSION,
      ...progressVars(motions),
      ...pack.vars,
    },
    root: built.map((entry) => entry.root),
  });
}
