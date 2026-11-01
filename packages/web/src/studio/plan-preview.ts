/**
 * The preview of the video in the studio (P): the whole video, played in video time. It reads the
 * edit time line frame by frame (`framePlanAt`, as the export does) and drives the player's own
 * session to the beatmap time of the front-most play each frame shows, running it while the
 * picture moves and holding it where it stands still, with what the renderer cannot draw on its
 * own laid over the picture: the black of a fade, the time skip card and the failure effect. The
 * cards are drawn in place of the gameplay by the scene renderer (a placeholder stands in while a
 * card's view is being made). Only one play is shown at a time: of a crossfade the incoming one.
 *
 * The music and hit sounds play only in gameplay at 1×; the export mixes the real audio.
 */

import type { FramePlan, Layer } from '@ord/core/edit';
import type { FailureStyle, SceneKind } from '@ord/core';
import { el } from '../dom.ts';
import type { ControlledSession } from '../play/playback-controller.ts';
import { formatLength, formatSeconds, formatTenths, sceneName } from './timeline/labels.ts';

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
  /** Placeholder text of a card. */
  sceneName(scene: SceneKind): string;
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
  /** HUD opacity, 0–1. */
  readonly hud: number;
  /** Whether the frame has the play's sound. */
  readonly sound: boolean;
}

/** What one frame of the plan shows as the preview draws it (see {@link pictureOf}). */
export type Picture =
  | {
      kind: 'play';
      shot: PreviewShot;
      ghost: boolean;
      skipped: null | { from: number; to: number; progress: number };
    }
  | { kind: 'scene'; scene: SceneKind; sceneTime: number; sceneDuration: number; shot: PreviewShot }
  | { kind: 'fail'; style: FailureStyle; shot: PreviewShot }
  | { kind: 'empty'; shot: PreviewShot };

/** Drift (beatmap ms per 1× of speed) the session may have from the preview before it is moved. */
const DRIFT_MS = 150;
/** How far on the plan is read for the speed of a play, video ms. */
const SPEED_PROBE_MS = 16;

/** The front-most layer of the kinds `kinds`, with its index; undefined for none. */
function frontMost<K extends Layer['kind']>(
  plan: FramePlan,
  kinds: readonly K[],
): { layer: Extract<Layer, { kind: K }>; index: number } | undefined {
  for (let index = plan.layers.length - 1; index >= 0; index--) {
    const layer = plan.layers[index]!;
    if ((kinds as readonly string[]).includes(layer.kind)) {
      return { layer: layer as Extract<Layer, { kind: K }>, index };
    }
  }
  return undefined;
}

/**
 * The picture a frame of the plan comes to: the front-most play, card or failure effect, with the
 * black over it (a fade, a time skip card's dimming) and the HUD's opacity. `later` is the plan a
 * little further on (the speed of a fast-forward or a held frame follows from it); null for the
 * last frame. Pure.
 */
export function pictureOf(
  plan: FramePlan,
  later: FramePlan | null,
  clockRate: number,
  probeMs: number = SPEED_PROBE_MS,
): Picture {
  let black = 0;
  let skipped: { from: number; to: number; progress: number } | null = null;
  for (const layer of plan.layers) {
    if (layer.kind !== 'cover') continue;
    if (layer.cover.kind === 'black') black = Math.max(black, layer.cover.opacity);
    else {
      black = Math.max(black, layer.cover.dim);
      skipped = {
        from: layer.cover.skippedFrom,
        to: layer.cover.skippedTo,
        progress: layer.cover.progress,
      };
    }
  }
  const hud = plan.layers.reduce(
    (opacity, layer) =>
      layer.kind === 'element' && layer.data.kind === 'live'
        ? Math.min(opacity, layer.data.hud.opacity)
        : opacity,
    1,
  );
  const shot = { time: Number.NaN, speed: 0, black, hud, sound: false };
  const play = frontMost(plan, ['play']);
  const scene = frontMost(plan, ['scene']);
  const fail = frontMost(plan, ['fail']);
  const top = [play, scene, fail].reduce(
    (best, entry) =>
      entry !== undefined && (best === undefined || entry.index > best.index) ? entry : best,
    undefined as { layer: Layer; index: number } | undefined,
  );
  if (top === undefined) return { kind: 'empty', shot };
  if (top.layer.kind === 'scene') {
    const { layer } = top;
    return {
      kind: 'scene',
      scene: layer.scene,
      sceneTime: layer.sceneTime,
      sceneDuration: layer.sceneDuration,
      shot,
    };
  }
  if (top.layer.kind === 'fail') return { kind: 'fail', style: top.layer.style, shot };
  const layer = top.layer as Extract<Layer, { kind: 'play' }>;
  const next = later === null ? undefined : frontMost(later, ['play'])?.layer;
  const dt = probeMs;
  const advance =
    next !== undefined && next.clipId === layer.clipId ? (next.time - layer.time) / dt : null;
  const speed = advance === null ? 1 : Math.max(0, advance / clockRate);
  return {
    kind: 'play',
    shot: { ...shot, time: layer.time, speed, sound: layer.ghost === null },
    ghost: layer.ghost !== null,
    skipped,
  };
}

