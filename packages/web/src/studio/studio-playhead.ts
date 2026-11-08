/**
 * The studio's playhead in video time: moving it (a click on the ruler, the frame keys, a card
 * selected) moves the preview, which draws the frame there, and, a moment later, takes the player's
 * playback to the beatmap time of the play under it, so that closing the studio leaves the player
 * where the playhead is; while the preview plays the playhead follows it.
 */

import { timelineEnd } from '@ord/core/edit';
import { frameCard, frameName, playTimeOf } from './frame-name.ts';
import type { PlanSource } from './plan-source.ts';
import type { StudioController } from './studio-config.ts';
import type { StudioScenes } from './studio-scenes.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { Reveal } from './timeline/follow.ts';
import { videoTimeOfBeatmap } from './timeline/playhead.ts';

/** How long after the playhead stops the player's playback follows it, ms (it is brought up to the time by the whole play so far). */
const PLAYER_FOLLOWS_MS = 200;

export interface StudioPlayheadConfig {
  readonly state: StudioState;
  readonly plans: PlanSource;
  scenes(): StudioScenes;
  readonly controller: Pick<StudioController, 'moveSessionTo'>;
  /** The preview, once there is one: moves to a time. */
  preview(): { seek(ms: number): void; readonly time: number; readonly playing: boolean } | null;
  /** Whether the studio is open. */
  active(): boolean;
  /** Draws the playhead on the timeline, and scrolls it into view as `how` asks. */
  setPlayhead(ms: number, how: Reveal): void;
}

export class StudioPlayhead {
  private readonly config: StudioPlayheadConfig;
  /** The playhead, video ms. */
  private videoTime = 0;
  /** Where the playhead was before a selected card took it; null when none did. */
  private before: number | null = null;
  private named: { timeline: unknown; time: number; text: string } | null = null;
  private followTimer: ReturnType<typeof setTimeout> | null = null;
  /** Whether the last frame of the preview was playing: the first one that is starts the following. */
  private wasPlaying = false;
  /** Whether the next scrub move is the press that began it. */
  private pressed = false;
  /** Whether the playhead was moved since the studio opened (see {@link adoptPlayer}). */
  private moved = false;

  constructor(config: StudioPlayheadConfig) {
    this.config = config;
  }

  get time(): number {
    return this.videoTime;
  }

  /** A press on the ruler or a lane begins to place the playhead (see {@link scrubMove}). */
  scrubStart(): void {
    this.pressed = true;
  }

  /**
   * The playhead is placed at `ms` by the press or the drag that follows it. The press is a jump
   * (it resumes the following, which scrolling by hand paused); the moves of a drag after it are
   * not, so that the lanes do not scroll under the pointer.
   */
  scrubMove(ms: number): void {
    const how = this.pressed ? 'jump' : 'drag';
    this.pressed = false;
    this.seek(ms, how);
  }

  /** Moves the playhead to video time `ms` (`how`: a jump, or the drag of the playhead on the ruler). */
  seek(ms: number, how: 'jump' | 'drag' = 'jump'): void {
    // A playhead moved on purpose stays where it was put.
    this.before = null;
    this.moveTo(ms, how);
  }

  private moveTo(ms: number, how: Reveal = 'jump'): void {
    this.moved = true;
    const { state } = this.config;
    this.videoTime = Math.max(0, Math.min(timelineEnd(state.timeline), ms));
    this.config.setPlayhead(this.videoTime, how);
    this.config.preview()?.seek(this.videoTime);
    this.followLater();
  }

  /** Puts the playhead where the player's playback is, beatmap ms (the studio opens). */
  fromPlayer(time: number): void {
    // The studio just opened: nothing has been moved since, even when the player stands outside every play.
    this.moved = false;
    const at = videoTimeOfBeatmap(this.config.state.timeline, time);
    if (at === null) return;
    this.videoTime = at;
    this.config.setPlayhead(at, 'jump');
    this.config.preview()?.seek(at);
  }

  /**
   * The preview was made and takes the player's commands: it shows the playhead where the player
   * is, unless the playhead has been moved since the studio opened (a clip clicked while the
   * preview was still being made), when the preview goes to the playhead instead.
   */
  adoptPlayer(time: number): void {
    if (this.moved) this.config.preview()?.seek(this.videoTime);
    else this.fromPlayer(time);
  }

  /** Follows the preview while it plays. */
  follow(): void {
    const preview = this.config.preview();
    if (preview === null || !preview.playing) {
      this.wasPlaying = false;
      return;
    }
    const how = this.wasPlaying ? 'play' : 'start';
    this.wasPlaying = true;
    this.videoTime = preview.time;
    this.config.setPlayhead(this.videoTime, how);
  }

  /** Takes the player's playback to where the playhead is, after the playhead has stood still a moment. */
  private followLater(): void {
    if (this.followTimer !== null) clearTimeout(this.followTimer);
    this.followTimer = setTimeout(() => {
      this.followTimer = null;
      this.syncPlayer();
    }, PLAYER_FOLLOWS_MS);
  }

  /** Takes the player's playback to the beatmap time of the play under the playhead, now. */
  syncPlayer(): void {
    if (this.followTimer !== null) {
      clearTimeout(this.followTimer);
      this.followTimer = null;
    }
    const plan = this.config.plans.at(this.videoTime);
    const time = plan === null ? null : playTimeOf(plan);
    if (time !== null && !this.config.preview()?.playing)
      this.config.controller.moveSessionTo(time);
  }

  /** What the monitor shows at the playhead, in words. */
  picture(): string {
    const { timeline } = this.config.state;
    if (this.named?.timeline === timeline && this.named.time === this.videoTime) {
      return this.named.text;
    }
    const plan = this.config.plans.at(this.videoTime);
    const text = plan === null ? 'Nothing' : frameName(plan);
    this.named = { timeline, time: this.videoTime, text };
    return text;
  }

  /** The card the monitor shows at the playhead; null while it shows the gameplay. */
  card(): ReturnType<typeof frameCard> {
    const plan = this.config.plans.at(this.videoTime);
    return plan === null ? null : frameCard(plan);
  }

  /**
   * A card selected on the timeline is shown on the monitor, once everything in it has appeared;
   * when it is no longer selected (nor an element of it) the playhead goes back to where it was.
   */
  showSelectedCard(): void {
    const { state } = this.config;
    if (!this.config.active()) return;
    const id = state.lastSelected === 'clip' ? state.clip : null;
    const clip =
      id === null
        ? undefined
        : state.timeline.video.flatMap((track) => track.clips).find((entry) => entry.id === id);
    if (clip?.kind === 'scene') {
      this.before ??= this.videoTime;
      const joins = this.config.plans.joinsAround(clip.id);
      this.moveTo(clip.start + this.config.scenes().settled(clip, joins));
      return;
    }
    const shown = this.card();
    const element = state.layout.elements.find((entry) => entry.id === state.element);
    const keeps = shown !== null && element?.scenes.includes(shown) === true;
    if (this.before !== null && !keeps) {
      const back = this.before;
      this.before = null;
      this.moveTo(back);
    }
  }

  dispose(): void {
    if (this.followTimer !== null) clearTimeout(this.followTimer);
  }
}
