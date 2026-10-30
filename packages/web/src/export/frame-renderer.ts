/**
 * Draws the frames of an export. The program's time line (`buildProgram`) says what each frame
 * shows (`programFrameAt`); this draws it with the same renderer, widgets and scenes as the
 * player, at the video's size, on a canvas of its own (not the window's), driven by the export's
 * frame clock (`frameTime`, `subframeTimes`) instead of the audio clock.
 *
 * - **Gameplay**: one or two `PlaybackSession`s (two only for crossfades) whose music is a
 *   manual clock (`ManualMusic`: set per subframe, no sound: the hit sounds are in the offline
 *   mix). Frames go forward in time; a session moved backwards (a crossfade's second shot, a
 *   later segment) is brought up to the time silently (`prepare`).
 * - **Real-time animations** (the cursor trail, short fades) read the frame's video time instead
 *   of `performance.now()` (`RenderFrame.wallTime`), so a frame is the same in every run.
 * - **Motion blur**: the subframes of a frame are drawn to a float render texture and averaged
 *   with equal weights (in the sRGB values as drawn), then copied to the output canvas.
 * - **Transitions** blend two shots under one HUD (crossfade), cover with black (fade), blend
 *   ghosts `ghostStep` beatmap ms apart under the HUD and a badge (fast-forward), or dim the
 *   frame under the time skip card.
 * - **Scenes and the failure effect** are drawn by `scenes/` instead of or over gameplay.
 */

import {
  clipIndexAt,
  elementTimeAtVideo,
  frameTime,
  hasMod,
  programFrameAt,
  resolveComboColours,
  sceneClipTime,
  subframeTimes,
} from '@ord/core';
import type { HudBlend, ProgramFrame, SceneKind } from '@ord/core';
import type { HudState } from '../render/types.ts';
import { Container, Graphics, RenderTexture, Sprite } from 'pixi.js';
import type { WebGLRenderer } from 'pixi.js';
import { playedBeatmapColours } from '../playback/beatmap-overrides.ts';
import { createPlaySession } from '../playback/playback-setup.ts';
import { resultHud } from '../playback/result-hud.ts';
import type { PlaybackSession } from '../playback/session.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { describeStyleWarning } from '../render/hud/hud.ts';
import { MissingPicture, windowAssetMedia } from '../render/media/asset-media.ts';
import { GameRenderer } from '../render/renderer.ts';
import { createFailureEffect } from '../scenes/failure-effect.ts';
import type { FailureEffect } from '../scenes/failure-effect.ts';
import { cardAlpha } from '../scenes/scene-timing.ts';
import { createSceneView } from '../scenes/scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import { gameplayClipIds, hudClipAt } from './hud-clip.ts';
import { carryHud, hudNumbers } from './hud-carry.ts';
import type { HudNumbers } from './hud-carry.ts';
import { ManualMusic, SILENT_HIT_SOUNDS } from './manual-music.ts';
import { ShotTracker, capturedFrame, capturingRenderer, playPartAt } from './shot-capture.ts';
import type { CapturedFrame } from './shot-capture.ts';
import { ExportFailure } from './export-failure.ts';
import type { LoadedExport } from './export-load.ts';
import { FastForwardBadge, SkipCard } from './transition-overlays.ts';

export interface FrameRenderer {
  /** The canvas frames are drawn on, at the video's size. */
  readonly canvas: HTMLCanvasElement;
  /** Draws frame `index` (with its subframes); frames should be drawn in increasing order. */
  render(index: number): Promise<void>;
  /**
   * Reads the canvas back as `rgba` bytes (for ffmpeg), top row first. The array is reused two
   * calls later: a frame may still be on its way while the next is read, never two.
   */
  readPixels(): Uint8Array;
  /**
   * What the video draws otherwise than the job says, for the user: elements in styles this
   * version does not draw (`describeStyleWarning`).
   */
  readonly warnings: readonly string[];
  dispose(): void;
}

/** One playback of the play the export draws from, on its own manual clock. */
interface Shot {
  readonly session: PlaybackSession;
  readonly music: ManualMusic;
  /** What the session drew last (it draws into this shot's capturing renderer). */
  readonly captured: CapturedFrame;
  /** The beatmap time it was last brought to; NaN before its first. */
  time: number;
}

