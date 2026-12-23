/** Which view of a video each clip on the screen has (`VideoView`). */

import { CATCH_UP_MS } from './video-view.ts';
import type { VideoView } from './video-view.ts';

/** A clip on the screen, at `time` ms of the file. */
export interface ClipPlace {
  readonly clip: string;
  readonly loop: boolean;
  readonly time: number;
}

interface Seat extends ClipPlace {
  readonly view: VideoView;
}

/** File times nearer than this are the same place, ms. */
const SAME_PLACE_MS = 1;

const samePlace = (a: ClipPlace, b: ClipPlace): boolean =>
  a.loop === b.loop && Math.abs(a.time - b.time) < SAME_PLACE_MS;

export class ClipViews {
  private seats = new Map<string, Seat>();
  /** The views there are, with the file time each was at last, ms; never none. */
  private readonly views = new Map<VideoView, number>();
  private readonly make: () => VideoView;

  constructor(make: () => VideoView) {
    this.make = make;
    this.views.set(make(), 0);
  }

  get all(): Iterable<VideoView> {
    return this.views.keys();
  }

  get count(): number {
    return this.views.size;
  }

  /** The view of `clip`; the first one for a clip no picture said it shows. */
  of(clip: string): VideoView {
    return this.seats.get(clip)?.view ?? this.views.keys().next().value!;
  }

  /**
   * Gives each clip of the next picture its view and returns those no longer needed. A clip keeps
   * the one it has; clips that go through the file together share one; a new clip takes over the
   * view of one that has left the screen, so that a cut goes on from where the decoder is.
   */
  place(places: readonly ClipPlace[]): VideoView[] {
    const before = this.seats;
    const seats = new Map<string, Seat>();
    const taken = new Set<VideoView>();
    const seat = (place: ClipPlace, view: VideoView): void => {
      seats.set(place.clip, { ...place, view });
      taken.add(view);
      this.views.set(view, place.time);
    };
    const companion = (place: ClipPlace): VideoView | undefined => {
      const was = before.get(place.clip);
      for (const other of seats.values()) {
        if (!samePlace(place, other)) continue;
        // Two that only pass each other keep their own.
        const otherWas = before.get(other.clip);
        if (was === undefined || (otherWas !== undefined && samePlace(was, otherWas)))
          return other.view;
      }
      return undefined;
    };
    for (const place of places) {
      const own = before.get(place.clip)?.view;
      if (own === undefined || seats.has(place.clip)) continue;
      seat(place, companion(place) ?? (taken.has(own) ? own.split() : own));
    }
    const starting = places.filter((place) => !seats.has(place.clip));
    while (starting.length > 0) {
      const joined = starting.find((place) => companion(place) !== undefined);
      const next = joined === undefined ? this.nearest(starting, taken) : null;
      const place = joined ?? next?.place ?? starting[0]!;
      starting.splice(starting.indexOf(place), 1);
      if (!seats.has(place.clip)) seat(place, companion(place) ?? next?.view ?? this.make());
    }
    this.seats = seats;
    const gone = [...this.views.keys()].filter((view) => !taken.has(view));
    if (taken.size === 0) gone.shift();
    for (const view of gone) this.views.delete(view);
    return gone;
  }

  /**
   * Of `starting` and the views not taken, the two nearest in the file; before any others, those
   * where the clip goes on from the view.
   */
  private nearest(
    starting: readonly ClipPlace[],
    taken: ReadonlySet<VideoView>,
  ): { place: ClipPlace; view: VideoView } | null {
    let best: { place: ClipPlace; view: VideoView; goesOn: boolean; distance: number } | null =
      null;
    for (const [view, at] of this.views) {
      if (taken.has(view)) continue;
      for (const place of starting) {
        const distance = Math.abs(place.time - at);
        const goesOn = place.time > at && distance <= CATCH_UP_MS;
        const better =
          best === null || (goesOn === best.goesOn ? distance < best.distance : goesOn);
        if (better) best = { place, view, goesOn, distance };
      }
    }
    return best;
  }
}