/** What a picture is, in words (the monitor's readout). */
export function pictureName(picture: Picture): string {
  switch (picture.kind) {
    case 'play':
      return 'Gameplay';
    case 'fail':
      return 'Failure';
    case 'scene':
      return sceneName(picture.scene);
    case 'empty':
      return 'Black (nothing here)';
  }
}

export interface PreviewRun {
  /** The frame plan at a video time. */
  plan(videoMs: number): FramePlan;
  /** The play's rate (beatmap ms per video ms). */
  readonly clockRate: number;
  /** The video's length, ms. */
  readonly durationMs: number;
  /** Video ms per real ms. */
  readonly speed: number;
  /** Where in the video it starts, ms. */
  readonly from: number;
  /** What the tag over the picture says. */
  readonly label: string;
  /** Where the playback goes back to when the preview ends. */
  readonly returnTo: number;
  /** Called every frame with the video time, and with null once the preview has ended. */
  progress(videoMs: number | null): void;
  /** The preview reached the end of its time line. */
  finished(): void;
}

export class PlanPreview {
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
    this.black = el('div', { class: 'plan-preview__black' });
    this.still = el('canvas', { class: 'plan-preview__still' });
    this.badgeText = el('span');
    this.badgeBar = el('i');
    this.badge = el('div', { class: 'plan-preview__ff' }, [
      el('div', { class: 'plan-preview__badge' }, [el('i', { text: '»' }), this.badgeText]),
      el('div', { class: 'plan-preview__ff-bar' }, [this.badgeBar]),
    ]);
    this.card = el('div', { class: 'plan-preview__card' });
    this.scene = el('div', { class: 'plan-preview__scene' });
    this.stamp = el('div', { class: 'plan-preview__stamp', text: 'FAILED' });
    this.tagText = el('span');
    const stopButton = el('button', {
      class: 'btn btn--sm',
      text: '■ Stop',
      attrs: { type: 'button', 'data-kbd': 'Esc', 'data-preview': 'stop-preview' },
    });
    stopButton.addEventListener('click', stop);
    this.tag = el('div', { class: 'plan-preview__tag', attrs: { 'data-preview': 'preview-tag' } }, [
      this.tagText,
      stopButton,
    ]);
    this.overlay = el(
      'div',
      { class: 'plan-preview', attrs: { 'data-preview': 'preview-overlay' } },
      [this.black, this.still, this.badge, this.card, this.scene, this.stamp, this.tag],
    );
    this.overlay.hidden = true;
    host.stage.append(this.overlay);
  }

  get running(): boolean {
    return this.run !== null;
  }

  /** The element clock at the frame shown: the video time; null while no preview runs. */
  get elementTime(): number | null {
    return this.run === null ? null : this.videoMs;
  }

  start(run: PreviewRun): void {
    this.run = run;
    this.videoMs = run.from;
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
    if (this.videoMs >= run.durationMs) {
      run.finished();
      return false;
    }
    const plan = run.plan(this.videoMs);
    const later =
      this.videoMs + SPEED_PROBE_MS < run.durationMs
        ? run.plan(this.videoMs + SPEED_PROBE_MS)
        : null;
    const picture = pictureOf(plan, later, run.clockRate);
    this.drive(session, picture.shot, run.speed);
    this.host.setMuted(!(picture.shot.sound && run.speed === 1));
    this.host.setHudShown(picture.shot.hud >= 0.5);
    session.update();
    this.draw(picture);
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

  private draw(picture: Picture): void {
    const run = this.run;
    const stage = this.host.stage;
    const canvas = stage.querySelector<HTMLCanvasElement>('canvas:not(.plan-preview__still)');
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
    stage.dataset.preview = picture.kind === 'fail' ? `fail-${picture.style}` : picture.kind;
    const drawn =
      picture.kind === 'scene'
        ? this.host.showScene(picture.scene, picture.sceneTime, picture.sceneDuration)
        : false;
    if (picture.kind !== 'scene') this.host.hideScene();
    this.black.style.opacity = String(
      picture.kind === 'scene' && !drawn ? 1 : picture.kind === 'empty' ? 1 : picture.shot.black,
    );
    this.still.hidden = true;
    const skipped = picture.kind === 'play' ? picture.skipped : null;
    this.badge.hidden = true;
    this.card.hidden = skipped === null;
    if (skipped !== null) {
      const fade = Math.min(1, skipped.progress / 0.15, (1 - skipped.progress) / 0.15);
      this.card.replaceChildren(
        el('b', { text: `${formatSeconds(skipped.from)} → ${formatSeconds(skipped.to)}` }),
        el('span', { text: `skipped ${formatLength(skipped.to - skipped.from)}` }),
      );
      this.card.style.opacity = String(Math.max(0, fade));
    }
    this.scene.hidden = picture.kind !== 'scene' || drawn;
    if (picture.kind === 'scene' && !drawn) {
      this.scene.replaceChildren(
        el('b', { text: this.host.sceneName(picture.scene) }),
        el('span', {
          text: `${formatLength(picture.sceneDuration - picture.sceneTime)} · placeholder of the scene`,
        }),
      );
    }
    this.stamp.hidden = !(picture.kind === 'fail' && picture.style === 'freeze');
    if (run) {
      this.tagText.replaceChildren(
        `${run.label} · ${formatTenths(this.videoMs)} / ${formatTenths(run.durationMs)}`,
      );
    }
  }
}
