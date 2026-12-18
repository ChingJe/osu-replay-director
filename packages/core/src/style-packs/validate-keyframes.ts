/**
 * Checks the pack's keyframe sets: each is a list of percentages (`"0%"` to `"100%"`) of
 * animatable properties. A value may be an expression and may read `event.<field>`, but only
 * fields that every event starting the set carries.
 */

import { isPlainObject } from '../field-checks.ts';
import { EVENTS, dict } from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
import type { ExprScope } from './check-scope.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import type { PackContext } from './pack-context.ts';
import {
  checkAngle,
  checkLetterSpacing,
  checkRadius,
  checkScale,
  checkStroke,
  checkTranslate,
  checkValue,
} from './properties.ts';

const PERCENT_KEY = /^(?:100|[1-9]?[0-9])%$/;

/** The fields every event of `events` carries (the pack's own list when none starts the set). */
function sharedFields(events: ReadonlySet<string>): Readonly<Record<string, ExprType>> | undefined {
  if (events.size === 0) return undefined;
  let shared: Record<string, ExprType> | undefined;
  for (const event of events) {
    const fields = EVENTS[event]?.fields ?? {};
    shared =
      shared === undefined
        ? { ...fields }
        : Object.fromEntries(
            Object.entries(shared).filter(([name, type]) => fields[name] === type),
          );
  }
  return shared === undefined ? undefined : dict(shared);
}

export function checkKeyframes(context: PackContext, keyframes: unknown): void {
  if (keyframes === undefined) return;
  if (!isPlainObject(keyframes)) return;
  for (const [name, frames] of Object.entries(keyframes)) {
    const path = `keyframes.${name}`;
    if (!isPlainObject(frames)) continue;
    const entries = Object.entries(frames);
    if (entries.length === 0) context.report(path, 'needs at least one keyframe');
    if (entries.length > STYLE_PACK_LIMITS.keyframesPerSet) {
      context.report(path, `has more than ${STYLE_PACK_LIMITS.keyframesPerSet} keyframes`);
    }
    const triggers = context.keyframeTriggers.get(name);
    const scope: ExprScope = context.scope({
      ...(triggers === undefined ? {} : { event: sharedFields(triggers.events) ?? dict({}) }),
    });
    for (const [percent, properties] of entries) {
      const at = `${path}.${percent}`;
      if (!PERCENT_KEY.test(percent)) {
        context.report(at, 'is not a percentage from 0% to 100%');
        continue;
      }
      if (!isPlainObject(properties)) {
        context.report(at, 'must be an object of properties');
        continue;
      }
      for (const [property, value] of Object.entries(properties)) {
        checkKeyframeProperty(
          context,
          `${at}.${property}`,
          property,
          value,
          scope,
          context.untrimmedBy.get(name),
        );
      }
    }
  }
}

function checkKeyframeProperty(
  context: PackContext,
  path: string,
  property: string,
  value: unknown,
  scope: ExprScope,
  untrimmedBy: string | undefined,
): void {
  switch (property) {
    case 'x':
    case 'y':
      checkValue(context, path, value, 'place', scope);
      break;
    case 'width':
    case 'height':
      checkValue(context, path, value, 'size', scope);
      break;
    case 'opacity':
    case 'size':
      checkValue(context, path, value, 'number', scope);
      break;
    case 'trimStart':
    case 'trimEnd':
      checkValue(context, path, value, 'number', scope);
      if (untrimmedBy !== undefined) {
        context.report(
          path,
          `is run by ${untrimmedBy}, which is not an open polygon with a stroke`,
        );
      }
      break;
    case 'rotate':
      checkAngle(context, path, value, scope);
      break;
    case 'scale':
      checkScale(context, path, value, scope);
      break;
    case 'translate':
      checkTranslate(context, path, value, scope);
      break;
    case 'radius':
      checkRadius(context, path, value, scope);
      break;
    case 'letterSpacing':
      checkLetterSpacing(context, path, value, scope);
      break;
    case 'fill':
    case 'tint':
    case 'colour':
      // Only colours are animated, never gradients.
      checkValue(context, path, value, 'colour', scope);
      break;
    case 'stroke':
      checkStroke(context, path, value, scope, 'colourOnly');
      break;
    default:
      context.report(path, `${property} cannot be animated`);
  }
}
