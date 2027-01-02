// What a tutorial keeps while the page loads again for a new practice: in the page's storage,
// which goes with the window.
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { PlaybackPlace } from '../play/playback-types.ts';
import type { LibraryPlace } from '../shell/screen/library-types.ts';

export type Place =
  | { readonly screen: 'library'; readonly library: LibraryPlace }
  | { readonly screen: 'playback'; readonly playback: PlaybackPlace };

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