/** How many ghosts (earlier pictures) a fast-forward blends under the newest. */
const GHOSTS = 4;
/** How much of what is below each newer ghost covers, and the newest picture. */
const GHOST_ALPHA = 0.5;
const NEWEST_ALPHA = 0.6;
/** The HUD of fast-forwards and time skip cards: shown, its numbers as they are. */
const FULL_HUD: HudBlend = Object.freeze({ opacity: 1, carry: null });
/** The dimming under the time skip card. */
const CARD_DIM = 0.6;

/**
 * The fast-forward's ghosts: pictures at the multiples of its `ghostStep` (beatmap ms) it has
 * passed, the last `GHOSTS` of them, oldest first, for one clip at a time.
 */
class GhostTrail {
  /** The clip the ghosts belong to; -1 before the first. */
  private clip = -1;
  /** The next multiple of the step to draw. */
  private next = 0;
  private drawn = 0;
  private list: RenderTexture[] = [];

  /** Starts over at the first multiple of `step` from `from` unless `clip` is already followed. */
  follow(clip: number, from: number, step: number): void {
    if (this.clip === clip) return;
    this.clip = clip;
    this.list = [];
    this.next = Math.ceil(from / step) * step;
    this.drawn = 0;
  }

  /** The beatmap time of the next ghost to draw when it is at or before `time`, else null. */
  due(time: number): number | null {
    return this.next <= time ? this.next : null;
  }

  /**
   * Which of the `GHOSTS` textures the next ghost is drawn into: each in turn, so the oldest
   * ghost's is drawn over with the newest.
   */
  get slot(): number {
    return this.drawn % GHOSTS;
  }

  /** The due ghost was drawn into `texture`; the next one is `step` later. */
  add(texture: RenderTexture, step: number): void {
    this.drawn++;
    this.next += step;
    this.list = [...this.list.filter((t) => t !== texture), texture];
  }

  /** The ghosts' pictures, oldest first. */
  get textures(): readonly RenderTexture[] {
    return this.list;
  }
}

/** How one shot of gameplay is drawn. */
interface PlayDraw {
  /** The HUD's blend; null leaves the HUD out (the outgoing side of a crossfade, a card). */
  readonly hud: HudBlend | null;
  /** The HUD is left for `GameRenderer.drawHud` to draw over the finished picture. */
  readonly hudApart?: boolean;
  /** The frame's video time: the clock of the real-time animations. */
  readonly videoMs: number;
  /**
   * The renderer's shot it draws with (its cursor trail and shakes): the two sides of a
   * crossfade have their own.
   */
  readonly slot: 0 | 1;
  /** A shot not to use (the other side of a crossfade). */
  readonly besides?: Shot;
  /** The time line's gameplay clip the HUD belongs to (`hudClipAt`). */
  readonly clip: string | null;
}

