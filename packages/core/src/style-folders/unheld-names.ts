/**
 * The words that say what a look folder cannot hold of a layout preset: short phrases that name
 * the elements, cards and parts as the studio does (never an id, never a quoted part), so that a
 * list of them reads as one sentence (`unheldSentence`).
 */

import type { SceneKind } from '../scene-kinds.ts';
import { ELEMENT_TYPE_INFO, isElementType } from '../styles/element-types.ts';

/** The name of the element type `type` in the studio (`Song progress`); the type itself when none is known. */
export function elementName(type: string): string {
  return isElementType(type) ? ELEMENT_TYPE_INFO[type].name : type;
}

const SCENE_NAMES: Readonly<Record<SceneKind, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
};

/** The name of the card `kind` in the studio. */
export function sceneName(kind: SceneKind): string {
  return SCENE_NAMES[kind];
}

/** The names of the parts of a layout preset a folder has no place for, in the order they are listed. */
const PART_NAMES: Readonly<Record<string, string>> = {
  timeline: 'timeline settings',
  skin: 'skin',
  cursor: 'cursor',
  export: 'export settings',
  youtube: 'YouTube texts',
  theme: 'theme',
};

/** `Score, Accuracy and 3 more`: up to three names in full, else the first two and how many more. */
export function nameList(names: readonly string[]): string {
  const unique = [...new Set(names)];
  const join = (list: readonly string[]): string =>
    list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
  if (unique.length <= 3) return join(unique);
  return `${unique.slice(0, 2).join(', ')} and ${unique.length - 2} more`;
}

/** `the skin, cursor, export settings and YouTube texts`. */
export function partsPhrase(parts: readonly string[]): string {
  const names = parts.map((part) => PART_NAMES[part] ?? part);
  const text = nameList(names);
  return parts[0] === 'skin' || parts[0] === 'cursor' || parts[0] === 'theme'
    ? `the ${text}`
    : text;
}

/** `a second Song progress`, `2 more Score`: the extra elements of one name, then the next name. */
export function extrasPhrase(extras: ReadonlyMap<string, number>): string {
  const phrases = [...extras].map(([name, count]) =>
    count === 1 ? `a second ${name}` : `${count} more ${name}`,
  );
  return nameList(phrases);
}

/** What a list of phrases of what is not held says as one sentence; empty when there is none. */
export function unheldSentence(lines: readonly string[]): string {
  return lines.length === 0 ? '' : `Not kept in the folder: ${lines.join('; ')}.`;
}
