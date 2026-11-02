/**
 * The studio's playhead in video time and what the monitor shows at it: moving it (a click on the
 * ruler, the frame keys, a card selected) takes the playback to the beatmap time of the play under
 * it or shows the card there; following the playback while it plays; looping between In and Out.
 */

import { timelineEnd } from '@ord/core/edit';
import { pictureName, pictureOf } from './plan-preview.ts';
import type { Picture } from './plan-preview.ts';
import type { PlanSource } from './plan-source.ts';
import type { StudioController } from './studio-config.ts';
import type { StudioScenes } from './studio-scenes.ts';
import type { StudioState } from './studio-state.ts';
import { videoTimeOfBeatmap } from './timeline/playhead.ts';

export interface StudioPlayheadConfig {
  readonly state: StudioState;
  readonly plans: PlanSource;
  scenes(): StudioScenes;
  readonly controller: Pick<StudioController, 'scrub' | 'seekTo' | 'playing' | 'playPause'>;
  /** Whether the monitor shows the playhead's picture (the studio is open, no preview runs). */
  active(): boolean;
  /** Draws the playhead on the timeline. */
  setPlayhead(ms: number): void;
}

export class StudioPlayhead {
  private readonly config: StudioPlayheadConfig;
  /** The playhead, video ms. */
  private videoTime = 0;
  /** Where the playhead was before a selected card took it; null when none did. */
  private before: number | null = null;
  private named: { timeline: unknown; time: number; text: string } | null = null;

  constructor(config: StudioPlayheadConfig) {
    this.config = config;
  }

  get time(): number {
    return this.videoTime;
  }

  /**
   * Moves the playhead to video time `ms`: the playback goes to the beatmap time of the play
   * under it, or the monitor shows the card there. `dragging`: part of a drag on the ruler (the
   * playback moves as the drag does).
   */
  seek(ms: number, dragging = false): void {
    // A playhead moved on purpose stays where it was put.
    this.before = null;
    this.moveTo(ms, dragging);
  }

  private moveTo(ms: number, dragging = false): void {
    const { state, controller } = this.config;
    this.videoTime = Math.max(0, Math.min(timelineEnd(state.timeline), ms));
    this.config.setPlayhead(this.videoTime);
    const picture = this.showPicture();
    if (picture?.kind === 'play') {
      if (dragging) controller.scrub(picture.shot.time);
      else controller.seekTo(picture.shot.time);
    }
  }

  /**
   * What the monitor shows at the playhead, in words (worked out again only when the time line
   * or the playhead changed).
   */
  picture(): string {
    const { timeline } = this.config.state;
    if (this.named?.timeline === timeline && this.named.time === this.videoTime) {
      return this.named.text;
    }
    const plan = this.config.plans.at(this.videoTime);
    const text = plan === null ? 'Nothing' : pictureName(pictureOf(plan, null, timeline.clockRate));
    this.named = { timeline, time: this.videoTime, text };
    return text;
  }

  /** Shows the card or the gameplay for the playhead; the picture of the frame there. */
  showPicture(): Picture | null {
    if (!this.config.active()) return null;
    const plan = this.config.plans.at(this.videoTime);
    if (plan === null) return null;
    const picture = pictureOf(plan, null, this.config.state.timeline.clockRate);
    this.config
      .scenes()
      .showStill(
        picture.kind === 'scene'
          ? { kind: picture.scene, sceneTime: picture.sceneTime, duration: picture.sceneDuration }
          : null,
      );
    return picture;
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
      this.moveTo(clip.start + this.config.scenes().settled(clip.scene, clip.duration));
      return;
    }
    const shown = this.config.scenes().shown;
    const element = state.layout.elements.find((entry) => entry.id === state.element);
    const keeps = shown !== null && element?.scenes.includes(shown) === true;
    if (this.before !== null && !keeps) {
      const back = this.before;
      this.before = null;
      this.moveTo(back);
    }
  }

  /**
   * The playback is at beatmap time `time` (the player's panel updates): the playhead follows it,
   * unless it rests on a card; playing leaves the card. `looping`: plays on from In at Out.
   */
  follow(time: number, looping: boolean): void {
    const { state, controller } = this.config;
    const scenes = this.config.scenes();
    const at = videoTimeOfBeatmap(state.timeline, time);
    if (scenes.shown !== null && controller.playing) scenes.showStill(null);
    if (at !== null && scenes.shown === null) this.videoTime = at;
    this.config.setPlayhead(this.videoTime);
    if (!looping || !controller.playing) return;
    const { inOut } = state.project;
    const from = inOut.in ?? 0;
    const to = inOut.out ?? timelineEnd(state.timeline);
    if (to > from && this.videoTime >= to) {
      // Back to In, and on playing (a seek pauses).
      this.seek(from);
      if (!controller.playing) controller.playPause();
    }
  }
}
