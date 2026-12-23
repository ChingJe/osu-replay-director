/**
 * The mods a card clip leaves out of what its style reads of the play (`hiddenMods`): the fixed
 * list a person can hide, how a stored list is read, and the mods of a play with those taken out.
 * Best scores and leaderboards are other plays' mods and are never touched.
 */

import { fail, list, text } from '../field-checks.ts';
import { inWrittenOrder, modAcronyms } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';

/**
 * The mods that can be hidden, in the order a clip stores them. `NM` is the label of a play
 * without mods and hides like a mod; each acronym is its own entry (hiding `DT` leaves `NC`).
 */
export const HIDEABLE_MODS = [
  'NM',
  'EZ',
  'NF',
  'HT',
  'HR',
  'SD',
  'PF',
  'DT',
  'NC',
  'HD',
  'FL',
  'SO',
] as const;

export type HideableMod = (typeof HIDEABLE_MODS)[number];

/** Most entries a stored list may have before it is refused as not a list of mods. */
const MOST_STORED = 64;
/** Longest text an entry of a stored list may have. */
const LONGEST_ENTRY = 32;

/**
 * The list a clip stores, read: the entries of `value` that are among {@link HIDEABLE_MODS}, once
 * each, in their order. Anything else is dropped (a list written by another version may hold
 * more); a value that is not a list reads as none.
 */
export function hiddenModsOf(value: unknown): HideableMod[] {
  if (!Array.isArray(value)) return [];
  return HIDEABLE_MODS.filter((mod) => value.includes(mod));
}

/** Throws `Invalid` unless `value` is a list of texts: which of them are mods is for {@link hiddenModsOf} to say. */
export function checkHiddenMods(value: unknown, path: string): void {
  const entries = list(value, path, MOST_STORED);
  for (const [at, entry] of entries.entries()) {
    if (typeof entry !== 'string') fail(`${path}[${at}]`, 'a text');
    text(entry, `${path}[${at}]`, LONGEST_ENTRY);
  }
}

/**
 * `current` with `mods` hidden (`hidden`) or shown again: the stored list (in order, only the
 * mods that can be hidden), or `undefined` when none is left hidden, which a clip stores as no
 * field at all.
 */
export function withHiddenMods(
  current: unknown,
  mods: readonly string[],
  hidden: boolean,
): HideableMod[] | undefined {
  const now = new Set<string>(hiddenModsOf(current));
  for (const mod of mods) {
    if (hidden) now.add(mod);
    else now.delete(mod);
  }
  const next = hiddenModsOf([...now]);
  return next.length === 0 ? undefined : next;
}

/** The acronym a label writes: `DT(1.3x)` is `DT`. */
function acronymOf(label: string): string {
  const rate = label.indexOf('(');
  return (rate < 0 ? label : label.slice(0, rate)).toUpperCase();
}

/** What a card clip reads of the mods of a play. */
export interface ShownMods {
  /** The labels `play.mods` writes, as `modAcronyms` makes them (`NM` for none) without the hidden ones. */
  readonly labels: string[];
  /** The mods behind `play.modList`, without the hidden ones. */
  readonly mods: AppliedMod[];
}

/**
 * The mods of a play as a clip that hides `hidden` reads them. A play without mods is the one
 * label `NM` (hideable like any); a play whose mods are all hidden has no label: nothing is
 * drawn, not `NM`.
 */
export function shownMods(mods: readonly AppliedMod[], hidden: readonly string[]): ShownMods {
  const gone = new Set(hiddenModsOf(hidden));
  return {
    labels: modAcronyms(mods).filter((label) => !gone.has(acronymOf(label) as HideableMod)),
    mods: inWrittenOrder(mods, (mod) => mod.acronym).filter(
      (mod) => !gone.has(mod.acronym.toUpperCase() as HideableMod),
    ),
  };
}
