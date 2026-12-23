/** Which view of a video each clip on the screen has (`VideoView`). */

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
    for (const place of places) {
      if (seats.has(place.clip)) continue;
      seat(place, companion(place) ?? this.leftNearest(place.time, taken) ?? this.make());
    }
    this.seats = seats;
    const gone = [...this.views.keys()].filter((view) => !taken.has(view));
    if (taken.size === 0) gone.shift();
    for (const view of gone) this.views.delete(view);
    return gone;
  }

  private leftNearest(time: number, taken: ReadonlySet<VideoView>): VideoView | undefined {
    let best: VideoView | undefined;
    let distance = Infinity;
    for (const [view, at] of this.views) {
      if (taken.has(view) || Math.abs(at - time) >= distance) continue;
      best = view;
      distance = Math.abs(at - time);
    }
    return best;
  }
}
