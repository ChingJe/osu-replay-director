/**
 * The studio's preview as a transport: play, pause, move, loop and edit, with the sound as the
 * master clock and the picture following it. While it plays, each animation frame reads where the
 * sound is and draws the frame of the video that time falls in; when the computer is behind, the
 * frames in between are not drawn (the clock does not wait for the picture, and the sound never
 * stops for it). A paused preview shows the frame at its position.
 *
 * It knows nothing of the audio API or the renderer (`PreviewSound`, `PreviewMixing` and
 * `PreviewPicture` are what it uses of them), so the tests run it with fakes on a clock they move.
 */

import type { PreviewSound } from './preview-audio.ts';
import type { MixLoop } from './preview-mix.ts';

/** How the picture is drawn. */
export interface DrawHow {
  /**
   * `follow`: the frame comes after the one drawn last, or is the same drawn again, with the
   * frames between skipped; the playbacks go on from where they were. `restart`: the playhead
   * moved; the frames the playbacks have been running over are gone through first, so that
   * the frame is the video's own; `quick` goes through only a few, which is sooner and may differ
   * a little from the video's frame.
   */
  readonly jump: 'follow' | 'restart';
  readonly quick: boolean;
  /** Whether to wait for the frames of pictures and videos to be decoded (a still frame does; a playing video does not). */
  readonly wait: boolean;
  /**
   * Whether the frame is drawn exactly as the export draws it (its size, its motion blur): a
   * still frame that has stood still. False is the quick picture the preview plays with.
   */
  readonly full: boolean;
  /** A draw of a moved-to frame stops when this says the caller has moved on. */
  readonly abandon: () => boolean;
  /** Hears how far an exact draw is, 0–1, while it goes through the frames before the one asked for. */
  readonly progress: (fraction: number) => void;
}

/** What the transport draws frames with. */
export interface PreviewPicture {
  /** Draws frame `index` of the video; rejects with an error named `Abandoned` when `how.abandon` says so. */
  draw(index: number, how: DrawHow): Promise<DrawOutcome | undefined>;
}

/**
 * `approximate`: a frame asked for exactly was drawn the quick way (the exact picture could not
 * be made), so it is not the video's frame and is not drawn again until something changes.
 * `exact`: a frame asked for quickly came out as the video's own (the playbacks were exactly at
 * the frame before it, and the quick picture is the exact one), so it is not drawn again.
 */
export type DrawOutcome = 'approximate' | 'exact';

/** What the transport asks of the mix. */
export interface PreviewMixing {
  /** Mixes from video `ms` on, for the sound to join as `mode` says. */
  begin(ms: number, mode: 'seek' | 'splice', loop: MixLoop | null): Promise<void>;
}

export interface TransportConfig {
  readonly picture: PreviewPicture;
  readonly mixing: PreviewMixing;
  /** The sound; null when there is none (no audio device): the picture then runs on the real clock. */
  readonly sound: PreviewSound | null;
  /**
   * Whether the gain the sound is played with is known (the loudness normalisation's). Playing
   * waits for it, so that the sound does not come out as it is and drop when the gain arrives;
   * without it the gain is always known.
   */
  gainKnown?(): boolean;
  /** Real time, ms. */
  now(): number;
  /** The video's length now, ms. */
  duration(): number;
  /** The project's frame length now, ms. */
  frameMs(): number;
  /** The position, the state or what is on show changed: the page shows it. */
  changed(): void;
  /** A frame could not be drawn (not one the caller moved on from). */
  drawFailed(): void;
  /** The sound could not be mixed: the transport goes on without it, on the real clock. */
  soundFailed(error: unknown): void;
}

/**
 * How long a moved-to frame has to stand before it is drawn exactly, ms, when the moves come one
 * after the other (a drag over the time ruler): each move would abandon the exact draw under way.
 */
export const SETTLE_MS = 250;
/**
 * How long a move has to be after the one before it, ms, to be a jump on its own (a click, a
 * marker, a key) and not a step of a drag: the frame it lands on is drawn exactly at once.
 */
