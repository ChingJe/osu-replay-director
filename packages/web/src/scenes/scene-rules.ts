/**
 * Which elements of a scene are drawn and what their text says: an element is left out when the
 * data it needs is missing (no API, no pp, a passed play for a failure element, a field without
 * a value), never drawn as an empty box.
 */

import { SCENE_FIELDS, formatTemplate, sceneText } from '@ord/core';
import { strainCurve } from './scene-strain.ts';
import type { SceneData, SceneElement, SceneField, SceneRequirement } from '@ord/core';

const FIELDS: ReadonlySet<string> = new Set(SCENE_FIELDS);

function isSceneField(name: string): name is SceneField {
  return FIELDS.has(name);
}

/** The fewest sections a beatmap's strain needs to be drawn as a curve. */
const MIN_STRAIN_SECTIONS = 2;

/** Whether `data` has what `requirement` asks for. */
function meets(requirement: SceneRequirement, data: SceneData): boolean {
  switch (requirement) {
    case 'online':
      return data.online !== null;
    case 'offline':
      return data.online === null;
    case 'pp':
      return data.play.pp !== null;
    case 'failed':
      return data.play.failed !== null;
    case 'passed':
      return data.play.failed === null;
    case 'strains':
      return strainLength(data) >= MIN_STRAIN_SECTIONS;
    case 'noStrains':
      return strainLength(data) < MIN_STRAIN_SECTIONS;
  }
}

/**
 * Whether a text has any `{field}` placeholder (a heading or label has none), by the shared
 * template syntax: a doubled brace is a literal one, not a placeholder.
 */
export function textHasFields(text: string): boolean {
  let found = false;
  formatTemplate(
    text,
    {},
    {
      purpose: 'scene',
      field: (name) => {
        if (!isSceneField(name)) return undefined;
        found = true;
        return '';
      },
    },
  );
  return found;
}

/**
 * A text with its `{field}` placeholders filled in with `sceneText` (the shared template syntax,
 * `formatTemplate`); null when any of its fields has no value. Anything else in braces (short
 * tokens included, which scenes have no values for) is kept as written.
 */
export function fillSceneText(text: string, data: SceneData): string | null {
  const filled = formatTemplate(
    text,
    {},
    {
      purpose: 'scene',
      field: (name) => (isSceneField(name) ? sceneText(data, name) : undefined),
      keepTokensWithoutValue: true,
    },
  );
  return filled.missingFields.length > 0 ? null : filled.text;
}

/** The fields of a `statGrid` that have values, with their texts. */
export function statGridValues(
  element: Pick<SceneElement, 'fields'>,
  data: SceneData,
): { label: string; value: string }[] {
  const values: { label: string; value: string }[] = [];
  for (const { label, field } of element.fields ?? []) {
    const value = sceneText(data, field);
    if (value !== null) values.push({ label, value });
  }
  return values;
}

/** Whether `data` has what an element of this type draws (besides its requirements). */
function hasData(element: SceneElement, data: SceneData): boolean {
  switch (element.type) {
    case 'text':
      return element.text !== undefined && fillSceneText(element.text, data) !== null;
    case 'statGrid':
      return statGridValues(element, data).length > 0;
    case 'country':
      return (data.player.online?.countryCode ?? null) !== null;
    case 'playCountGraph':
      return (data.player.online?.monthlyPlayCounts.length ?? 0) >= 2;
    case 'strainGraph':
      return strainLength(data) >= MIN_STRAIN_SECTIONS;
    case 'topPlays':
      return (data.online?.topPlays.length ?? 0) > 0;
    case 'leaderboardPlace':
      return (data.online?.leaderboardRank ?? null) !== null;
    case 'progressBar':
      return data.play.failed !== null;
    default:
      return true;
  }
}

/** How many sections the beatmap's strain graph has (0 without one). */
function strainLength(data: SceneData): number {
  const { strains } = data.beatmap;
  return strains === null ? 0 : strainCurve(strains).length;
}

/**
 * Whether an element is drawn for `data`: its requirements are met, the data it shows is there,
 * and the switch of the scene's style it is tied to (if any) is on in `options`. A panel is
 * further left out when nothing it holds is drawn (see `arrangeScene`).
 */
export function elementShown(
  element: SceneElement,
  data: SceneData,
  options: Readonly<Record<string, unknown>> = {},
): boolean {
  return (
    (element.option === undefined || options[element.option] !== false) &&
    element.requires.every((requirement) => meets(requirement, data)) &&
    hasData(element, data)
  );
}

/**
 * A text with every number in it counted up to `progress` (0–1) of its value, written the way
 * the number was: the same decimals, thousands separators if it had them (`#1,284` at half is
 * `#642`, `98.71%` is `49.36%`). Used for numbers that count up while they appear.
 */
export function countUpText(text: string, progress: number): string {
  if (progress >= 1) return text;
  const p = Math.max(0, progress);
  return text.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (number) => {
    const grouped = number.includes(',');
    const decimals = number.includes('.') ? number.length - number.indexOf('.') - 1 : 0;
    const value = Number(number.replaceAll(',', '')) * p;
    const [whole = '0', fraction] = value.toFixed(decimals).split('.');
    const digits = grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole;
    return fraction === undefined ? digits : `${digits}.${fraction}`;
  });
}
