/**
 * The summary a group row draws on its lane: one thin bar for each member track's clip, in a
 * band of its own, so the row reads as a container of tracks and not as a clip.
 */

/** A member track as the summary sees it. */
export interface SummaryMember {
  /** Whether the track is hidden or muted: its bars are faded. */
  off: boolean;
  clips: readonly {
    /** The clip's colour class (as `tl-clip--<kind>`). */
    kind: string;
    /** Video ms. */
    start: number;
    end: number;
    disabled: boolean;
  }[];
}

/** A bar: pixels in the frame, and the band as a share of the frame's height. */
export interface SummaryBar {
  kind: string;
  /** px from the frame's left edge. */
  left: number;
  /** px, at least 1. */
  width: number;
  /** % of the frame's inner height. */
  top: number;
  height: number;
  faded: boolean;
}

/**
 * The bars of `members`: every member takes the same band (an empty one leaves its band blank, so
 * the others keep their place), stacked in the tracks' order; `x` maps a video time to px and
 * `frameLeft` is where the frame starts.
 */
export function summaryBars(
  members: readonly SummaryMember[],
  x: (ms: number) => number,
  frameLeft: number,
): SummaryBar[] {
  const bars: SummaryBar[] = [];
  const band = 100 / Math.max(1, members.length);
  members.forEach((member, index) => {
    for (const clip of member.clips) {
      bars.push({
        kind: clip.kind,
        left: x(clip.start) - frameLeft,
        width: Math.max(1, x(clip.end) - x(clip.start)),
        top: index * band,
        height: band,
        faded: member.off || clip.disabled,
      });
    }
  });
  return bars;
}
