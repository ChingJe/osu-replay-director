/**
 * The pieces the built-in scene templates are made of: an element with its text style (muted
 * body text unless it says otherwise), how it enters, and a rectangle of the 1920x1080 frame.
 */

import type {
  SceneElement,
  SceneElementType,
  SceneField,
  SceneMotion,
  SceneRect,
  SceneRequirement,
  SceneTextStyle,
} from './scene-data.ts';

/** How long an element takes to appear, unless it says otherwise. */
const APPEAR_MS = 480;

/** How long a card takes to come in and to go. */
export const CARD_IN_MS = 500;
export const CARD_OUT_MS = 400;

const BODY: SceneTextStyle = {
  size: 22,
  weight: 400,
  colour: 'muted',
  align: 'left',
  font: 'body',
};

function style(overrides: Partial<SceneTextStyle>): SceneTextStyle {
  return { ...BODY, ...overrides };
}

export function motion(
  effect: SceneMotion['effect'],
  delayMs: number,
  extra: Partial<SceneMotion> = {},
): SceneMotion {
  return { delayMs, durationMs: APPEAR_MS, effect, ...extra };
}

interface ElementOptions {
  text?: string;
  fields?: { label: string; field: SceneField }[];
  style?: Partial<SceneTextStyle>;
  enter: SceneMotion;
  requires?: SceneRequirement[];
  /** The switch of the scene's style that shows it (see `SceneElement.option`). */
  option?: string;
  /** For a `strainGraph`: mark where a failed play failed (see `SceneElement.failPoint`). */
  failPoint?: boolean;
  /** For a `strainGraph`: on a tile of its own (see `SceneElement.plate`). */
  plate?: boolean;
}

export function element(
  id: string,
  type: SceneElementType,
  rect: SceneRect,
  options: ElementOptions,
): SceneElement {
  const result: SceneElement = {
    id,
    type,
    rect,
    style: style(options.style ?? {}),
    enter: options.enter,
    requires: options.requires ?? [],
  };
  if (options.text !== undefined) result.text = options.text;
  if (options.fields !== undefined) result.fields = options.fields;
  if (options.option !== undefined) result.option = options.option;
  if (options.failPoint !== undefined) result.failPoint = options.failPoint;
  if (options.plate !== undefined) result.plate = options.plate;
  return result;
}

export function rect(x: number, y: number, width: number, height: number): SceneRect {
  return { x, y, width, height };
}
