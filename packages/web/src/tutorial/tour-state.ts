// What a tutorial keeps of itself: in the page's storage, which goes with the window, while the
// page loads again for a new practice; and in the user's settings once it was left.
import { STORED_FORMAT_VERSION, isPlainObject } from '@ord/core';
import type { TutorialProgress } from '../prefs/tutorial-prefs.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { StudioLayoutPrefs } from '../prefs/studio-layout-prefs.ts';
import type { PlaybackPlace, ProjectCopy } from '../play/playback-types.ts';
import type { LibraryPlace } from '../shell/screen/library-types.ts';
import type { Tour } from './tour.ts';

export type Place =
  | { readonly screen: 'library'; readonly library: LibraryPlace }
  | {
      readonly screen: 'playback';
      readonly playback: PlaybackPlace;
      /** Of a tutorial that opens in the studio. */
      readonly studio?: StudioCopy;
    };

/** What a new practice has to be given for the studio to be as it was. */
export interface StudioCopy extends ProjectCopy {
  /** The version of the project file's form. */
  readonly format: number;
  readonly panels: StudioLayoutPrefs;
}

/** How things were when a step began: a new practice opened so is that moment again. */
export interface StepStart {
  readonly step: string;
  /** Null: the library as a practice opens it. */
  readonly place: Place | null;
  /** The layout preset chosen so far: new projects start from it, so the new practice's has it. */
  readonly layout: SelectedLayoutPreset | null;
}

export interface TourState {
  readonly tour: string;
  /** The steps begun, in order; the last is the one shown. */
  readonly starts: readonly StepStart[];
  readonly finished?: true;
  /** The list of the tutorials opens once it is left. */
  readonly showList?: true;
}

const KEY = 'ord.tutorial';

export function keepTour(state: TourState): void {
  sessionStorage.setItem(KEY, JSON.stringify(state));
}

export function keptTour(): TourState | null {
  const text = sessionStorage.getItem(KEY);
  if (text === null) return null;
  try {
    return JSON.parse(text) as TourState;
  } catch {
    return null;
  }
}

export function forgetTour(): void {
  sessionStorage.removeItem(KEY);
}

function isPlace(value: unknown): value is Place | null {
  if (value === null) return true;
  if (!isPlainObject(value)) return false;
  if (value.screen === 'library') return isPlainObject(value.library);
  const { playback } = value;
  return (
    value.screen === 'playback' &&
    isPlainObject(playback) &&
    [playback.setId, playback.filename, playback.title, playback.beatmapMd5].every(
      (text) => typeof text === 'string',
    )
  );
}

function isStart(value: unknown): value is StepStart {
  if (!isPlainObject(value) || !isPlace(value.place)) return false;
  return value.layout === null || isPlainObject(value.layout);
}

/** The steps begun up to the last one a new practice can open at. */
export function openable(tour: Tour, starts: readonly StepStart[]): readonly StepStart[] {
  const needsHistory = new Set(tour.steps.filter((step) => step.needsHistory).map(({ id }) => id));
  const last = starts.findLastIndex(({ step }) => !needsHistory.has(step));
  return starts.slice(0, last + 1);
}

/** The most the step kept with its project takes, as JSON text in UTF-8: the settings have little room. */
const MAX_KEPT_BYTES = 64 * 1024;

const fits = (text: string): boolean => new TextEncoder().encode(text).length <= MAX_KEPT_BYTES;

/**
 * What the settings keep of `starts`; null when that is too large. Of a tutorial in the studio it is
 * the step stopped at alone, with its project, as one text: the settings' file is indented, which
 * makes a project take almost four times the room.
 */
export function toKeep(tour: Tour, starts: readonly StepStart[]): readonly unknown[] | null {
  if (tour.opens === 'library') return starts;
  const last = openable(tour, starts)
    .slice(-1)
    .map((start) => JSON.stringify(start));
  return last.every(fits) ? last : null;
}

function parseKept(text: unknown): unknown {
  if (typeof text !== 'string' || !fits(text)) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function hasStudio({ place }: StepStart): boolean {
  const studio: unknown = place?.screen === 'playback' ? place.studio : undefined;
  return (
    isPlainObject(studio) &&
    studio.format === STORED_FORMAT_VERSION &&
    isPlainObject(studio.meta) &&
    isPlainObject(studio.project)
  );
}

/** The steps of `tour` begun when it was stopped; none when it was not, or `progress` is not of this `tour`. */
export function stoppedAt(
  tour: Tour,
  progress: TutorialProgress | undefined,
): readonly StepStart[] {
  if (progress === undefined || progress === 'done') return [];
  const inStudio = tour.opens !== 'library';
  const kept = inStudio ? progress.starts.map(parseKept) : progress.starts;
  const starts = kept.filter(isStart);
  const steps = new Set(tour.steps.map(({ id }) => id));
  const whole =
    starts.length === kept.length &&
    starts.every((one) => steps.has(one.step) && (!inStudio || hasStudio(one)));
  return whole ? starts : [];
}
