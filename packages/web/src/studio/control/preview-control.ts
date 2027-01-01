/**
 * The studio's preview as the studio uses it: the picture and the sound (`PreviewHost`), and the
 * player's commands and frame loop it takes over while the studio is open (`TransportDelegate`):
 * play, pause, the frame and jump steps, a click or drag on the player's timeline all act on the
 * video in video time. It also gives the boxes the elements are drawn in, and the range a loop plays.
 */

import type { BoardQuery, CardPlaceJudge, LayoutRect, SceneData } from '@ord/core';
import { UndrawnLog } from '../../render/pack/undrawn.ts';
import { cardPlaceJudge } from '../../scenes/card-places.ts';
import { timelineEnd } from '@ord/core/edit';
import type { TransportDelegate } from '../../playback/transport.ts';
import { playTimeOf } from '../monitor/frame-name.ts';
import type { PlanSource } from '../preview/plan-source.ts';
import type { FramePicture } from '../preview/frame-picture.ts';
import { PreviewHost } from '../preview/preview-host.ts';
import type { MeterReading } from '../preview/level-bank.ts';
import { loudnessMemory } from '../preview/loudness-memory.ts';
import type { LoudnessMemory } from '../preview/loudness-memory.ts';
import { LoudnessStatus } from '../preview/loudness-status.ts';
import type { MixLoop } from '../preview/preview-mix.ts';
import type { StudioConfig } from './config.ts';
import type { StudioPlayhead } from './playhead.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { soundSkinsOf } from '../../project/skin-replacement.ts';
import { absentSkin } from '../../skin/absent-skins.ts';
import { videoTimeOfBeatmap } from '../timeline/playhead.ts';
import type { ScenesLoad } from '../preview/scene-asks.ts';

/**
 * The range a loop plays for the marks `inOut` on a time line of `end` ms. A mark past the end (the
 * time line got shorter, say after a ripple delete) is held at the end, so the loop never runs
 * beyond the video.
 */
export function loopWithin(
  inOut: { readonly in: number | null; readonly out: number | null },
  end: number,
): MixLoop | null {
  const from = inOut.in ?? 0;
  const to = Math.min(inOut.out ?? end, end);
  return to > from ? { in: from, out: to } : null;
}

/** What the studio's preview needs of the studio that owns it. */
export interface PreviewOwner {
  readonly config: StudioConfig;
  readonly state: StudioState;
  readonly plans: PlanSource;
  readonly playhead: StudioPlayhead;
  /** Whether the studio is open. */
  open(): boolean;
  /** Whether the Loop button is on. */
  looping(): boolean;
  /** The audio tracks soloed in the timeline. */
  solo(): ReadonlySet<string>;
  /** The gain the preview plays at: the listening volume, 0 while it is muted. */
  listenGain(): number;
  /** Moves the playhead to video time `ms` and redraws what depends on it. */
  seekVideo(ms: number, how?: 'jump' | 'drag'): void;
  /** Moves the playhead to the next (1) or previous (-1) marker the timeline shows; false when none. */
  jumpToMarker(direction: 1 | -1): boolean;
  /** Fits the monitor's layer to the picture (the preview's canvas came or went). */
  place(): void;
  /** The play's scene data was made: what the studio shows of it (a card's board mark) is drawn again. */
  sceneDataMade(): void;
  /** The preview met a clip its style could not draw: what says so is drawn again. */
  undrawnFound(): void;
}

export class StudioPreview {
  private readonly studio: PreviewOwner;
  private host: PreviewHost;
  /** What the preview has measured of the mix's loudness (it outlives the host, which is made again with the video's size). */
  readonly loudness = new LoudnessStatus();
  private readonly undrawn = new UndrawnLog();
  /** The log's `version` the studio was last told of. */
  private toldUndrawn = 0;
  /** What was measured of the loudness of earlier mixes, with the project's own (it outlives the host as well). */
  private readonly memory: LoudnessMemory;
  /** Whether it has the player's commands (it is made and the studio is open). */
  private delegated = false;
  /** The beatmap time of the play the playhead is in. */
  private beatmapTime: number;
  private readonly delegate: TransportDelegate;

  constructor(studio: PreviewOwner) {
    this.studio = studio;
    this.beatmapTime = studio.config.range.start;
    const { state } = studio;
    this.memory = loudnessMemory(state, () =>
      soundSkinsOf(state.timeline).every((id) => absentSkin(id) === null),
    );
    this.host = this.make();
    this.delegate = this.makeDelegate();
  }