export const SCRUB_GAP_MS = 500;
/** How long after an edit the sound is mixed again, ms. */
export const REPLAN_MS = 150;
/** How far ahead of the clock the mix of an edit takes over, ms: the mix and its message must be there before the sound is. */
export const SPLICE_LEAD_MS = 300;
/** Frames further ahead than this many seconds are a move, not a skip. */
const FOLLOW_SECONDS = 2;
/** How long dropped frames are counted for the readout, ms. */
const DROP_WINDOW_MS = 1000;
/** How long an exact frame takes before the readout says how far it is, ms: a short one is not worth a word. */
export const PROGRESS_SHOW_MS = 400;

/** The index of the frame shown at video time `ms`: its frame, the last one at the end. */
export function frameIndexAt(ms: number, frameMs: number, duration: number): number {
  const last = Math.max(0, Math.ceil(duration / frameMs - 1e-9) - 1);
  return Math.max(0, Math.min(last, Math.floor(ms / frameMs + 1e-6)));
}

/** What is on the picture. */
interface Drawn {
  readonly index: number;
  /** The `seeks` count when it was drawn: a later move makes it stale. */
  readonly seeks: number;
  /** The `redraws` count when it was drawn. */
  readonly redraws: number;
  /** Whether it is exactly the video's frame. */
  readonly exact: boolean;
  /** Whether it was asked for exactly but could only be drawn the quick way (not asked for again). */
  readonly approximate?: boolean;
  /** How it was drawn: going on from the frame before, or starting over. */
  readonly jump: 'follow' | 'restart';
  /** Whether it was drawn as the export draws it (`DrawHow.full`). */
  readonly full: boolean;
}

export class PreviewTransport {
  private readonly config: TransportConfig;
  private position = 0;
  private isPlaying = false;
  /** Play was asked for, but the sound waits for its gain: nothing moves and nothing sounds yet. */
  private holding = false;
  private loop: MixLoop | null = null;
  /** The clock of a transport with no sound, and what it counts from. */
  private wall: { from: number; at: number } | null = null;
  /** The last time the sound's clock gave, ms. */
  private lastClock = 0;
  private drawn: Drawn | null = null;
  private busy = false;
  /** The mixings told to begin so far: only the last one's failure loses the sound. */
  private begins = 0;
  private seeks = 0;
  private redraws = 0;
  /** When the picture or the position last changed (for the exact draw of a still frame). */
  private changedAt = 0;
  /** How long the frame on show stands before it is drawn exactly: none after a jump on its own. */
  private settleMs = SETTLE_MS;
  /** When the position was last moved. */
  private movedAt = Number.NEGATIVE_INFINITY;
  private replanAt: number | null = null;
  /** The sound could not be mixed: the clock is the real one until the next play. */
  private soundLost = false;
  private drops: { at: number; count: number }[] = [];
  /** The exact draw being made, when it started and how far it is. */
  private exactDraw: { readonly since: number; fraction: number } | null = null;
  private disposed = false;

  constructor(config: TransportConfig) {
    this.config = config;
    this.changedAt = config.now();
  }

  /** Whether play was asked for (and not paused since), even while the sound waits for its gain. */
  get playing(): boolean {
    return this.isPlaying;
  }

  /** Whether play waits for the sound's loudness gain to be known. */
  get waitingForGain(): boolean {
    return this.holding;
  }

  /** Whether the preview moves on: it plays, and is not held. */
  private get running(): boolean {
    return this.isPlaying && !this.holding;
  }

  /** Where the preview is, video ms: the sound's clock while it plays. */
  get time(): number {
    return this.isPlaying ? this.lastClock : this.position;
  }

  /** The frame on the picture; -1 before any. */
  get frame(): number {
    return this.drawn?.index ?? -1;
  }

  /**
   * Whether the picture is exactly the video's frame at the position: it is paused and drawn in
   * full. A move or a change of what the picture shows (`invalidate`) makes it not so at once, to
   * the frame on show too: it is drawn again, quickly first, on the next tick, and until then the
   * picture on show is about to go.
   */
  get exact(): boolean {
    return (
      !this.running &&
      !this.busy &&
      this.drawn?.exact === true &&
      this.drawn.seeks === this.seeks &&
      this.drawn.redraws === this.redraws &&
      this.drawn.index === this.targetIndex()
    );
  }

