/**
 * The preview of a program in the studio: the whole video (P), or a part of it (one transition
 * with a little of the clips around it). It reads the time line frame
 * by frame (`programFrameAt`, as the export does) and drives the player's own session to the
 * beatmap time each frame shows, running it while the picture moves and holding it where it
 * stands still, with what the renderer cannot draw on its own laid over the picture: the black
 * of a fade, the outgoing picture of a crossfade (a still of its last frame), the fast-forward
 * badge, the time skip card and the failure effect. The scenes are drawn in place of the
 * gameplay by the scene renderer (a placeholder stands in while a scene's view is being made).
 *
 * The music and hit sounds play only in gameplay at 1×; the export mixes the real audio.
 */

import { clipIndexAt, elementTimeAtVideo, programFrameAt } from '@ord/core';
import type { ProgramClip, ProgramFrame, ProgramTimeline, SceneKind } from '@ord/core';
import { el } from '../dom.ts';
import type { ControlledSession } from '../play/playback-controller.ts';
import { formatLength, formatSeconds, formatTenths } from './clip-names.ts';

/** What the preview needs of the picture and the audio. */
export interface PreviewHost {
  /** The element the renderer's canvas is in; the overlays go in it too. */
  readonly stage: HTMLElement;
  /**
   * Shows or hides the gameplay's HUD (as far as the user's "hide UI" lets it show); the
   * elements of the scenes stay as that toggle has them, as the export draws them.
   */
  setHudShown(shown: boolean): void;
  setMuted(muted: boolean): void;
  /** Starts the audio output (the session's clock runs on it). */
  ensureAudio(): void;
  /** The player's own playback speed, set again when the preview ends. */
  playbackSpeed(): number;
  /** Placeholder text of a scene clip. */
  sceneName(clip: Extract<ProgramClip, { kind: 'scene' }>): string;
  /**
   * Draws scene `kind` `sceneTime` ms into a scene lasting `duration` ms in place of the
   * gameplay; returns whether it is drawn (else the placeholder shows).
   */
  showScene(kind: SceneKind, sceneTime: number, duration: number): boolean;
  /** Shows the gameplay again. */
  hideScene(): void;
  /** Real time in ms. */
  now(): number;
}

/** How the session shows one frame of the preview. */
export interface PreviewShot {
  /** The beatmap time the picture shows; NaN holds it wherever it is. */
  readonly time: number;
  /** How fast the session runs at a 1× preview (1 = the play's speed); 0 holds it. */
  readonly speed: number;
  /** Black over the picture, 0–1. */
  readonly black: number;
  /** Opacity of the outgoing picture of a crossfade over the incoming one, 0–1. */
  readonly still: number;
  /** HUD opacity, 0–1. */
  readonly hud: number;
  /** Whether the frame has the play's sound (gameplay, fades and crossfades). */
  readonly sound: boolean;
}

/** Drift (beatmap ms per 1× of speed) the session may have from the preview before it is moved. */
const DRIFT_MS = 150;
/** The outgoing picture of a crossfade is taken this close to the end of its clip (video ms). */
const STILL_LEAD_MS = 150;

/** How the session shows `frame` of clip `clip` (see `PreviewShot`). Pure. */
export function previewShot(
  frame: ProgramFrame,
  clip: ProgramClip,
  clockRate: number,
): PreviewShot {
  const shot = { time: 0, speed: 0, black: 0, still: 0, hud: 0, sound: false };
  switch (frame.kind) {
    case 'scene':
      // Held wherever it is: the scene covers the picture.
      return { ...shot, time: Number.NaN };
    case 'gameplay':
      return { ...shot, time: frame.time, speed: 1, hud: frame.hud.opacity, sound: true };
    case 'fade':
      return {
        ...shot,
        time: frame.time,
        speed: 1,
        black: frame.black,
        hud: frame.hud.opacity,
        sound: true,
      };
    case 'crossfade':
      return {
        ...shot,
        time: frame.to,
        speed: 1,
        still: 1 - frame.mix,
        hud: frame.hud.opacity,
        sound: true,
      };
    case 'fastForward': {
      const covered = clip.kind === 'transition' ? clip.to - clip.from : 0;
      const perVideoMs = clip.duration > 0 ? covered / clip.duration : 0;
      return { ...shot, time: frame.time, speed: perVideoMs / clockRate, hud: 1 };
    }
    case 'card':
      return { ...shot, time: frame.time, black: 0.6, hud: 1 };
    case 'failEffect':
      return { ...shot, time: frame.at };
  }
}