  private make(): PreviewHost {
    const { config, state } = this.studio;
    return new PreviewHost({
      stage: config.stage,
      state,
      facts: config.facts.first,
      playback: () => {
        const current = config.controller.current;
        return current === null
          ? null
          : {
              parts: config.parts(),
              session: current.session,
              songUrl: config.songUrl,
              others: config.others,
            };
      },
      prefs: () => config.prefs(),
      listenGain: () => this.studio.listenGain(),
      scenes: () => config.scenes.playScenes(),
      cardPlaces: () => this.cardPlaces(),
      sceneDataMade: () => this.studio.sceneDataMade(),
      solo: () => this.studio.solo(),
      loudness: this.loudness,
      loudnessMemory: this.memory,
      undrawn: this.undrawn,
      loop: () => this.loopRange(),
      seekPlayhead: (ms) => this.studio.seekVideo(ms),
      toast: (message, kind) => config.toast(message, kind),
      changed: () => this.changed(),
    });
  }

  /** The range a loop plays now, or null for no loop. */
  private loopRange(): MixLoop | null {
    if (!this.studio.looping()) return null;
    return loopWithin(this.studio.state.project.inOut, timelineEnd(this.studio.state.timeline));
  }

  // ---- What the studio reads --------------------------------------------------------------

  get ready(): boolean {
    return this.host.ready;
  }

  get playing(): boolean {
    return this.host.playing;
  }

  get canvas(): HTMLCanvasElement | null {
    return this.host.canvas;
  }

  /** The element the picture is in (the monitor's zoom scales and moves it). */
  get picture(): HTMLElement {
    return this.host.picture;
  }

  /** Frames not drawn in the last second because the computer was behind. */
  get dropped(): number {
    return this.host.dropped;
  }

  /** While play waits for the loudness gain: how far the measure is (null: unknown); null when it does not wait. */
  get loudnessWait(): { readonly progress: number | null } | null {
    return this.host.loudnessWait;
  }

  /** How far the exact frame being drawn is, 0–1; null when none is. */
  get exactProgress(): number | null {
    return this.host.exactProgress;
  }

  /** The peaks of the sound being heard; null while nothing sounds. */
  levels(): MeterReading | null {
    return this.host.levels();
  }

  /** Measures the whole mix again ("Analyze now"). */
  analyzeLoudness(): void {
    this.host.analyzeLoudness();
  }

  /** The preview's time: video ms. */
  get time(): number {
    return this.host.time;
  }

  /** The lines of the text element `id` as drawn; null when the preview does not have them (the player's are used then). */
  textLines(id: string): LayoutRect[] | null {
    return this.host.ready ? this.host.textLines(id) : null;
  }

  /** The play's scene data, once the preview has it (the style tiles of the cards show it). */
  sceneData(): SceneData | null {
    return this.host.ready ? this.host.sceneData() : null;
  }

  /** The second play's, in a video of two. */
  secondSceneData(): SceneData | null {
    return this.host.ready ? this.host.secondSceneData() : null;
  }

  /** The play's scene data ranked among the board `query` names (a card's own Data); null before. */
  sceneDataFor(query: Readonly<BoardQuery>): SceneData | null {
    return this.host.ready ? this.host.sceneDataFor(query) : null;
  }

  wantScenes(): void {
    this.host.wantScenes();
  }

  scenesLoad(): ScenesLoad {
    return this.host.scenesLoad;
  }

  /**
   * Whether a card draws the play's place, from the play's scene data once the preview has made
   * it, and until then as it was worked out when the playback loaded its boards; undefined when
   * neither is known (every card then counts as drawing it).
   */
  cardPlaces(): CardPlaceJudge | undefined {
    const data = this.sceneData();
    if (data !== null) return cardPlaceJudge(data);
    return this.studio.config.controller.current?.session.widgetFeed?.cardPlaces;
  }

  /** Fits the canvas into the stage. */
  fit(): void {
    this.host.fit();
  }

  play(): void {
    this.host.play();
  }

  pause(): void {
    this.host.pause();
  }

  seek(ms: number): void {
    this.host.seek(ms);
  }

  /** Pauses and draws the video's frame where the preview is, as the export draws it; null before the preview is made. */
  framePicture(): { readonly ms: number; readonly picture: Promise<FramePicture | null> } | null {
    this.host.pause();
    if (!this.host.ready) return null;
    const ms = this.host.time;
    return { ms, picture: this.host.framePicture(ms) };
  }

  /** The project changed (an edit, a file): the picture and the sound follow from the next frame. */
  projectChanged(): void {
    this.host.changed();
  }

