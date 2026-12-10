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
  /** The restore ended (done, or given up because the studio closed). */
  finished(): void;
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
    if (!host.isOpen()) {
      host.finished();
      return;
    }
    if (!host.isReady() && tries++ < MAX_TRIES) {
      host.later(place);
      return;
    }
    if (!host.moved()) {
      host.seek(time);
      if (playing) host.play();
    }
    host.finished();
  };
  place();
}

/** What putting the view back needs of the studio. */
export interface ViewHost {
  isOpen(): boolean;
  /** Puts the view back; false when the lanes have no width yet (nothing was changed). */
  apply(): boolean;
  /** Calls `callback` before the next frame. */
  later(callback: () => void): void;
  /** The view is back, or will not be (the studio closed, or the lanes never got a width). */
  finished(): void;
}

/**
 * Puts the view back as soon as the lanes have a width, trying again on the next frame until
 * they do (at most {@link MAX_TRIES} frames). It does not wait for the preview: the sooner it is
 * back, the less of what the user does meanwhile it can overwrite.
 */
export function restoreViewWhenLaidOut(host: ViewHost): void {
  let tries = 0;
  const place = (): void => {
    if (!host.isOpen() || host.apply() || tries++ >= MAX_TRIES) {
      host.finished();
      return;
    }
    host.later(place);
  };
  place();
}
