/**
 * What the built-in cards are described by: a list of elements placed on a 1920 × 1080 card,
 * each with the data it needs, the switch that shows it and how it enters. `cardPack` turns
 * such a description into a style pack, so that every card is made the same way: the shared
 * parts (the plate, the tiles, the text, the entrance, the closing up of a card around what has
 * no data) live in this folder, and a card only says where its elements are. The description is
 * the generator's own source format, as the tokens are of the sets of the HUD: what is built from
 * it is a style pack like any other, and the card's elements stay in the generator, which a new
 * kind of element extends with one more case.
 */

/** A rectangle in the pixels of a 1920 × 1080 frame. */
export interface CardRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How an element enters: fading, rising from below, growing, or sliding in from the side. */
export type CardEffect = 'fade' | 'rise' | 'scale' | 'slide';

/** An element appears after `delay` ms of the card's time, over `duration` ms. */
export interface CardMotion {
  readonly delay: number;
  readonly duration: number;
  readonly effect: CardEffect;
  /** Numbers count up from 0 while the element appears. */
  readonly countUp?: boolean;
}

/** What an element needs of the play: see `requirementTest`. */
export type CardRequirement = 'online' | 'offline' | 'pp' | 'failed' | 'passed' | 'strains';

/**
 * The colours of a card's text: the theme's, the accent parameter, or (`stars`) the text colour
 * that stands on the star rating's colour.
 */
export type CardColour = 'text' | 'muted' | 'accent' | 'stars';

/** The text a text-like element is drawn in; the size is in pixels of the 1920 × 1080 frame. */
export interface CardTextStyle {
  readonly size: number;
  readonly weight: 400 | 500 | 600 | 700 | 800;
  readonly colour: CardColour;
  readonly align: 'left' | 'center' | 'right';
  /** The theme's font of this role. */
  readonly font: 'display' | 'body' | 'numbers';
}

/** The kinds of element a card can have. */
export type CardElementType =
  | 'text'
  | 'panel'
  | 'avatar'
  | 'country'
  | 'statGrid'
  | 'playCountGraph'
  | 'modBadges'
  | 'difficultyBars';

export interface CardElement {
  /** Unique within the card; names the element's node in the pack. */
  readonly id: string;
  readonly type: CardElementType;
  readonly rect: CardRect;
  readonly style: CardTextStyle;
  readonly enter: CardMotion;
  /** The element is left out when any of these is not met. */
  readonly requires: readonly CardRequirement[];
  /** `text` elements: the text, its `{field}` placeholders being the scene's fields. */
  readonly text?: string;
  /** `statGrid` elements: the fields shown as value over label, the label being the caption. */
  readonly fields?: readonly { readonly label: string; readonly field: string }[];
  /** The key of the boolean parameter of the pack that shows or hides the element. */
  readonly option?: string;
  /**
   * A `text` element that takes its rectangle even when it draws no characters (its field is an
   * empty text): a card closes up around what is drawn, and a text that is there but empty still
   * holds its place.
   */
  readonly reserves?: boolean;
}

/** What a card's background clip starts with (see the pack's `scene.background`). */
export interface CardBackground {
  readonly blur: number;
  readonly dim: number;
  readonly colour: string;
}

/** How long an element takes to appear, unless it says otherwise. */
export const APPEAR_MS = 480;

const BODY: CardTextStyle = {
  size: 22,
  weight: 400,
  colour: 'muted',
  align: 'left',
  font: 'body',
};

export interface ElementOptions {
  readonly text?: string;
  readonly fields?: CardElement['fields'];
  readonly style?: Partial<CardTextStyle>;
  readonly enter: CardMotion;
  readonly requires?: readonly CardRequirement[];
  readonly option?: string;
  readonly reserves?: boolean;
}

/** An element with its text style (muted body text unless it says otherwise). */
export function element(
  id: string,
  type: CardElementType,
  rect: CardRect,
  options: ElementOptions,
): CardElement {
  if (options.reserves === true && type !== 'text') {
    throw new RangeError(`Only a text can reserve its rectangle: ${id} is a ${type}`);
  }
  return {
    id,
    type,
    rect,
    style: { ...BODY, ...options.style },
    enter: options.enter,
    requires: options.requires ?? [],
    ...(options.text === undefined ? {} : { text: options.text }),
    ...(options.fields === undefined ? {} : { fields: options.fields }),
    ...(options.option === undefined ? {} : { option: options.option }),
    ...(options.reserves === true ? { reserves: true } : {}),
  };
}

export function motion(
  effect: CardEffect,
  delay: number,
  extra: { readonly duration?: number; readonly countUp?: boolean } = {},
): CardMotion {
  return {
    delay,
    duration: extra.duration ?? APPEAR_MS,
    effect,
    ...(extra.countUp === undefined ? {} : { countUp: extra.countUp }),
  };
}

export function rect(x: number, y: number, width: number, height: number): CardRect {
  return { x, y, width, height };
}
