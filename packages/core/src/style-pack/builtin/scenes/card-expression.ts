/**
 * Small helpers for writing the expressions of a card's pack: numbers as the expression language
 * reads them, and the few names every card shares (the shadow's distance under text, the pack's
 * accent colour).
 */

import type { CardColour, CardElement, CardRequirement } from './card-spec.ts';

/** A number as an expression reads it: no exponent, a negative one in brackets. */
export function num(value: number): string {
  const text = String(value);
  if (text.includes('e')) throw new RangeError(`${text} cannot be written in an expression`);
  return value < 0 ? `(${text})` : text;
}

/** The name of the variable that holds the distance of the soft shadow under a card's text. */
export const GROW = 'grow';

/**
 * The distance of the soft shadow under a card's text, in pixels: 2 when the theme gives text a
 * shadow, else none. The cards place their text as they always did, with the shadow's distance
 * counted in the text's anchor (see `textNode`).
 */
export const GROW_EXPRESSION = 'theme.shadow > 0 ? 2 : 0';

/** The expression of a text colour. */
export function colourExpression(colour: CardColour): string {
  switch (colour) {
    case 'text':
      return 'theme.text';
    case 'muted':
      return 'theme.muted';
    case 'accent':
      return 'var(--accent)';
    case 'stars':
      return 'beatmap.stars.textColour';
  }
}

/** The test of what an element needs of the play. */
export function requirementTest(requirement: CardRequirement): string {
  switch (requirement) {
    case 'online':
      return 'scene.online';
    case 'offline':
      return 'not scene.online';
    case 'pp':
      return 'play.pp != null';
    case 'failed':
      return 'play.failedAt != null';
    case 'passed':
      return 'play.failedAt == null';
    case 'strains':
      return 'length(beatmap.strainCurve) > 0';
  }
}

/** `{field}` placeholders of a text, by the name of the field. */
export function placeholders(text: string): string[] {
  return [...text.matchAll(/\{([A-Za-z.]+)\}/g)].map((match) => match[1]!);
}

/** The text with each `{field}` replaced by the field's written text (`{field.text}`). */
export function writtenText(text: string): string {
  return text.replace(/\{([A-Za-z.]+)\}/g, '{$1.text}');
}

/** What the data must hold for the element to draw anything: the field texts, the lists. */
function dataTests(element: CardElement): string[] {
  switch (element.type) {
    case 'text':
      return [...new Set(placeholders(element.text ?? ''))].map((field) => `${field}.text != null`);
    case 'statGrid':
      return [
        `(${(element.fields ?? []).map(({ field }) => `${field}.text != null`).join(' or ')})`,
      ];
    case 'country':
      return ['player.country.text != null'];
    case 'playCountGraph':
      return ['length(player.monthlyPlays) >= 2'];
    default:
      return [];
  }
}

/** The expression that is true while the element is drawn, or null when it always is. */
export function shownTest(element: CardElement): string | null {
  const parts = [
    ...(element.option === undefined ? [] : [`var(--${element.option})`]),
    ...element.requires.map(requirementTest),
    ...dataTests(element),
  ];
  return parts.length === 0 ? null : parts.join(' and ');
}