export interface PreviewRun {
  readonly timeline: ProgramTimeline;
  /** Video ms per real ms. */
  readonly speed: number;
  /** What the tag over the picture says. */
  readonly label: string;
  /** Where the playback goes back to when the preview ends. */
  readonly returnTo: number;
  /** Called every frame with the video time, and with null once the preview has ended. */
  progress(videoMs: number | null): void;
  /** The preview reached the end of its time line. */
  finished(): void;
}

export class ProgramPreview {
  private readonly host: PreviewHost;
  private readonly overlay: HTMLElement;
  private readonly black: HTMLElement;
  private readonly still: HTMLCanvasElement;
  private readonly badge: HTMLElement;
  private readonly badgeText: HTMLElement;
  private readonly badgeBar: HTMLElement;
  private readonly card: HTMLElement;
  private readonly scene: HTMLElement;
  private readonly stamp: HTMLElement;
  private readonly tagText: HTMLElement;
  private readonly tag: HTMLElement;
  private run: PreviewRun | null = null;
  private videoMs = 0;
  private lastNow = 0;
  private session: ControlledSession | null = null;

  constructor(host: PreviewHost, stop: () => void) {
    this.host = host;
    this.black = el('div', { class: 'seg-preview__black' });
    this.still = el('canvas', { class: 'seg-preview__still' });
    this.badgeText = el('span');
    this.badgeBar = el('i');
    this.badge = el('div', { class: 'seg-preview__ff' }, [
      el('div', { class: 'seg-preview__badge' }, [el('i', { text: '»' }), this.badgeText]),
      el('div', { class: 'seg-preview__ff-bar' }, [this.badgeBar]),
    ]);
    this.card = el('div', { class: 'seg-preview__card' });
    this.scene = el('div', { class: 'seg-preview__scene' });
    this.stamp = el('div', { class: 'seg-preview__stamp', text: 'FAILED' });
    this.tagText = el('span');
    const stopButton = el('button', {
      class: 'btn btn--sm',
      text: '■ Stop',
      attrs: { type: 'button', 'data-kbd': 'Esc', 'data-segments': 'stop-preview' },
    });
    stopButton.addEventListener('click', stop);
    this.tag = el('div', { class: 'seg-preview__tag', attrs: { 'data-segments': 'preview-tag' } }, [
      this.tagText,
      stopButton,
    ]);
    this.overlay = el(
      'div',
      { class: 'seg-preview', attrs: { 'data-segments': 'preview-overlay' } },
      [this.black, this.still, this.badge, this.card, this.scene, this.stamp, this.tag],
    );
    this.overlay.hidden = true;
    host.stage.append(this.overlay);
  }

  get running(): boolean {
    return this.run !== null;
  }

  /**
   * The element clock at the frame shown (as the export reads it from the frame's video time,
   * across cuts and through transitions); null while no preview runs.
   */
  get elementTime(): number | null {
    return this.run === null ? null : elementTimeAtVideo(this.run.timeline, this.videoMs);
  }

  start(run: PreviewRun): void {
    this.run = run;
    this.videoMs = 0;
    this.lastNow = this.host.now();
    this.session = null;
    this.overlay.hidden = false;
    this.host.ensureAudio();
  }

  /** One animation frame of the preview, driving `session`. Returns false once it has ended. */
  frame(session: ControlledSession): boolean {
    const run = this.run;
    if (!run) return false;
    this.session = session;
    const now = this.host.now();
    this.videoMs += Math.min(100, Math.max(0, now - this.lastNow)) * run.speed;
    this.lastNow = now;
    const { timeline } = run;
    if (this.videoMs >= timeline.durationMs) {
      run.finished();
      return false;
    }
    const index = clipIndexAt(timeline, this.videoMs);
    const clip = timeline.clips[index]!;
    const frame = programFrameAt(timeline, this.videoMs);
    const shot = previewShot(frame, clip, timeline.play.clockRate);
    this.drive(session, shot, run.speed);
    this.host.setMuted(!(shot.sound && run.speed === 1));
    this.host.setHudShown(shot.hud >= 0.5);
    session.update();
    const next = timeline.clips[index + 1];
    if (
      next?.kind === 'transition' &&
      next.transition === 'crossfade' &&
      clip.start + clip.duration - this.videoMs < STILL_LEAD_MS
    ) {
      this.takeStill();
    }
    this.draw(frame, clip, shot);
    run.progress(this.videoMs);
    return true;
  }

