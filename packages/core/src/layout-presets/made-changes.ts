/**
 * What already differed from the layout preset when a project was made, so that only what the user
 * changes afterwards is told: a digest of each item's content, by item; an order as its ids.
 */

import type { GameplayLook } from '../export/job.ts';
import { sameData } from '../same-data.ts';
import { predatesKey } from '../stored-looks/added-options.ts';
import type { SceneKind } from '../scene-kinds.ts';

export type MadeChanges = Readonly<Record<string, string | readonly string[]>>;

type CardItem = 'style' | 'options' | 'theme' | 'icons' | 'hidden' | 'behind';
type RuleItem =
  | 'playerCard'
  | 'beatmapCard'
  | 'results'
  | 'introMusic'
  | 'outroMusic'
  | 'failureTiming'
  | 'cardTransitions'
  | 'gameplayVolume'
  | 'cardMusicVolume'
  | 'musicVolume'
  | 'hitSoundsVolume'
  | 'effectsVolume'
  | 'masterVolume'
  | 'normalizeLoudness'
  | 'targetLoudness';
type ExportItem =
  | 'resolution'
  | 'frameRate'
  | 'quality'
  | 'encoder'
  | 'encoderOptions'
  | 'motionBlur'
  | 'motionBlurOptions'
  | 'fileName';
type ThumbnailItem =
  'style' | 'styleOptions' | 'theme' | 'modIcons' | 'styleHidden' | 'order' | `layer:${string}`;

/** What a key has before the item of the second of two plays. */
type OfSecond = '2:';

// Stored in project files: a key that is renamed or reused makes stored projects say "Modified".
export type MadeKey =
  | `scenes:${SceneKind}:${number}:${CardItem}`
  | `timeline:${'' | OfSecond}${RuleItem}`
  | `tracks:${'playfield' | 'playfield:2' | 'order' | `track:${string}`}`
  | `skin:${'' | OfSecond}${'name' | keyof GameplayLook}`
  | `cursor:${'style' | 'options'}`
  | `export:${ExportItem}`
  | `thumb:${ThumbnailItem}`
  | `youtube:${'title' | 'description'}`
  | ReturnType<typeof predatesKey>;

/** Asked only of an item that differs from the layout preset's; the content is made only if needed. */
export interface MadeMemory {
  /** Whether `content` is what item `key` had when the project was made. */
  has(key: MadeKey, content: () => unknown): boolean;
  /**
   * The order of `key` when the project was made, null when not remembered. A recording keeps
   * `ids`, the order now.
   */
  order(key: MadeKey, ids: readonly string[]): readonly string[] | null;
  /** Whether the project was made before `option` existed, when it held it as `value`. */
  predates(option: string, value: unknown): boolean;
}

/**
 * Whether the order of `now` is a change. The ids of the layout preset's (`preset`) may be in its
 * order or in the one at the making (`then`); the others have only the latter.
 */
export function orderChanged(
  preset: readonly string[],
  now: readonly string[],
  then: readonly string[] | null,
): boolean {
  const held = new Set(preset);
  const present = new Set(now);
  const asPreset = sameData(
    preset.filter((id) => present.has(id)),
    now.filter((id) => held.has(id)),
  );
  if (then === null) return !asPreset;
  const at = new Map(then.map((id, index) => [id, index]));
  const known = now.filter((id) => at.has(id));
  const passed = known.flatMap((id, index) =>
    known
      .slice(index + 1)
      .filter((other) => at.get(id)! > at.get(other)!)
      .map((other) => [id, other]),
  );
  if (passed.some((pair) => pair.some((id) => !held.has(id)))) return true;
  return passed.length > 0 && !asPreset;
}

const MAX_ITEMS = 2000;
const MAX_TEXT = 200;

/** `value` as one text on every computer: keys sorted, numbers to a thousandth. */
function canonical(value: unknown): string {
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000);
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const fields = Object.entries(value)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, field]) => `${JSON.stringify(key)}:${canonical(field)}`);
  return `{${fields.join(',')}}`;
}

/** 32-bit FNV-1a of the UTF-16 code units, in hex. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

// Never change this, `canonical` included: project files keep digests without their content, so
// a stored one cannot be converted. Layers, transforms and transitions are hashed whole: a field
// one of them gains has to be optional, and absent when it has its default.
export function digestOf(content: unknown): string {
  const text = canonical(content);
  return fnv1a(text) + fnv1a(`#${text}`);
}

export function madeMemory(made: MadeChanges | null | undefined): MadeMemory {
  const of = (key: string) => (made && Object.hasOwn(made, key) ? made[key] : undefined);
  return {
    has: (key, content) => {
      // Asked on every redraw of a drag: a project with no record pays for no digest.
      const then = of(key);
      return then !== undefined && then === digestOf(content());
    },
    order: (key) => {
      const then = of(key);
      return Array.isArray(then) ? (then as readonly string[]) : null;
    },
    predates: (option, value) => of(predatesKey(option)) === String(value),
  };
}

/** A memory that has nothing and keeps all it is asked of, in `made`. */
export function recordingMemory(): { memory: MadeMemory; made: MadeChanges } {
  const made: Record<string, string | readonly string[]> = {};
  return {
    made,
    memory: {
      has: (key, content) => {
        made[key] = digestOf(content());
        return false;
      },
      order: (key, ids) => {
        made[key] = [...ids];
        return null;
      },
      predates: () => false,
    },
  };
}

/**
 * The options of a look in the layout preset (`had`) and in the project (`has`), as they are
 * compared: without those the project still holds as one made before they existed did.
 */
export function comparedSinceMade(
  had: Readonly<Record<string, unknown>>,
  has: Readonly<Record<string, unknown>>,
  memory: MadeMemory,
): [Record<string, unknown>, Record<string, unknown>] {
  const left = { ...had };
  const right = { ...has };
  for (const [option, value] of Object.entries(has)) {
    if (!memory.predates(option, value)) continue;
    delete left[option];
    delete right[option];
  }
  return [left, right];
}

const isText = (value: unknown): boolean => typeof value === 'string' && value.length <= MAX_TEXT;

const isItem = ([key, item]: [string, unknown]): boolean =>
  isText(key) &&
  (Array.isArray(item) ? item.length <= MAX_ITEMS && item.every(isText) : isText(item));

/**
 * The made changes stored as `value`, without the items that are not a digest or a list of ids;
 * null when none is left.
 */
export function readMadeChanges(value: unknown): MadeChanges | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_ITEMS) return null;
  const read = entries.filter(isItem);
  return read.length === 0 ? null : (Object.fromEntries(read) as MadeChanges);
}