class ExportFrameRenderer implements FrameRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly loaded: LoadedExport;
  private readonly host: HTMLElement;
  private readonly game: GameRenderer;
  private readonly pixi: WebGLRenderer;
  private readonly size: { readonly width: number; readonly height: number };
  /** The job's gameplay clips, by segment (`gameplayClipIds`). */
  private readonly clipIds: readonly string[];
  private readonly shots: Shot[] = [];
  private readonly scenes: ReadonlyMap<SceneKind, SceneView>;
  /** What the layout's elements of the scenes show: the play's result. */
  private readonly result: HudState;
  private readonly failure: FailureEffect | null;
  private readonly badge: FastForwardBadge;
  private readonly card: SkipCard;
  private readonly black = new Graphics();
  private readonly layers = new Container();
  /** What `draw` draws from. */
  private readonly holder = new Container();
  /** Render textures by use, made on first use. */
  private readonly textures = new Map<string, RenderTexture>();
  private readonly ghosts = new GhostTrail();
  /** The HUD's numbers on the last gameplay frame drawn, and those a cut carries on from. */
  private lastHud: HudNumbers | null = null;
  private carried: { from: number; numbers: HudNumbers } | null = null;
  private readonly tracker = new ShotTracker();
  /** The readback's buffers (see `readPixels`): WebGL's rows, and the two frames turn about. */
  private readback: { read: Uint8Array; frames: [Uint8Array, Uint8Array]; next: 0 | 1 } | null =
    null;
  private disposed = false;

  constructor(
    loaded: LoadedExport,
    host: HTMLElement,
    game: GameRenderer,
    scenes: ReadonlyMap<SceneKind, SceneView>,
  ) {
    this.loaded = loaded;
    this.host = host;
    this.game = game;
    this.pixi = game.pixiRenderer;
    this.canvas = game.canvas;
    const { width, height } = loaded.job.video;
    this.size = { width, height };
    this.clipIds = gameplayClipIds(loaded.job.timeline);
    this.scenes = scenes;
    this.result = resultHud(loaded.play.result, loaded.widgets, loaded.timeline.play.end);
    const { failure } = loaded.play.program;
    const fails = loaded.timeline.clips.some((clip) => clip.kind === 'failEffect');
    this.failure =
      fails && loaded.scenes !== null
        ? createFailureEffect(failure.style, {
            data: loaded.scenes,
            card: failure.showCard ? loaded.job.look.scenes.failCard.template : null,
            theme: loaded.job.look.theme,
          })
        : null;
    this.badge = new FastForwardBadge(this.size);
    this.card = new SkipCard(this.size);
    this.black.rect(0, 0, width, height).fill(0x000000);
    this.shots.push(this.createShot());
  }

  private createShot(): Shot {
    const music = new ManualMusic();
    // The session's frames are kept and drawn by `drawPlay`, into the target it chooses.
    const { renderer, captured } = capturingRenderer(() => this.game.reset());
    const session = createPlaySession(this.loaded.play.play, {
      renderer,
      music,
      hitSounds: SILENT_HIT_SOUNDS,
      widgets: { sources: this.loaded.widgets },
    });
    return { session, music, captured, time: Number.NaN };
  }

  private texture(name: string, float = false): RenderTexture {
    let texture = this.textures.get(name);
    if (!texture) {
      const { width, height } = this.size;
      texture = RenderTexture.create({
        width,
        height,
        resolution: 1,
        ...(float ? { format: 'rgba16float' as const } : {}),
      });
      this.textures.set(name, texture);
    }
    return texture;
  }

  async render(index: number): Promise<void> {
    if (this.disposed) throw new Error('The frame renderer was disposed.');
    const { job, timeline } = this.loaded;
    const { fps, motionBlur } = job.video;
    const clip = clipIndexAt(timeline, frameTime(index, fps));
    const times = subframeTimes(index, fps, motionBlur);
    // The animations' frames of these times, decoded before anything is drawn.
    try {
      await windowAssetMedia().prepare(times.map((time) => this.elementTime(clip, time)));
    } catch (error) {
      if (error instanceof MissingPicture) throw new ExportFailure(error.message);
      throw error;
    }
    if (times.length === 1) {
      const time = times[0]!;
      this.compose(programFrameAt(timeline, time, clip), clip, time, null);
      return;
    }
    // Every subframe is drawn into `frame` and added into `sum` at 1/N of its value.
    const sum = this.texture('sum', this.floatTargets());
    const frame = this.texture('frame');
    const add = new Sprite(frame);
    add.blendMode = 'add';
    add.alpha = 1 / times.length;
    // The blend mode of the container a render starts from is not applied: the sprite goes in one.
    const adding = new Container({ children: [add] });
    this.pixi.render({
      container: this.layers,
      target: sum,
      clear: true,
      clearColor: [0, 0, 0, 0],
    });
    for (const time of times) {
      this.compose(programFrameAt(timeline, time, clip), clip, time, frame);
      this.pixi.render({ container: adding, target: sum, clear: false });
    }
    adding.destroy({ children: true });
    const out = new Sprite(sum);
    this.pixi.render({ container: out, clear: true });
    out.destroy();
  }

  /**
   * The clock of the pictures and videos the user adds at video time `videoMs` of clip `index`:
   * in a scene, the time in the scene's clip; elsewhere the gameplay's, on across cuts.
   */
  private elementTime(index: number, videoMs: number): number {
    const { timeline, job } = this.loaded;
    const clip = timeline.clips[index];
    if (clip?.kind !== 'scene') return elementTimeAtVideo(timeline, videoMs);
    return sceneClipTime(job.timeline.clips, clip.scene, videoMs - clip.start);
  }

  private floatWarned = false;

  /** Whether the GPU renders into float textures (the motion blur's sum is one). */
  private floatTargets(): boolean {
    const supported = Boolean(this.pixi.context.extensions.colorBufferFloat);
    if (!supported && !this.floatWarned) {
      this.floatWarned = true;
      console.warn('No float render targets: the motion blur is summed in 8 bits.');
    }
    return supported;
  }

  /** Draws one instant of the program into `target` (the canvas when null). */
  private compose(
    frame: ProgramFrame,
    clipIndex: number,
    videoMs: number,
    target: RenderTexture | null,
  ): void {
    const clip = hudClipAt(this.loaded.timeline, this.clipIds, clipIndex, videoMs);
    switch (frame.kind) {
      case 'scene':
        this.drawScene(frame.scene, frame.sceneTime, frame.sceneDuration, target);
        return;
      case 'gameplay':
        this.drawPlay(frame.time, target, { hud: frame.hud, videoMs, slot: 0, clip });
        return;
      case 'fade':
        this.drawPlay(frame.time, target, { hud: frame.hud, videoMs, slot: 0, clip });
        this.cover(target, frame.black);
        return;
      case 'crossfade': {
        const outgoing = this.texture('outgoing');
        const incoming = this.texture('incoming');
        // The outgoing side draws no HUD; the one HUD over both is the incoming clip's.
        const before = hudClipAt(this.loaded.timeline, this.clipIds, clipIndex - 1, videoMs);
        const used = this.drawPlay(frame.from, outgoing, {
          hud: null,
          videoMs,
          slot: 1,
          clip: before,
        });
        this.drawPlay(frame.to, incoming, {
          hud: frame.hud,
          hudApart: true,
          videoMs,
          slot: 0,
          besides: used,
          clip,
        });
        // One HUD over both pictures: the incoming side's.
        this.blend([outgoing, incoming], [1, frame.mix], target);
        this.game.drawHud(target, frame.hud.opacity);
        return;
      }
      case 'fastForward':
        this.drawFastForward(frame, clipIndex, videoMs, target, clip);
        return;
      case 'card':
        this.drawPlay(frame.time, target, { hud: FULL_HUD, videoMs, slot: 0, clip });
        this.cover(target, CARD_DIM);
        this.card.update(frame);
        this.draw(this.card.display, target, false);
        return;
      case 'failEffect':
        this.drawFailure(frame, videoMs, target);
        return;
    }
  }

  /**
   * Brings a shot to beatmap time `time` and draws it into `target`: the shot that gets there
   * without starting over (the latest not past `time`), other than `draw.besides`; a second one
   * is made when needed (crossfades). Returns the shot used.
   */
  private drawPlay(time: number, target: RenderTexture | null, draw: PlayDraw): Shot {
    const shot = this.shotFor(time, draw.besides);
    if (Number.isNaN(shot.time) || time < shot.time) {
      shot.session.prepare(time);
      shot.session.begin();
    }
    shot.music.set(time);
    shot.time = time;
    shot.session.update();
    // A shot showing another part of the play, or another session, starts its trail over.
    const part = playPartAt(this.loaded.timeline, time);
    if (this.tracker.moved(draw.slot, this.shots.indexOf(shot), part, time)) {
      this.game.resetShot(draw.slot);
    }
    const frame = capturedFrame(shot.captured, draw.videoMs);
    // The clock of the pictures the user adds: on across cuts.
    frame.hud.videoTime = elementTimeAtVideo(this.loaded.timeline, draw.videoMs);
    const { hud } = draw;
    if (hud !== null) {
      if (hud.carry !== null) {
        if (this.carried?.from !== hud.carry.from) {
          // The numbers where the earlier segment ended: those of the last gameplay frame drawn.
          this.carried = { from: hud.carry.from, numbers: this.lastHud ?? hudNumbers(frame.hud) };
        }
        carryHud(frame.hud, this.carried.numbers, hud.carry.amount);
      }
      this.lastHud = hudNumbers(frame.hud);
    }
    this.game.drawTo(frame, target, {
      hud: hud === null ? 'hidden' : draw.hudApart ? 'apart' : 'shown',
      hudOpacity: hud?.opacity ?? 0,
      shot: draw.slot,
      clip: draw.clip,
    });
    if (this.game.contextLost) {
      throw new ExportFailure(
        'The graphics driver stopped drawing (its WebGL context was lost); the video was not finished.',
      );
    }
    return shot;
  }

  private shotFor(time: number, besides: Shot | undefined): Shot {
    const usable = this.shots.filter((shot) => shot !== besides);
    let best: Shot | null = null;
    for (const shot of usable) {
      if (Number.isNaN(shot.time) || shot.time > time) continue;
      if (best === null || shot.time > best.time) best = shot;
    }
    if (best) return best;
    if (usable.length > 0) return usable[0]!;
    const shot = this.createShot();
    this.shots.push(shot);
    return shot;
  }

  /**
   * Draws `display` into `target` (the canvas when null), over what is there unless `clear`. It
   * is drawn as a child: the alpha and blend mode of the container a render starts from are not
   * applied.
   */
  private draw(display: Container, target: RenderTexture | null, clear: boolean): void {
    const container = this.holder;
    container.addChild(display);
    this.pixi.render(target === null ? { container, clear } : { container, target, clear });
    container.removeChild(display);
  }

  /** Black of opacity `amount` over `target`. */
  private cover(target: RenderTexture | null, amount: number): void {
    if (amount <= 0) return;
    this.black.alpha = Math.min(1, amount);
    this.draw(this.black, target, false);
    this.black.alpha = 1;
  }

  /** Draws `textures` over each other into `target`, each at its opacity. */
  private blend(
    textures: readonly RenderTexture[],
    alphas: readonly number[],
    target: RenderTexture | null,
  ): void {
    const sprites = textures.map((texture, i) => {
      const sprite = new Sprite(texture);
      sprite.alpha = alphas[i] ?? 1;
      return sprite;
    });
    this.layers.addChild(...sprites);
    this.draw(this.layers, target, true);
    this.layers.removeChildren();
    for (const sprite of sprites) sprite.destroy();
  }

  private drawScene(
    kind: SceneKind,
    sceneTime: number,
    duration: number,
    target: RenderTexture | null,
  ): void {
    const view = this.scenes.get(kind);
    if (!view) {
      this.draw(this.black, target, true);
      return;
    }
    view.update(sceneTime, duration);
    this.draw(view.display, target, true);
    // The layout's elements of the scene, over its card, fading in and out with it.
    const { job } = this.loaded;
    const elements = this.game.sceneElements({
      scene: kind,
      state: this.result,
      time: this.loaded.timeline.play.end,
      clipTime: sceneClipTime(job.timeline.clips, kind, sceneTime),
      alpha: cardAlpha(job.look.scenes[kind].template, sceneTime, duration),
    });
    if (!elements.empty) this.draw(elements.container, target, false);
  }

  /**
   * The skipped part at its speed: the picture at the frame's time over its ghosts, the pictures
   * at the last `GHOSTS` multiples of `ghostStep` (beatmap ms) at or before it (each newer one
   * covering half of what is below), under the HUD and the badge.
   *
   * The ghosts are drawn as the fast-forward passes their times: it only goes forward, so they
   * cost no going back, and which ghosts a frame shows depends only on its beatmap time, not on
   * the frame rate or the motion blur's subframes.
   */
  private drawFastForward(
    frame: Extract<ProgramFrame, { kind: 'fastForward' }>,
    clipIndex: number,
    videoMs: number,
    target: RenderTexture | null,
    hudClip: string | null,
  ): void {
    const clip = this.loaded.timeline.clips[clipIndex];
    if (clip?.kind !== 'transition') throw new Error('A fast-forward outside its transition.');
    const step = frame.ghostStep;
    const ghosts = this.ghosts;
    ghosts.follow(clipIndex, clip.from, step);
    // The video time of a beatmap time in the fast-forward (the real-time animations' clock).
    const covered = clip.to - clip.from;
    const videoAt = (time: number) =>
      covered > 0 ? clip.start + ((time - clip.from) / covered) * clip.duration : clip.start;
    for (let time = ghosts.due(frame.time); time !== null; time = ghosts.due(frame.time)) {
      const texture = this.texture(`ghost${ghosts.slot}`);
      this.drawPlay(time, texture, {
        hud: null,
        videoMs: Math.min(videoMs, videoAt(time)),
        slot: 0,
        clip: null,
      });
      ghosts.add(texture, step);
    }
    const current = this.texture('fastForward');
    this.drawPlay(frame.time, current, {
      hud: FULL_HUD,
      hudApart: true,
      videoMs,
      slot: 0,
      clip: hudClip,
    });
    const layers = [...ghosts.textures, current];
    const alphas = layers.map((_, i) =>
      i === 0 ? 1 : i === layers.length - 1 ? NEWEST_ALPHA : GHOST_ALPHA,
    );
    this.blend(layers, alphas, target);
    this.game.drawHud(target, 1);
    this.badge.update(frame, clip.from, clip.to);
    this.draw(this.badge.display, target, false);
  }

  private drawFailure(
    frame: Extract<ProgramFrame, { kind: 'failEffect' }>,
    videoMs: number,
    target: RenderTexture | null,
  ): void {
    const effect = this.failure;
    if (!effect) {
      this.drawPlay(frame.at, target, { hud: null, videoMs, slot: 0, clip: null });
      return;
    }
    const { effectMs } = this.loaded.play.program.failure;
    const time = effect.gameplayTime(
      frame.at,
      frame.progress,
      effectMs,
      this.loaded.timeline.play.clockRate,
    );
    // The effect changes the gameplay's stage (it sinks, fades, loses its colour).
    effect.update(this.game.stageLook, frame.progress, this.size);
    this.drawPlay(time, target, { hud: null, videoMs, slot: 0, clip: null });
    this.draw(effect.display, target, false);
  }

  get warnings(): readonly string[] {
    return this.game.styleWarnings.map(describeStyleWarning);
  }

  readPixels(): Uint8Array {
    const gl = this.pixi.gl;
    const { width, height } = this.size;
    const rowBytes = width * 4;
    const bytes = rowBytes * height;
    // Kept between frames: at 1080p a frame is 8 MB, too much to allocate for every frame.
    // Two frames turn about because the encoder reads the next frame while the one before is
    // still being sent to the main process.
    this.readback ??= {
      read: new Uint8Array(bytes),
      frames: [new Uint8Array(bytes), new Uint8Array(bytes)],
      next: 0,
    };
    const { read, frames, next } = this.readback;
    this.readback.next = next === 0 ? 1 : 0;
    // The canvas is the last target every frame is drawn to, so it is the one bound.
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, read);
    // WebGL reads the bottom row first.
    const pixels = frames[next];
    for (let y = 0; y < height; y++) {
      const from = (height - 1 - y) * rowBytes;
      pixels.set(read.subarray(from, from + rowBytes), y * rowBytes);
    }
    return pixels;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.readback = null;
    for (const shot of this.shots) shot.session.stop();
    this.failure?.destroy();
    for (const view of this.scenes.values()) view.destroy();
    this.badge.destroy();
    this.card.destroy();
    this.black.destroy();
    this.layers.destroy({ children: true });
    this.holder.destroy();
    for (const texture of this.textures.values()) texture.destroy(true);
    this.textures.clear();
    this.game.destroy();
    this.host.remove();
  }
}

