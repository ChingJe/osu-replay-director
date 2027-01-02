import { isPlainObject } from '@ord/core';

/** Done, or stopped: `starts` are the steps begun, in the form the tutorials keep them. */
export type TutorialProgress = 'done' | { readonly starts: readonly unknown[] };

export interface TutorialPrefs {
  /** The library offers them until the user has answered; only a first start sets it. */
  readonly offer: boolean;
  /** By the tutorial's id; one that was never done or stopped is not in it. */
  readonly tours: Readonly<Record<string, TutorialProgress>>;
}

export const DEFAULT_TUTORIAL_PREFS: TutorialPrefs = Object.freeze({ offer: false, tours: {} });

function parseProgress(value: unknown): TutorialProgress | null {
  if (value === 'done') return value;
  return isPlainObject(value) && Array.isArray(value.starts) ? { starts: value.starts } : null;
}

export function parseTutorialPrefs(value: unknown): TutorialPrefs {
  if (!isPlainObject(value)) return DEFAULT_TUTORIAL_PREFS;
  const stored = isPlainObject(value.tours) ? Object.entries(value.tours) : [];
  return {
    offer: value.offer === true,
    tours: Object.fromEntries(
      stored.flatMap(([id, one]) => {
        const progress = parseProgress(one);
        return progress === null ? [] : [[id, progress]];
      }),
    ),
  };
}
