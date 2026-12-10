/** What the studio needs to put the playhead back where it was, once the preview is made. */
export interface ResumeHost {
  /** Whether the studio is still open. */
  isOpen(): boolean;
  /** Whether the preview is made and takes commands. */
  isReady(): boolean;
  /** Whether the playhead was moved by someone since the studio opened. */
  moved(): boolean;
  seek(ms: number): void;
  play(): void;
  /** Puts back the view (zoom, scroll, tabs): after the playhead, since placing it may scroll the lanes. */
  restoreView(): void;
  /** Calls `callback` before the next frame. */
  later(callback: () => void): void;
}

/** How many frames to wait for the preview before giving up (10 s at 60 fps). */
const MAX_TRIES = 600;

/**
 * Puts the playhead back at video `time` and plays on when `playing`, once the preview is made (a
 * studio made again after the playback loaded with another look). A move of the playhead made
 * meanwhile (a click on the ruler, a frame key) is the last thing the user did, so it cancels the
 * restore: the playhead stays where that move put it.
 */
export function resumeWhenReady(host: ResumeHost, time: number, playing: boolean): void {
  let tries = 0;
  const place = (): void => {
    if (!host.isOpen()) return;
    if (!host.isReady() && tries++ < MAX_TRIES) {
      host.later(place);
      return;
    }
    if (!host.moved()) {
      host.seek(time);
      if (playing) host.play();
    }
    host.restoreView();
  };
  place();
}
