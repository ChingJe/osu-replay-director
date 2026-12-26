/**
 * The options the application's own styles gained since 0.1.0, written into what an older
 * version stored, and the defaults they have changed. A look stored before an option existed drew
 * the value its absence meant then, not always a new look's (the style's default). A stored
 * project, layout preset or export job is completed with that value as it is read, whatever its
 * format (a look is always stored whole, so one that lacks an option was stored before it existed).
 *
 * - A leaderboard stored before it could rank by pp ranked by score (a new one ranks by pp), and
 *   before it could dim the other rows it drew them as they were (a new one dims them).
 * - No look was a gem before `gemFacets`, a card could only fade out before `exit`, and a results
 *   card stored before 0.2.0 has no credit line.
 * - The Classic, Compact and Cards leaderboards, the Broadcast bar and the beatmap card did not
 *   write the mods before they could (`showMods`); a country was a code before `countryAs`.
 * - The Arc leaderboard once dimmed the other rows by a look of its own (`otherRowsLook`), offered
 *   only to leaderboards that had it: it is gone, and such a one dims them as a new one does.
 */

import { acceptsValue } from '../styles/option-schema.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import { keptKeyOf } from '../styles/kept-options.ts';
import { BOARD_SCORES_FROM_KEY, WEBSITE_SCORES } from '../widgets/board-query.ts';
import { OTHER_ROWS_KEY } from '../widgets/leaderboard-other-rows.ts';
import { isPlainObject } from '../field-checks.ts';
import { stepScenes, stepThumbnail, stepTracks } from './stored-owners.ts';
import type { LookStep } from './stored-owners.ts';

const GEM_FACETS_KEY = 'gemFacets';

/** The key of the option that says whether a country is drawn as its flag or written as its code. */
const COUNTRY_AS_KEY = 'countryAs';
const COUNTRY_AS_CODE = 'code';
const COUNTRY_STYLE_TYPES: readonly string[] = ['playerInfo', 'playerCard', 'thumbnail'];

/** The key of the option that says how a card leaves. */
const EXIT_KEY = 'exit';
const EXIT_FADE = 'fade';

/** The options of which a project notes that one of its looks was stored before them. */
const NOTED_KEYS = [GEM_FACETS_KEY, COUNTRY_AS_KEY, EXIT_KEY] as const;

/** Under it, a project keeps the value its looks stored before `option` existed hold of it. */
export const predatesKey = (option: string) => `predates:${option}` as const;

/** The key of the option that writes the mods in the styles that did not always write them. */
const SHOW_MODS_KEY = 'showMods';

/** What an element stored without an `order` ranked by. */
export const MISSING_LEADERBOARD_ORDER = 'score';

/** The value that leaves the other rows as they are: what a leaderboard stored without `Other rows` drew. */
const OTHER_ROWS_UNDIMMED = 100;

/** The key of the option the Arc leaderboard had for the way it dimmed the other rows. */
const OTHER_ROWS_LOOK_KEY = 'otherRowsLook';

/** The keys of a leaderboard's source, its own and the one kept for another version of its style. */
const SOURCE_KEYS = [BOARD_SCORES_FROM_KEY, keptKeyOf(BOARD_SCORES_FROM_KEY)!];
/** What 0.3.0 stored on every leaderboard of the website, chosen or not: read as nobody's choice. */
const UNCHOSEN_WEBSITE = 'website';

/** A leaderboard's stored `options` without the source nobody chose; the same value if none. */
export function withoutUnchosenSource<T>(
  options: Readonly<Record<string, T>>,
): Readonly<Record<string, T>> {
  if (!SOURCE_KEYS.some((key) => options[key] === UNCHOSEN_WEBSITE)) return options;
  return Object.fromEntries(
    Object.entries(options).filter(
      ([key, value]) => value !== UNCHOSEN_WEBSITE || !SOURCE_KEYS.includes(key),
    ),
  );
}