  /** Ends the preview: the sound, the HUD and the speed as they were, the playback back where it was. */
  end(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.overlay.hidden = true;
    delete this.host.stage.dataset.preview;
    this.host.hideScene();
    this.host.setMuted(false);
    this.host.setHudShown(true);
    const session = this.session;
    if (session) {
      session.pause();
      session.setPlaybackSpeed(this.host.playbackSpeed());
      session.prepare(run.returnTo);
      session.update();
    }
    this.session = null;
    run.progress(null);
  }

  destroy(): void {
    this.overlay.remove();
  }

  private drive(session: ControlledSession, shot: PreviewShot, previewSpeed: number): void {
    if (shot.speed === 0 || Number.isNaN(shot.time)) {
      if (session.playing) session.pause();
      if (!Number.isNaN(shot.time) && Math.abs(session.time - shot.time) > 0.5) {
        session.prepare(shot.time);
      }
      return;
    }
    const speed = shot.speed * previewSpeed;
    session.setPlaybackSpeed(speed);
    if (!session.playing || Math.abs(session.time - shot.time) > DRIFT_MS * Math.max(1, speed)) {
      this.host.ensureAudio();
      session.prepare(shot.time);
      session.begin();
    }
  }

  /** Keeps a still of the picture as it is now (the outgoing side of a crossfade). */
  private takeStill(): void {
    const canvas = this.host.stage.querySelector<HTMLCanvasElement>(
      'canvas:not(.seg-preview__still)',
    );
    if (!canvas) return;
    this.still.width = canvas.width;
    this.still.height = canvas.height;
    this.still.getContext('2d')?.drawImage(canvas, 0, 0);
  }

  private draw(frame: ProgramFrame, clip: ProgramClip, shot: PreviewShot): void {
    const stage = this.host.stage;
    const canvas = stage.querySelector<HTMLCanvasElement>('canvas:not(.seg-preview__still)');
    if (canvas) {
      // Over the output frame, which the stage centres.
      const box = stage.getBoundingClientRect();
      const rect = canvas.getBoundingClientRect();
      this.overlay.style.left = `${rect.left - box.left}px`;
      this.overlay.style.top = `${rect.top - box.top}px`;
      this.overlay.style.width = `${rect.width}px`;
      this.overlay.style.height = `${rect.height}px`;
      this.overlay.style.fontSize = `${rect.height / 56}px`;
    }
    stage.dataset.preview = frame.kind;
    if (frame.kind === 'failEffect') stage.dataset.preview = `fail-${frame.style}`;
    const scene =
      frame.kind === 'scene' && clip.kind === 'scene'
        ? this.host.showScene(clip.scene, frame.sceneTime, frame.sceneDuration)
        : false;
    if (frame.kind !== 'scene') this.host.hideScene();
    this.black.style.opacity = String(frame.kind === 'scene' && !scene ? 1 : shot.black);
    this.still.style.opacity = String(shot.still);
    this.still.hidden = frame.kind !== 'crossfade';
    this.badge.hidden = frame.kind !== 'fastForward';
    if (frame.kind === 'fastForward' && clip.kind === 'transition') {
      this.badgeText.textContent = `${frame.speed}×  ${formatSeconds(clip.from)} → ${formatSeconds(clip.to)} · ${formatSeconds(frame.time)}`;
      this.badgeBar.style.width = `${frame.progress * 100}%`;
    }
    this.card.hidden = frame.kind !== 'card';
    if (frame.kind === 'card') {
      const fade = Math.min(1, frame.progress / 0.15, (1 - frame.progress) / 0.15);
      this.card.replaceChildren(
        el('b', {
          text: `${formatSeconds(frame.skippedFrom)} → ${formatSeconds(frame.skippedTo)}`,
        }),
        el('span', { text: `skipped ${formatLength(frame.skippedTo - frame.skippedFrom)}` }),
      );
      this.card.style.opacity = String(Math.max(0, fade));
    }
    this.scene.hidden = frame.kind !== 'scene' || scene;
    if (frame.kind === 'scene' && clip.kind === 'scene' && !scene) {
      this.scene.replaceChildren(
        el('b', { text: this.host.sceneName(clip) }),
        el('span', {
          text: `${formatLength(frame.sceneDuration - frame.sceneTime)} · placeholder of the scene`,
        }),
      );
    }
    this.stamp.hidden = !(frame.kind === 'failEffect' && frame.style === 'freeze');
    const run = this.run;
    if (run) {
      this.tagText.replaceChildren(
        `${run.label} · ${formatTenths(this.videoMs)} / ${formatTenths(run.timeline.durationMs)}`,
      );
    }
  }
}
