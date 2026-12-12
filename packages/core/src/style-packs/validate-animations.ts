/**
 * Checks the `animations` of a node: which keyframe set each one runs, what starts it (an event
 * or a `while` condition), its duration, delay, easing and iterations. The events that start a
 * keyframe set are recorded for `validate-keyframes.ts`.
 */

import { isPlainObject } from '../field-checks.ts';
import { EVENTS, isSceneType } from './catalogue.ts';
import { EASING_CALLS, EASING_NAMES } from './catalogue-functions.ts';
import type { ExprScope } from './check-scope.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import type { PackContext } from './pack-context.ts';
import { checkValue } from './properties.ts';

/** Checks a node's `animations` and records which events start which keyframes. */
export function checkAnimations(
  context: PackContext,
  animations: unknown,
  path: string,
  scope: ExprScope,
  trimmable: boolean,
): void {
  if (!Array.isArray(animations) || animations.length > STYLE_PACK_LIMITS.animationsPerNode) {
    context.report(
      path,
      `must be a list of at most ${STYLE_PACK_LIMITS.animationsPerNode} animations`,
    );
    return;
  }
  animations.forEach((animation: unknown, index) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(animation)) {
      context.report(at, 'must be an object');
      return;
    }
    const known = ['keyframes', 'on', 'while', 'duration', 'delay', 'easing', 'iterations'];
    for (const key of Object.keys(animation)) {
      if (!known.includes(key)) context.report(`${at}.${key}`, 'is not an animation property');
    }
    const name = animation.keyframes;
    if (typeof name !== 'string' || !context.keyframeNames.has(name)) {
      context.report(`${at}.keyframes`, `"${String(name)}" is not a keyframe set of the pack`);
    }
    if (typeof name === 'string' && !trimmable && !context.untrimmedBy.has(name)) {
      context.untrimmedBy.set(name, path);
    }
    const trigger = typeof name === 'string' ? triggersOf(context, name) : null;
    checkTrigger(context, animation, at, scope, trigger);
    checkValue(context, `${at}.duration`, animation.duration, 'number', scope);
    if (!Object.hasOwn(animation, 'duration')) context.report(`${at}.duration`, 'is required');
    if (Object.hasOwn(animation, 'delay'))
      checkValue(context, `${at}.delay`, animation.delay, 'number', scope);
    if (Object.hasOwn(animation, 'easing')) checkEasing(context, animation.easing, `${at}.easing`);
    const iterations = animation.iterations;
    if (
      iterations !== undefined &&
      iterations !== 'infinite' &&
      !(typeof iterations === 'number' && Number.isInteger(iterations) && iterations >= 1)
    ) {
      context.report(`${at}.iterations`, 'must be a whole number from 1, or "infinite"');
    }
  });
}

function triggersOf(
  context: PackContext,
  name: string,
): { events: Set<string>; usedByWhile: boolean } {
  let triggers = context.keyframeTriggers.get(name);
  if (triggers === undefined) {
    triggers = { events: new Set(), usedByWhile: false };
    context.keyframeTriggers.set(name, triggers);
  }
  return triggers;
}

function checkTrigger(
  context: PackContext,
  animation: Record<string, unknown>,
  at: string,
  scope: ExprScope,
  trigger: { events: Set<string>; usedByWhile: boolean } | null,
): void {
  const hasOn = Object.hasOwn(animation, 'on');
  if (hasOn === Object.hasOwn(animation, 'while')) {
    context.report(at, 'needs exactly one of on and while');
    return;
  }
  if (hasOn) {
    const event = animation.on;
    const info = typeof event === 'string' ? EVENTS[event] : undefined;
    if (typeof event !== 'string' || info === undefined) {
      context.report(
        `${at}.on`,
        `"${String(event)}" is not an event (${Object.keys(EVENTS).join(', ')})`,
      );
      return;
    }
    if (info.scenes === true && !isSceneType(context.elementType)) {
      context.report(`${at}.on`, `${event} only happens in scenes`);
      return;
    }
    if (info.scenes !== true && isSceneType(context.elementType)) {
      context.report(`${at}.on`, `"${event}" is an event of the play, not of a scene`);
      return;
    }
    context.usage.events.add(event);
    if (info.need !== undefined) context.usage.needs.add(info.need);
    trigger?.events.add(event);
    return;
  }
  if (trigger !== null) trigger.usedByWhile = true;
  checkValue(context, `${at}.while`, animation.while, 'boolean', scope);
}

export function checkEasing(context: PackContext, easing: unknown, path: string): void {
  if (typeof easing !== 'string') {
    context.report(path, 'must be an easing');
    return;
  }
  if ((EASING_NAMES as readonly string[]).includes(easing)) return;
  if (EASING_CALLS.some((call) => easing.startsWith(`${call}(`))) {
    context.expression(path, easing, context.scope({ paramsOnly: true }));
    return;
  }
  context.report(
    path,
    `must be ${EASING_NAMES.join(', ')}, cubic-bezier(a, b, c, d), steps(n) or a back curve with an overshoot such as out-back(1.5)`,
  );
}