  /** Frames not drawn in the last second because the computer was behind. */
  get dropped(): number {
    const from = this.config.now() - DROP_WINDOW_MS;
    return this.drops
      .filter((entry) => entry.at >= from)
      .reduce((sum, entry) => sum + entry.count, 0);
  }

  /**
   * How far the exact frame being drawn is, from 0 to 1; null when none is being drawn, or it has
   * not taken long enough yet to be worth saying.
   */
  get exactProgress(): number | null {
    const draw = this.exactDraw;
    if (draw === null || this.config.now() - draw.since < PROGRESS_SHOW_MS) return null;
    return draw.fraction;
  }

  /** The loop, or null: the sound turns at its end from the next mix on. */
  setLoop(loop: MixLoop | null): void {
    const same = loop?.in === this.loop?.in && loop?.out === this.loop?.out;
    this.loop = loop;
    if (!same) this.edited();
  }

  /** The time line, the volumes or the files changed what sounds: the sound is mixed again soon. */
  edited(): void {
    if (this.running) this.replanAt = this.config.now() + REPLAN_MS;
  }

  /** What the picture shows changed (the layout, a file): the frame is drawn again. */
  invalidate(): void {
    this.redraws++;
    this.changedAt = this.config.now();
    this.settleMs = SETTLE_MS;
  }

  /** Plays from the position (from the start when it is at the end). */
  play(): void {
    if (this.isPlaying || this.disposed) return;
    const duration = this.config.duration();
    if (!(duration > 0)) return;
    if (this.position >= duration - this.config.frameMs()) {
      this.position = 0;
      this.seeks++;
    }
    this.isPlaying = true;
    this.soundLost = false;
    this.lastClock = this.position;
    if (this.config.sound !== null && this.config.gainKnown?.() === false) {
      // Nothing sounds, and the clock stays, until the gain is known (`tick` goes on then).
      this.holding = true;
      this.config.changed();
      return;
    }
    this.startSound();
    this.config.changed();
  }

  private startSound(): void {
    // What the sound holds is from where the playhead was when it was paused (it may have been moved since).
    this.config.sound?.discard();
    this.startMixing();
    this.config.sound?.setPlaying(true);
  }

  private startMixing(): void {
    this.wall = { from: this.position, at: this.config.now() };
    this.begin(this.position, 'seek');
  }

  /** Tells the mix to begin; a failure leaves the video playing without sound, on the real clock. */
  private begin(ms: number, mode: 'seek' | 'splice'): void {
    const mine = ++this.begins;
    this.config.mixing.begin(ms, mode, this.loop).catch((error: unknown) => {
      // A mixing given up for a newer one failing says nothing of the newer one.
      if (mine !== this.begins || this.soundLost || this.disposed) return;
      this.soundLost = true;
      this.wall = { from: this.lastClock, at: this.config.now() };
      this.config.sound?.setPlaying(false);
      this.config.soundFailed(error);
    });
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.position = this.lastClock;
    this.isPlaying = false;
    this.holding = false;
    this.replanAt = null;
    this.config.sound?.setPlaying(false);
    this.changedAt = this.config.now();
    this.settleMs = SETTLE_MS;
    this.config.changed();
  }

  /** Moves the preview to video `ms` (playing or not). */
  seek(ms: number): void {
    this.position = Math.max(0, Math.min(this.config.duration(), ms));
    this.lastClock = this.position;
    // The next frame after the exact one on show is drawn by going on (the playbacks do not start over).
    const drawn = this.drawn;
    const next =
      !this.running &&
      !this.busy &&
      drawn?.exact === true &&
      drawn.seeks === this.seeks &&
      this.targetIndex() === drawn.index + 1;
    if (!next) this.seeks++;
    const now = this.config.now();
    this.settleMs = now - this.movedAt >= SCRUB_GAP_MS ? 0 : SETTLE_MS;
    this.movedAt = now;
    this.changedAt = now;
    if (this.running) this.moveSound();
    this.config.changed();
  }

