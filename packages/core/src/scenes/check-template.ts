/**
 * The strict check of a scene template carried by an export job or a style profile: exactly the
 * fields of `SceneTemplate`, each in range, or the first wrong field's path (`field-checks.ts`).
 */

import {
  boolean,
  fail,
  hexColour,
  list,
  number,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import { FAILURE_STYLES } from '../export/program.ts';
import { checkLayoutRect } from '../layout/check-layout.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { checkOptionShape, checkOptionValues } from '../styles/option-schema.ts';
import { STYLE_ID, styleIdType } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { SCENE_ELEMENT_TYPES, SCENE_FIELDS } from './scene-data.ts';

/** A template's id. */
export const TEMPLATE_ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;
/** Most elements of a template, and most fields of a statistics grid. */
export const SCENE_TEMPLATE_LIMITS = Object.freeze({
  elements: 200,
  gridFields: 32,
  text: 2000,
  name: 80,
  /** Longest delay, length or entrance of anything in a scene, ms. */
  ms: 60_000,
});

const MOTION_EFFECTS = ['fade', 'rise', 'scale', 'slide'] as const;
const WEIGHTS = [400, 500, 600, 700, 800] as const;
const TEXT_COLOURS = ['text', 'muted', 'accent', 'judgement', 'stars'] as const;
const ALIGNS = ['left', 'center', 'right'] as const;
const FONTS = ['display', 'body', 'mono'] as const;
const REQUIREMENTS = ['online', 'offline', 'pp', 'failed', 'passed'] as const;

function checkElement(value: unknown, path: string): string {
  const limits = SCENE_TEMPLATE_LIMITS;
  const fields = object(
    value,
    path,
    ['id', 'type', 'rect', 'style', 'enter', 'requires'],
    ['text', 'fields'],
  );
  const id = pattern(fields.id, `${path}.id`, TEMPLATE_ID, 'an element id');
  oneOf(fields.type, `${path}.type`, SCENE_ELEMENT_TYPES);
  checkLayoutRect(fields.rect, `${path}.rect`);
  if (Object.hasOwn(fields, 'text')) text(fields.text, `${path}.text`, limits.text, 0);
  if (Object.hasOwn(fields, 'fields')) {
    const grid = list(fields.fields, `${path}.fields`, limits.gridFields);
    for (const [index, entry] of grid.entries()) {
      const at = `${path}.fields[${index}]`;
      const cell = object(entry, at, ['label', 'field']);
      text(cell.label, `${at}.label`, limits.name, 0);
      oneOf(cell.field, `${at}.field`, SCENE_FIELDS);
    }
  }
  const style = object(fields.style, `${path}.style`, [
    'size',
    'weight',
    'colour',
    'align',
    'font',
  ]);
  number(style.size, `${path}.style.size`, 1, 1000);
  oneOf(style.weight, `${path}.style.weight`, WEIGHTS);
  oneOf(style.colour, `${path}.style.colour`, TEXT_COLOURS);
  oneOf(style.align, `${path}.style.align`, ALIGNS);
  oneOf(style.font, `${path}.style.font`, FONTS);
  const enter = object(
    fields.enter,
    `${path}.enter`,
    ['delayMs', 'durationMs', 'effect'],
    ['countUp'],
  );
  number(enter.delayMs, `${path}.enter.delayMs`, 0, limits.ms);
  number(enter.durationMs, `${path}.enter.durationMs`, 0, limits.ms);
  oneOf(enter.effect, `${path}.enter.effect`, MOTION_EFFECTS);
  if (Object.hasOwn(enter, 'countUp')) boolean(enter.countUp, `${path}.enter.countUp`);
  const requires = list(fields.requires, `${path}.requires`, REQUIREMENTS.length);
  for (const [index, requirement] of requires.entries()) {
    oneOf(requirement, `${path}.requires[${index}]`, REQUIREMENTS);
  }
  if (new Set(requires).size !== requires.length)
    fail(`${path}.requires`, 'different requirements');
  return id;
}

/** Throws `Invalid` at the first field of `value` that is not a valid `SceneTemplate`. */
export function checkSceneTemplate(value: unknown, path: string): void {
  const limits = SCENE_TEMPLATE_LIMITS;
  const fields = object(
    value,
    path,
    ['id', 'kind', 'name', 'background', 'inMs', 'outMs', 'idealMs', 'elements'],
    ['failureStyle'],
  );
  pattern(fields.id, `${path}.id`, TEMPLATE_ID, 'a template id');
  oneOf(fields.kind, `${path}.kind`, SCENE_KINDS);
  if (Object.hasOwn(fields, 'failureStyle')) {
    oneOf(fields.failureStyle, `${path}.failureStyle`, FAILURE_STYLES);
  }
  text(fields.name, `${path}.name`, limits.name);
  const background = object(fields.background, `${path}.background`, [
    'kind',
    'blur',
    'dim',
    'colour',
  ]);
  oneOf(background.kind, `${path}.background.kind`, ['beatmap', 'solid']);
  number(background.blur, `${path}.background.blur`, 0, 100);
  number(background.dim, `${path}.background.dim`, 0, 1);
  hexColour(background.colour, `${path}.background.colour`);
  number(fields.inMs, `${path}.inMs`, 0, limits.ms);
  number(fields.outMs, `${path}.outMs`, 0, limits.ms);
  number(fields.idealMs, `${path}.idealMs`, 1, limits.ms);
  const elements = list(fields.elements, `${path}.elements`, limits.elements);
  const ids = new Set<string>();
  for (const [index, element] of elements.entries()) {
    const at = `${path}.elements[${index}]`;
    const id = checkElement(element, at);
    if (ids.has(id)) fail(`${at}.id`, 'different from the other elements');
    ids.add(id);
  }
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid scene of every kind
 * (`Record<SceneKind, SceneLook>`): each a style of its scene, its option values and a template
 * of its kind. With `registry` the scenes are resolved (an export job's): each style is one the
 * registry has and its options are valid; without, they are stored (a style profile's): a style
 * need only be of the id form and name the scene, and options only be plain values.
 */
export function checkSceneLooks(
  value: unknown,
  path: string,
  registry: StyleRegistry | null,
): void {
  const scenes = object(value, path, SCENE_KINDS);
  for (const kind of SCENE_KINDS) {
    const at = `${path}.${kind}`;
    const scene = object(scenes[kind], at, ['styleId', 'options', 'template']);
    const styleId = pattern(scene.styleId, `${at}.styleId`, STYLE_ID, 'a style id');
    if (registry === null) {
      if (styleIdType(styleId) !== kind) fail(`${at}.styleId`, `a style of the ${kind} scene`);
      checkOptionShape(scene.options, `${at}.options`);
    } else {
      const style = registry.get(styleId);
      if (style?.type !== kind) fail(`${at}.styleId`, `a style of the ${kind} scene`);
      checkOptionValues(style.options, scene.options, `${at}.options`);
    }
    checkSceneTemplate(scene.template, `${at}.template`);
    if ((scene.template as { kind: unknown }).kind !== kind) fail(`${at}.template.kind`, kind);
  }
}