/** Defaults that have changed: what a project's record of its changes still counts from. */
const FORMER_DEFAULTS: Readonly<Record<string, Readonly<Record<string, OptionValue>>>> = {
  'builtin:health.riso': { danger: '#2f5bea' },
  'builtin:strainGraph.riso': { speed: '#2f5bea' },
};

/**
 * A project's `options` of `style` as they are compared with a layout preset's (`preset`): a
 * former default meets today's, unless the preset holds that former one itself.
 */
export function withPresentDefaults(
  style: Pick<StyleDefinition, 'id' | 'options'>,
  options: Readonly<Record<string, unknown>>,
  preset: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const former = FORMER_DEFAULTS[style.id];
  if (former === undefined) return options;
  return Object.fromEntries(
    Object.entries(options).map(([key, value]) => [
      key,
      former[key] === value && preset[key] !== value
        ? style.options.find((spec) => spec.key === key)!.default
        : value,
    ]),
  );
}

/** What a look of `style` had for the options it lacked, and for those whose default changed. */
export function addedValues(
  style: Pick<StyleDefinition, 'id' | 'type'>,
): Readonly<Record<string, OptionValue>> {
  if (!style.id.startsWith('builtin:')) return {};
  if (style.type === 'leaderboard') {
    return {
      order: MISSING_LEADERBOARD_ORDER,
      [OTHER_ROWS_KEY]: OTHER_ROWS_UNDIMMED,
      [SHOW_MODS_KEY]: false,
      [GEM_FACETS_KEY]: false,
    };
  }
  // The results and player cards always drew their mods: a look stored without the option is read as on.
  if (style.type === 'mapInfo') return { [SHOW_MODS_KEY]: false };
  if (style.type === 'beatmapCard') return { [SHOW_MODS_KEY]: false, [EXIT_KEY]: EXIT_FADE };
  if (style.type === 'results') {
    return { credit: false, [GEM_FACETS_KEY]: false, [EXIT_KEY]: EXIT_FADE };
  }
  if (style.type === 'pp') return { [GEM_FACETS_KEY]: false };
  if (style.type === 'playerCard') {
    return { [COUNTRY_AS_KEY]: COUNTRY_AS_CODE, [EXIT_KEY]: EXIT_FADE };
  }
  if (COUNTRY_STYLE_TYPES.includes(style.type)) return { [COUNTRY_AS_KEY]: COUNTRY_AS_CODE };
  return FORMER_DEFAULTS[style.id] ?? {};
}

/**
 * What a `layout.json` means by saying nothing of an option of the built-in style `styleId`,
 * where that is not the style's default: the file holds only what differs, so one written before
 * the option existed says nothing of it.
 */
export function unsaidInLayout(styleId: string): Readonly<Record<string, OptionValue>> {
  return styleId.startsWith('builtin:')
    ? { [GEM_FACETS_KEY]: false, [COUNTRY_AS_KEY]: COUNTRY_AS_CODE, [EXIT_KEY]: EXIT_FADE }
    : {};
}

/**
 * The step that completes a look with the options its style gained since it was stored, for the
 * styles of `styles`: an option the look lacks, or holds a value the option does not take, gets
 * the value the look had before the option existed. A style `styles` does not have is left as it
 * is.
 */
export function addedOptionsStep(styles: StyleRegistry): LookStep {
  return ({ type, styleId, options: stored }) => {
    const options = type === 'leaderboard' ? withoutUnchosenSource(stored) : stored;
    const style = styles.get(styleId);
    if (style === undefined) return options;
    let next: Record<string, unknown> | null = null;
    for (const [key, value] of Object.entries(addedValues(style))) {
      const spec = style.options.find((entry) => entry.key === key);
      if (spec === undefined) continue;
      if (Object.hasOwn(options, key) && acceptsValue(spec, options[key])) continue;
      next ??= { ...options };
      next[key] = value;
    }
    if (style.type === 'leaderboard' && Object.hasOwn(options, OTHER_ROWS_LOOK_KEY)) {
      next ??= { ...options };
      delete next[OTHER_ROWS_LOOK_KEY];
    }
    return next ?? options;
  };
}