  /**
   * The boxes the elements are drawn in: the player's renderer's, which the studio keeps up to date
   * with every edit, and for an element that has none there (it shows in the scenes only) and no
   * rectangle of its own, the box the preview works out for its style's place.
   */
  boxes(): ReadonlyMap<string, LayoutRect> {
    const drawn = this.studio.config.boxes();
    const own = this.host.resolvedRects;
    if (own.size === 0) return drawn;
    const boxes = new Map(drawn);
    for (const [key, box] of own) if (!boxes.has(key)) boxes.set(key, box);
    return boxes;
  }

  /** What the preview could not draw of `clip`, as it is now. */
  undrawnOf(clip: Parameters<UndrawnLog['of']>[0]): ReturnType<UndrawnLog['of']> {
    return this.undrawn.of(clip);
  }

  // ---- Opening and closing ----------------------------------------------------------------

  /** The studio opened: the preview is shown (made the first time). */
  open(): void {
    this.host.setVisible(true);
    this.changed();
  }

  /** The studio closed: the preview is hidden and paused, the player's playback goes where the playhead is, and it has its commands back. */
  close(): void {
    this.host.setVisible(false);
    this.studio.playhead.syncPlayer();
    this.studio.config.controller.setDelegate(null);
    this.delegated = false;
  }

  /** The preview is made, or its position or state changed: it takes the player's commands, and shows. */
  private changed(): void {
    if (!this.studio.open()) return;
    const { controller } = this.studio.config;
    if (this.host.ready && !this.delegated) {
      this.delegated = true;
      controller.pause();
      controller.setDelegate(this.delegate);
      this.studio.playhead.adoptPlayer(this.studio.config.controller.current?.session.time ?? 0);
    }
    this.studio.place();
    if (this.toldUndrawn === this.undrawn.version) return;
    this.toldUndrawn = this.undrawn.version;
    this.studio.undrawnFound();
  }

  // ---- The player's commands --------------------------------------------------------------

  private makeDelegate(): TransportDelegate {
    const { config } = this.studio;
    const { state, playhead } = this.studio;
    /** Moves to the video time of beatmap time `time`, paused (a click or drag on the player's timeline). */
    const seekBeatmap = (time: number): void => {
      const at = videoTimeOfBeatmap(state.timeline, time);
      if (at !== null) this.studio.seekVideo(at);
    };
    let resume = false;
    let scrubbedFrom = 0;
    return {
      playing: () => this.host.playing,
      beatmapTime: () => this.beatmapTime,
      playPause: () => this.host.toggle(),
      pause: () => this.host.pause(),
      step: (action) => {
        if (action.type === 'jump') {
          this.studio.seekVideo(playhead.time + action.ms);
          return;
        }
        if (this.host.playing) {
          config.toast('Pause first to step frames.');
          return;
        }
        this.studio.seekVideo(playhead.time + action.frames * config.frameMs());
      },
      jumpToMarker: (direction) => {
        if (!this.studio.jumpToMarker(direction)) return false;
        this.host.pause();
        return true;
      },
      seekTo: (time) => {
        this.host.pause();
        seekBeatmap(time);
      },
      scrubStart: () => {
        resume = this.host.playing;
        scrubbedFrom = playhead.time;
        this.host.pause();
      },
      scrub: (time) => seekBeatmap(time),
      scrubEnd: () => {
        if (resume) this.host.play();
        resume = false;
      },
      scrubTakeBack: () => {
        this.studio.seekVideo(scrubbedFrom, 'drag');
        if (resume) this.host.play();
        resume = false;
      },
      frame: () => {
        this.frame();
        return {
          time: this.beatmapTime,
          playing: this.host.playing,
          clock: { time: playhead.time, end: timelineEnd(state.timeline) },
        };
      },
    };
  }

  /** The listening volume or its mute changed: the output takes it up at once. */
  volumeChanged(): void {
    this.host.volumeChanged();
  }

  /** One animation frame while the studio plays the video: the preview, the playhead. */
  private frame(): void {
    const { config, plans, playhead } = this.studio;
    if (this.host.stale()) {
      // The frame rate or the playback changed: what the picture was made for is gone.
      this.host.dispose();
      this.loudness.set({ state: 'none' });
      config.controller.setDelegate(null);
      this.delegated = false;
      this.host = this.make();
      this.host.setVisible(this.studio.open());
      return;
    }
    this.host.tick();
    playhead.follow();
    const plan = plans.at(playhead.time);
    const time = plan === null ? null : playTimeOf(plan);
    if (time !== null) this.beatmapTime = time;
  }

  dispose(): void {
    this.host.dispose();
    this.studio.config.controller.setDelegate(null);
  }
}
