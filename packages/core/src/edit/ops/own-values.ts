/** The edits of the values a clip shows in place of the data's (its player and its beatmap values). */

import { copyData, firstProblem } from '../../field-checks.ts';
import type { BoardOwner } from '../../scenes/stored-options.ts';
import type { StyleRegistry } from '../../styles/registry.ts';
import type { ElementClip, SceneClip } from '../edit-timeline.ts';
import { comparesPlays } from '../plays.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { shapeOf } from '../frame-shape.ts';
import { styledOwnerOf } from '../styled-owner.ts';

export type OwnValuesClip = ElementClip | SceneClip;

type ValuesKey = 'player' | 'secondPlayer' | 'beatmap';

/** One set of values: where a clip stores it and what its fields are. */
export interface OwnValuesKind<F extends string> {
  /** The clip's key. */
  readonly key: ValuesKey;
  /** What the refusals call the set. */
  readonly name: string;
  readonly fields: readonly F[];
  /** What each field is called in the history's labels and the refusals. */
  readonly labels: Readonly<Record<F, string>>;
  /** Keys stored beside a field, which a fill writes and a reset takes away with it. */
  readonly marks?: Readonly<Partial<Record<F, string>>>;
  /** Throws `Invalid` unless its argument is a set of values that may be stored. */
  readonly check: (value: unknown, path: string) => void;
  readonly shownBy: (styles: StyleRegistry, owner: BoardOwner) => readonly F[];
}

function ownClip(draft: Draft, kind: { readonly name: string }, id: string): OwnValuesClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element' && clip.kind !== 'scene') {
    refuse(`${clipName(clip)} shows no ${kind.name}`);
  }
  return clip;
}

function subject(clips: readonly OwnValuesClip[]): string {
  return clips.length === 1 ? clipName(clips[0]!) : `${clips.length} clips`;
}

const valuesOf = (clip: OwnValuesClip, key: ValuesKey): Record<string, unknown> => ({
  ...copyData((clip as unknown as Record<string, object | undefined>)[key] ?? {}),
});

function store(clip: OwnValuesClip, key: ValuesKey, values: Record<string, unknown>): void {
  const target = clip as unknown as Record<string, unknown>;
  if (Object.keys(values).length === 0) delete target[key];
  else target[key] = values;
}

function fieldsOf<F extends string>(
  draft: Draft,
  kind: OwnValuesKind<F>,
  clip: OwnValuesClip,
): readonly F[] {
  if (kind.key === 'secondPlayer' && !comparesPlays(clip)) return [];
  return kind.shownBy(draft.ctx.styles, styledOwnerOf(clip, shapeOf(draft.tl)));
}

/** What is stored for `field`: its value, and its mark when it has one. */
function keysOf<F extends string>(kind: OwnValuesKind<F>, field: F): string[] {
  const mark = kind.marks?.[field];
  return mark === undefined ? [field] : [field, mark];
}

/**
 * Sets `field` of each clip in `values` to the value given for it, on the clips whose style shows
 * it. Refuses when none does, or a value is not one the field takes. Gives what was changed, in
 * words.
 */
export function setOwnValues<F extends string>(
  draft: Draft,
  kind: OwnValuesKind<F>,
  field: F,
  values: ReadonlyMap<string, unknown>,
): string {
  if (!kind.fields.includes(field)) refuse(`There is no ${kind.name} value ${field}`);
  for (const value of new Set(values.values())) {
    if (value === undefined) continue;
    const problem = firstProblem(() => kind.check({ [field]: value }, field));
    if (problem !== null) refuse(`Not a valid value: ${problem}`);
  }
  const clips = listed(draft, [...values.keys()]).map((id) => ownClip(draft, kind, id));
  const shown = clips.filter((clip) => fieldsOf(draft, kind, clip).includes(field));
  if (shown.length === 0) refuse(`${subject(clips)} does not show a ${kind.labels[field]}`);
  for (const clip of shown) {
    touch(draft, clip.id);
    const next = valuesOf(clip, kind.key);
    const value = values.get(clip.id);
    if (value === undefined) delete next[field];
    else next[field] = copyData(value);
    store(clip, kind.key, next);
  }
  return subject(shown);
}

/**
 * On each of `ids`, makes the fields of `fields` that its style shows those of `values`; a field
 * `values` has not goes back to the data's. Refuses when no clip shows any of them, or `values` may
 * not be stored. Gives what was changed, in words.
 */
export function replaceOwnValues<F extends string>(
  draft: Draft,
  kind: OwnValuesKind<F>,
  ids: readonly string[],
  fields: readonly F[],
  values: Readonly<Record<string, unknown>>,
): string {
  const problem = firstProblem(() => kind.check(values, kind.key));
  if (problem !== null) refuse(`Not a valid value: ${problem}`);
  const clips = listed(draft, [...ids]).map((id) => ownClip(draft, kind, id));
  const changed = clips.filter((clip) => {
    const shown = fieldsOf(draft, kind, clip).filter((field) => fields.includes(field));
    if (shown.length === 0) return false;
    touch(draft, clip.id);
    const next = valuesOf(clip, kind.key);
    for (const key of shown.flatMap((field) => keysOf(kind, field))) {
      if (values[key] === undefined) delete next[key];
      else next[key] = copyData(values[key]);
    }
    store(clip, kind.key, next);
    return true;
  });
  if (changed.length === 0) refuse(`${subject(clips)} shows no ${kind.name}`);
  return subject(changed);
}

/** Puts `fields` back to the data's on `ids`; refuses when none has a value there. Gives what was changed, in words. */
export function resetOwnValues<F extends string>(
  draft: Draft,
  kind: OwnValuesKind<F>,
  ids: readonly string[],
  fields: readonly F[],
): string {
  const clips = listed(draft, [...ids]).map((id) => ownClip(draft, kind, id));
  const keys = fields.flatMap((field) => keysOf(kind, field));
  const own = clips.filter((clip) => {
    const values = valuesOf(clip, kind.key);
    return keys.some((key) => Object.hasOwn(values, key));
  });
  if (own.length === 0) refuse(`${subject(clips)} has no ${kind.name} value of its own`);
  for (const clip of own) {
    touch(draft, clip.id);
    const kept = valuesOf(clip, kind.key);
    for (const key of keys) delete kept[key];
    store(clip, kind.key, kept);
  }
  return subject(own);
}