/**
 * `step`, and the note a project then keeps with what it was made with: the options one of its
 * looks was stored before, so that drawing as it did then is not told as a change of the layout
 * preset it was made with.
 */
export function notingEarlierLooks(step: LookStep): {
  step: LookStep;
  noted: (project: Record<string, unknown>) => Record<string, unknown>;
} {
  const earlier: Record<string, string> = {};
  return {
    step: (look) => {
      const options = step(look);
      for (const key of NOTED_KEYS) {
        if (Object.hasOwn(options, key) && !Object.hasOwn(look.options, key)) {
          earlier[predatesKey(key)] = String(options[key]);
        }
      }
      return options;
    },
    noted: (project) => {
      if (Object.keys(earlier).length === 0) return project;
      const made = isPlainObject(project.madeChanges) ? project.madeChanges : {};
      return { ...project, madeChanges: { ...made, ...earlier } };
    },
  };
}

/**
 * `holder` with `key` set to `value`, or the very object when `value` is the one it has (a part
 * no step changes is left alone, so that nothing is rewritten for it).
 */
function replaced<T extends Record<string, unknown>>(holder: T, key: string, value: unknown): T {
  return holder[key] === value ? holder : { ...holder, [key]: value };
}

/**
 * The stored video tracks `video` with every look completed (`addedOptionsStep`): for what a
 * file of the current format stores, which holds every look whole, so that a look that lacks an
 * option was stored before the option existed. The very value when nothing changes.
 */
function tracksWithAddedOptions(video: unknown, styles: StyleRegistry): unknown {
  return stepTracks(video, addedOptionsStep(styles));
}

/**
 * The same for the tracks of an export job, which names the source of every leaderboard: one of
 * 0.3.0 or before lists the website's scores where it says so and where it says nothing.
 */
export function jobTracksWithAddedOptions(video: unknown, styles: StyleRegistry): unknown {
  const named = stepTracks(video, ({ type, options }) => {
    const from = options[BOARD_SCORES_FROM_KEY];
    return type === 'leaderboard' && (from === undefined || from === UNCHOSEN_WEBSITE)
      ? { ...options, [BOARD_SCORES_FROM_KEY]: WEBSITE_SCORES }
      : options;
  });
  return tracksWithAddedOptions(named, styles);
}

/**
 * The stored project `stored` with the looks of its clips, its `scenes` and its thumbnail
 * completed the same way; the very value when nothing changes, and a value that is not shaped
 * like a project as it is.
 */
export function projectWithAddedOptions(stored: unknown, styles: StyleRegistry): unknown {
  if (!isPlainObject(stored)) return stored;
  const { step, noted } = notingEarlierLooks(addedOptionsStep(styles));
  let next: Record<string, unknown> = stored;
  if (isPlainObject(stored.timeline)) {
    next = replaced(
      next,
      'timeline',
      replaced(stored.timeline, 'video', stepTracks(stored.timeline.video, step)),
    );
  }
  if ('scenes' in stored) next = replaced(next, 'scenes', stepScenes(stored.scenes, step));
  if ('thumbnail' in stored)
    next = replaced(next, 'thumbnail', stepThumbnail(stored.thumbnail, step));
  return noted(next);
}

/** The parts of a stored layout preset (`parts`) completed the same way; the very value when nothing changes. */
export function layoutPresetPartsWithAddedOptions(
  parts: Record<string, unknown>,
  styles: StyleRegistry,
): Record<string, unknown> {
  const step = addedOptionsStep(styles);
  let next = parts;
  if (isPlainObject(parts.tracks)) {
    next = replaced(
      next,
      'tracks',
      replaced(parts.tracks, 'video', stepTracks(parts.tracks.video, step)),
    );
  }
  if ('scenes' in parts) next = replaced(next, 'scenes', stepScenes(parts.scenes, step));
  if ('thumb' in parts) next = replaced(next, 'thumb', stepThumbnail(parts.thumb, step));
  return next;
}
