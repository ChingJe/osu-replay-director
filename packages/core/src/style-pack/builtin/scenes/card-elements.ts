/**
 * The nodes of each kind of card element, in the element's own pixels (its rectangle's top left
 * is 0, 0). `card-pack.ts` puts them in the element's group, which places and shows the element
 * and makes it enter.
 */

import { barsParts } from './card-bars.ts';
import { chartParts } from './card-chart.ts';
import { avatarNodes } from './card-avatar.ts';
import { placeholders } from './card-expression.ts';
import { gridParts } from './card-grid.ts';
import { progressName } from './card-motion.ts';
import { modBadgeParts, starsPillParts } from './card-pills.ts';
import { pillNodes } from './card-plates.ts';
import type { CardElement } from './card-spec.ts';
import { textNode } from './card-text.ts';
import type { StyleNode } from '../../types.ts';

/** What an element adds to the pack: its nodes, and the variables they read. */
export interface ElementParts {
  readonly nodes: StyleNode[];
  readonly vars: Record<string, string>;
}

/** The text a count-up text shows when its number has counted up `progress` of the way. */
function countingText(template: string, progress: string): string {
  const parts = template.split(/(\{[A-Za-z.]+\})/).filter((part) => part !== '');
  const joined = parts
    .map((part) => (part.startsWith('{') ? `${part.slice(1, -1)}.text` : `'${part}'`))
    .join(' + ');
  return `{countUp(${joined}, ${progress})}`;
}

function textParts(element: CardElement, key: string): ElementParts {
  const { rect, style } = element;
  if (style.colour === 'stars') return starsPillParts(element, key);
  const template = element.text ?? '';
  const fields = placeholders(template).length > 0;
  // Lines of several rows are not drawn by the cards; a text is one line squeezed to fit.
  if (rect.height >= style.size * 1.25 * 1.9) {
    throw new RangeError(`The text ${element.id} is tall enough to wrap; cards draw one line`);
  }
  const text =
    element.enter.countUp === true
      ? countingText(template, `var(--${progressName(element.enter)})`)
      : template.replace(/\{([A-Za-z.]+)\}/g, '{$1.text}');
  return {
    vars: {},
    nodes: [
      ...(element.reserves === true ? [sizing(key, element)] : []),
      textNode({
        id: `${key}text`,
        text,
        x: 0,
        y: 0,
        width: rect.width,
        height: rect.height,
        align: style.align,
        valign: 'middle',
        size: style.size,
        weight: style.weight,
        colour: style.colour,
        font: style.font,
        // A muted text without a field is a label: a heading or a caption.
        caption: style.colour === 'muted' && !fields,
        fit: rect.width,
      }),
    ],
  };
}

/** An invisible node as large as the element's rectangle, which is what the card closes up around. */
function sizing(key: string, element: CardElement): StyleNode {
  return {
    type: 'rect',
    id: `${key}size`,
    x: 0,
    y: 0,
    width: element.rect.width,
    height: element.rect.height,
  };
}

function countryParts(element: CardElement, key: string): ElementParts {
  const { rect, style } = element;
  const width = rect.height * 1.5;
  const x =
    style.align === 'left'
      ? 0
      : style.align === 'center'
        ? (rect.width - width) / 2
        : rect.width - width;
  return {
    vars: {},
    nodes: [
      sizing(key, element),
      ...pillNodes(key, rect.height, x, '{player.country.text}', style.size, style.weight),
    ],
  };
}

/** The nodes of `element` (not a panel), and the variables they read; `key` is unique to the element in its pack. */
export function elementParts(element: CardElement, key: string): ElementParts {
  switch (element.type) {
    case 'text':
      return textParts(element, key);
    case 'avatar': {
      const { width, height } = element.rect;
      return {
        vars: {},
        nodes: [
          ...(width === height ? [] : [sizing(key, element)]),
          ...avatarNodes(key, width, height),
        ],
      };
    }
    case 'country':
      return countryParts(element, key);
    case 'statGrid': {
      const { vars, nodes } = gridParts(element, key);
      return { vars, nodes: [sizing(key, element), ...nodes] };
    }
    case 'playCountGraph':
      return chartParts(element, key);
    case 'modBadges':
      return modBadgeParts(element, key);
    case 'difficultyBars':
      return barsParts(element, key);
    case 'panel':
      throw new RangeError('A panel is not drawn as an element');
  }
}
