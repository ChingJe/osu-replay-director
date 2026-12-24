import type { PlaceNotes } from '../file-media.ts';

/** What an operation of the edit gives back, besides the changes it made to the draft. */
export interface Outcome {
  /** The undo step's label. */
  label: string;
  /** What to select afterwards (ids of clips, tracks or groups). */
  select?: string[];
  /** False when the edit is no step of the undo history (only a group's `collapsed` changed). */
  history?: boolean;
  /** What a placing of media did besides adding clips. */
  notes?: PlaceNotes;
  /** A speed change left a clip shorter than asked (a clip or the file's end is in the way). */
  cutShort?: true;
  /** Why a trim of several clips went less far than asked: what the first of them met. */
  stopped?: string;
}