  /**
   * The sound is taken to the position while it plays. What it held is from before the move: it
   * is cleared at once, and the clock stays at the position until the sound mixed from there is
   * the one playing, however long that takes (a report of the old sound must not move it).
   */
  private moveSound(): void {
    const duration = this.config.duration();
    if (this.position >= duration - 1e-6) {
      // Moved to the very end, loop or not: there is nothing to mix, and a seek that no mixing
      // answers would keep the clock waiting for a sound that never begins.
      this.isPlaying = false;
      this.replanAt = null;
      this.config.sound?.discard();
      this.config.sound?.setPlaying(false);
      return;
    }
    // An edit's mixing that was due is of the place before the move; the new mixing is of the project now.
    this.replanAt = null;
    this.config.sound?.discard();
    this.startMixing();
  }

  /** The sound's clock, ms; null while it has not reached the position (after a move). */
  private clockTime(): number | null {
    const { sound } = this.config;
    if (sound !== null && !this.soundLost) return sound.videoMs();
    const wall = this.wall ?? { from: this.position, at: this.config.now() };
    let time = wall.from + (this.config.now() - wall.at);
    // Without the sound the clock turns the loop itself.
    const loop = this.loop;
    if (loop !== null && time >= loop.out && this.lastClock <= loop.out) {
      this.wall = { from: loop.in, at: this.config.now() };
      time = loop.in;
    }
    return time;
  }

  private targetIndex(): number {
    const ms = this.isPlaying ? this.lastClock : this.position;
    return frameIndexAt(ms, this.config.frameMs(), this.config.duration());
  }

  /**
   * One animation frame: moves the clock, handles the end and the loop's turn, mixes again after
   * an edit, and draws the frame the time is at when it is not the one on show. Never waits for
   * the picture: a draw in progress is left to finish and the next call draws where the time is
   * by then.
   */
  tick(): void {
    if (this.disposed) return;
    if (this.holding && this.config.gainKnown?.() !== false) {
      // The gain is known: the sound starts from where the playhead is now.
      this.holding = false;
      this.lastClock = this.position;
      this.startSound();
      this.config.changed();
    }
    const now = this.config.now();
    const duration = this.config.duration();
    if (this.running) this.advance(now, duration);
    if (this.busy) return;
    const index = this.targetIndex();
    const drawn = this.drawn;
    const frameMs = this.config.frameMs();
    const fps = 1000 / frameMs;
    const moved = drawn === null || drawn.seeks !== this.seeks;
    const redrawn = drawn !== null && drawn.redraws !== this.redraws;
    if (this.running) {
      if (moved || index < drawn.index || index - drawn.index > FOLLOW_SECONDS * fps) {
        this.draw(index, 'restart', true);
      } else if (index !== drawn.index || redrawn) {
        this.draw(index, 'follow', true);
      }
      return;
    }
    if (moved || (index !== drawn.index && !(index === drawn.index + 1 && drawn.exact))) {
      this.draw(index, 'restart', true);
    } else if (index !== drawn.index || redrawn) {
      this.draw(index, 'follow', true);
    } else if (
      !drawn.exact &&
      drawn.approximate !== true &&
      now - this.changedAt >= this.settleMs
    ) {
      this.draw(index, 'restart', false);
    }
  }