/** The scenes the program shows, drawn in the job's style, by kind. */
async function createScenes(loaded: LoadedExport): Promise<Map<SceneKind, SceneView>> {
  const views = new Map<SceneKind, SceneView>();
  const data = loaded.scenes;
  if (data === null) return views;
  const { job, timeline } = loaded;
  const kinds = new Set<SceneKind>();
  for (const clip of timeline.clips) if (clip.kind === 'scene') kinds.add(clip.scene);
  try {
    for (const kind of kinds) {
      const view = await createSceneView(job.look.scenes[kind], data, job.look.theme, {
        background: loaded.play.play.data.backgroundUrl,
        avatar: loaded.avatarUrl,
      });
      view.layout({ width: job.video.width, height: job.video.height });
      views.set(kind, view);
    }
  } catch (error) {
    for (const view of views.values()) view.destroy();
    throw error;
  }
  return views;
}

export async function createFrameRenderer(loaded: LoadedExport): Promise<FrameRenderer> {
  const { job } = loaded;
  const look = job.look.gameplay;
  const { data, rules } = loaded.play.play;
  const colours = playedBeatmapColours(data.parsed.colours, look);
  // The canvas needs a place in the page; the window is small and never shown.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden';
  document.body.append(host);
  let game: GameRenderer | null = null;
  try {
    await loadHudFont();
    game = await GameRenderer.create({
      container: host,
      frame: { width: job.video.width, height: job.video.height },
      fixedSize: true,
      beatmap: data.beatmap,
      hitWindows: rules.hitWindows(data.beatmap.difficulty),
      skin: data.skin,
      comboColours: resolveComboColours(colours.combo, data.skin.ini.colours.combo),
      sliderBorder: colours.sliderBorder,
      sliderTrackOverride: colours.sliderTrackOverride,
      backgroundUrl: data.backgroundUrl,
      options: {
        hidden: hasMod(rules.mods, 'HD'),
        backgroundDim: look.backgroundDim,
        cursorSize: look.cursorSize,
        automaticCursorSize: look.automaticCursorSize,
        hideHit300: look.hideHit300,
      },
      video: { layout: job.look.layout, theme: job.look.theme, spans: job.timeline },
    });
    const scenes = await createScenes(loaded);
    return new ExportFrameRenderer(loaded, host, game, scenes);
  } catch (error) {
    game?.destroy();
    host.remove();
    throw error;
  }
}