  /** Reads the clock while playing, and acts on the end, a loop's turn and a mix due. */
  private advance(now: number, duration: number): void {
    const time = this.clockTime();
    const { sound } = this.config;
    if (time !== null) {
      // The sound turned back to a loop's start: the picture goes there too.
      const turned = time < this.lastClock - this.config.frameMs() * 2;
      if (this.loop !== null && turned) this.seeks++;
      // A late tick lets the extrapolated clock run past a loop's end before the turn is seen:
      // inside the loop, the clock stops at its end.
      const out = this.loop !== null && this.lastClock <= this.loop.out ? this.loop.out : Infinity;
      const next = Math.min(time, duration, out);
      // The sound's clock is an extrapolation from its latest report, so a report can land a few
      // milliseconds behind where the last reading was (after a seek, on some systems). Time does
      // not go back by that much: the clock waits for the sound to catch up, so that the picture
      // never steps back to the frame before. A real turn back (a loop's) is followed.
      this.lastClock = turned || next >= this.lastClock ? next : this.lastClock;
      if (
        this.loop === null &&
        (time >= duration - 1e-6 || (!this.soundLost && sound?.drained === true))
      ) {
        this.position = duration;
        this.isPlaying = false;
        sound?.setPlaying(false);
        this.replanAt = null;
        this.changedAt = now;
        this.config.changed();
        return;
      }
    }
    // While a move of the sound is unanswered (its clock is null) the mixing of the move is on its
    // way and a splice now would begin into the cleared stream, so the clock would jump ahead by
    // the lead; the splice waits for the answer.
    const unanswered = !this.soundLost && sound !== null && time === null;
    if (this.replanAt !== null && now >= this.replanAt && !unanswered) {
      this.replanAt = null;
      const lead = Math.min(duration, this.lastClock + SPLICE_LEAD_MS);
      this.begin(lead, 'splice');
    }
  }

  private draw(index: number, wanted: 'follow' | 'restart', quick: boolean): void {
    const { picture } = this.config;
    const seeks = this.seeks;
    const redraws = this.redraws;
    const before = this.drawn;
    // Going on from an exact frame to the next keeps it exact; the same frame drawn again does not
    // (the playbacks take it in a second time), and nor does one with frames skipped.
    const continues =
      wanted === 'follow' && !this.running && before?.exact === true && index === before.index + 1;
    // What is drawn exactly is drawn as the export draws it; what is played, quickly.
    const full = !this.running && (wanted === 'restart' ? !quick : continues);
    // The playbacks of the other kind of picture are not where this one goes on from.
    const jump = wanted === 'follow' && before?.full !== full ? 'restart' : wanted;
    const exactDraw =
      jump === 'restart' && !quick ? { since: this.config.now(), fraction: 0 } : null;
    this.exactDraw = exactDraw;
    const how: DrawHow = {
      progress: (fraction) => {
        if (exactDraw !== null) exactDraw.fraction = fraction;
      },
      jump,
      quick: jump === 'restart' && wanted === 'follow' ? true : quick,
      full,
      wait: !this.running,
      // A moved-to frame is not finished when the caller has moved on; an exact one gives way to any change.
      abandon: () => this.seeks !== seeks || (!quick && (this.running || this.redraws !== redraws)),
    };
    // Frames the clock passed without drawing them.
    // (Not those a move or a long start took the time of: only frames passed while it went on.)
    const skipped = jump === 'follow' && before?.jump === 'follow' ? index - before.index - 1 : 0;
    if (skipped > 0 && this.running) this.drops.push({ at: this.config.now(), count: skipped });
    this.busy = true;
    const finished = (): void => {
      this.busy = false;
      if (this.exactDraw === exactDraw) this.exactDraw = null;
    };
    picture.draw(index, how).then(
      (outcome) => {
        finished();
        const approximate = outcome === 'approximate';
        const same = outcome === 'exact';
        this.drawn = {
          index,
          seeks,
          redraws,
          exact: same || (!approximate && (jump === 'restart' ? !quick && full : continues)),
          approximate,
          jump,
          full: (full && !approximate) || same,
        };
        this.config.changed();
      },
      (error: unknown) => {
        finished();
        // A draw that ends in failure after the preview was let go is the preview going, not a frame failing.
        if (this.disposed) return;
        if (!(error instanceof Error && error.name === 'Abandoned')) {
          console.error('The preview could not draw the frame:', error);
          this.config.drawFailed();
          // Not drawn again until something changes (else the same error every frame).
          this.drawn = { index, seeks, redraws, exact: true, jump, full };
        }
      },
    );
  }

  dispose(): void {
    this.disposed = true;
    this.config.sound?.setPlaying(false);
  }
}
