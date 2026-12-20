/**
 * The studio's preview, put together: the canvas the video's frames are drawn on (`PreviewRenderer`),
 * the sound (`PreviewAudio`, `PreviewMix`) and the transport that plays them
 * (`PreviewTransport`), made from the playback the studio is on and the project it edits. The
 * monitor shows its canvas in place of the player's while the studio is open, so what is on the
 * monitor is the video: the same plan and the same compositor as the export, and the plan the
 * export mixes, heard.
 *
 * It is made when the studio first opens (the playback is loaded by then) and follows the project:
 * `changed()` says it did, and the next animation frame makes the picture and the sound follow.
 */

import { installedPacks } from '../../render/pack/installed-packs.ts';
import type { LayoutRect, SceneData } from '@ord/core';
import { primaryPlayfieldLook, timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { assetName, hasAsset, knownAssets, layoutAssets } from '../../assets/asset-catalogue.ts';
import { styledClipsOf } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { windowAssetMedia } from '../../render/media/asset-media.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { PlaybackSession } from '../../playback/session.ts';
import { resultHud } from '../../playback/result-hud.ts';
import type { HudState } from '../../render/types.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { ToastKind } from '../../messages.ts';
import type { PlayScenes } from './play-scenes.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { MeterReading } from './level-bank.ts';
import type { LoudnessStatus } from './loudness-status.ts';
import { trace } from '../../audio/capture/audio-capture.ts';
import { PreviewAudio } from './preview-audio.ts';
import type { PreviewSound } from './preview-audio.ts';
import { PreviewMix } from './preview-mix.ts';
import type { LoudnessMemory } from './loudness-memory.ts';
import type { MixLoop, MixProject } from './preview-mix.ts';
import type { PreviewProject, PreviewScenes } from './preview-renderer.ts';
import { PreviewScreen } from './preview-screen.ts';
import { RestTimer } from './rest-timer.ts';
import { SceneAsks } from './scene-asks.ts';
import { needsSceneData } from './scene-need.ts';
import { PreviewTransport } from './preview-transport.ts';
import { currentDisplayRate, previewRateOf } from './display-rate.ts';
import { videoKey } from './video-key.ts';
import { exposePreviewHook } from './test-hook.ts';

/** The tallest picture the preview draws, pixels: a video taller than this is drawn smaller. */
export const PREVIEW_MAX_HEIGHT = 1080;

/** What the host draws from: a loaded playback. */
export interface PreviewPlayback {
  readonly parts: PlayParts;
  readonly session: Pick<PlaybackSession, 'events' | 'widgetFeed' | 'widgetSources' | 'result'>;
  /** The beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
}

export interface PreviewHostConfig {
  /** The element the picture is shown in (the canvas goes in it). */
  readonly stage: HTMLElement;
  readonly state: StudioState;
  readonly facts: Readonly<PlayFacts>;
  /** The playback to draw; null until it is loaded. */
  playback(): PreviewPlayback | null;
  /** The player's settings now. */
  prefs(): Prefs;
  /** The gain the preview plays at: the listening volume, 0 while it is muted. */
  listenGain(): number;
  /**
   * The play's scene data, asked for when the time line shows scenes: the same answer until the
   * boards it ranks the play among change, then made again.
   */
  scenes(): Promise<PlayScenes | null>;
  /** Called when the scene data has been made and `sceneData()` gives it (what the studio draws from it follows). */
  sceneDataMade?(): void;
  /** The audio tracks soloed in the timeline. */
  solo(): ReadonlySet<string>;
  /** Where the loudness the preview measures is kept, for the mixer. */
  readonly loudness: LoudnessStatus;
  /** The loudness measured for earlier mixes, and the project file's. */
  readonly loudnessMemory?: LoudnessMemory;
  /** The range a loop plays, or null for no loop. */
  loop(): MixLoop | null;
  /** Moves the studio's playhead (and the preview with it) to video `ms`, as a click on the ruler does (the test hook uses it). */
  seekPlayhead(ms: number): void;
  toast(message: string, kind?: ToastKind): void;
  /** What the studio shows of the preview changed (its position, whether it plays, what is on show). */
  changed(): void;
}

/** The size the video is drawn at: its own, or the same shape at `PREVIEW_MAX_HEIGHT` when taller. */
function previewSize(video: { width: number; height: number }): {
  width: number;
  height: number;
} {
  if (video.height <= PREVIEW_MAX_HEIGHT) return { width: video.width, height: video.height };
  const scale = PREVIEW_MAX_HEIGHT / video.height;
  // An even width, as the video's own sizes are.
  return { width: Math.round((video.width * scale) / 2) * 2, height: PREVIEW_MAX_HEIGHT };
}

/** How long after the project is shown its scene data is asked for, ms: the first pictures come first. */
const PREPARE_SCENES_MS = 1500;

/** How long the project rests before the loudness is measured for it, ms. */
const MEASURE_REST_MS = 300;

export class PreviewHost {
  private readonly config: PreviewHostConfig;
  private readonly holder: HTMLElement;
  private renderer: PreviewScreen | null = null;
  private transport: PreviewTransport | null = null;
  private sound: PreviewSound | null = null;
  private mix: PreviewMix | null = null;
  /** Has the loudness measured once the project has rested after an edit. */
  private readonly measureRest = new RestTimer(MEASURE_REST_MS, () => this.measureNow(false));
  private starting = false;
  private dirty = true;
  private visible = false;
  /** What the picture was made for: a change of any of these makes it again. */
  private made: { video: string; fps: number; session: unknown } | null = null;
  private scenes: PreviewScenes | null = null;
  private readonly asks = new SceneAsks({
    ask: () => this.config.scenes(),
    visible: () => this.visible,
    disposed: () => this.disposed,
    took: (made) => this.takeScenes(made),
  });
  /** The scene data came: the renderer takes it at the next frame, without the project being edited. */
  private scenesArrived = false;
  /** Waits to ask for the scene data once the project is shown (see `prepareScenes`). */
  private preparing: ReturnType<typeof setTimeout> | null = null;
  /** Whether the clips of the project last looked at have a card or a failure effect. */
  private needsScenes = false;
  /** The installed packs the picture was last made for: a pack installed or removed makes it again. */
  private packs = installedPacks();
  private result: { sources: unknown; session: unknown; value: HudState } | null = null;
  private unexpose: () => void = () => {};
  private unsubscribeMedia: () => void = () => {};
  /** Time every draw takes more than it needs, ms: only the tests set it (`slowDraw`). */
  private slowedBy = 0;
  /** Time every mixing takes more than it needs, ms: only the tests set it (`slowMix`). */
  private mixSlowedBy = 0;
  /** Time each frame an exact draw goes through takes more than it needs, ms: only the tests set it (`slowWarmUp`). */
  private warmSlowedBy = 0;
  /** The skin problems told already (the quick and the exact renderer find the same ones). */
  private readonly told = new Set<string>();
  private volumeAt = 0;
  /** The gain the output was set to last. */
  private listened = 1;
  private disposed = false;
  /** The rate the preview draws at: the display's, whatever the export's is. */
  private fps = 60;
  private lostReported = false;

  constructor(config: PreviewHostConfig) {
    this.config = config;
    this.holder = el('div', { class: 'preview-holder', attrs: { 'data-preview': 'holder' } });
    this.holder.hidden = true;
    config.stage.append(this.holder);
  }

  /** The element the picture's canvas is in: the monitor scales and moves it to zoom and pan. */
  get picture(): HTMLElement {
    return this.holder;
  }

  /** The canvas the video is drawn on; null before the preview is ready. */
  get canvas(): HTMLCanvasElement | null {
    return this.renderer?.canvas ?? null;
  }

  /** Whether the preview is made and shown. */
  get ready(): boolean {
    return this.transport !== null && this.visible;
  }

  get playing(): boolean {
    return this.transport?.playing ?? false;
  }

  /**
   * While play waits for the loudness gain of the sound to be known: how far the measure of the
   * mix is, 0–1 (null while that is not known); null when play does not wait.
   */
  get loudnessWait(): { readonly progress: number | null } | null {
    if (this.transport?.waitingForGain !== true) return null;
    const reading = this.config.loudness.reading;
    return { progress: reading.state === 'measuring' ? reading.progress : null };
  }

  /** Where the preview is, video ms. */
  get time(): number {
    return this.transport?.time ?? 0;
  }

  /** The frame on the picture; -1 before any. */
  get frame(): number {
    return this.transport?.frame ?? -1;
  }

  /**
   * Whether the project, the installed packs or the scene data changed since the picture was
   * made: the next frame draws it again, and until then the picture on show is about to go.
   */
  private get unfollowed(): boolean {
    return this.dirty || this.scenesArrived || installedPacks() !== this.packs;
  }

  /**
   * Whether the picture is exactly the video's frame (it is paused and drawn in full, for the
   * project as it is: an edit not yet followed by a frame makes it not so at once).
   */
  get exact(): boolean {
    return !this.unfollowed && (this.transport?.exact ?? false) && this.renderer?.waiting === false;
  }

  /**
   * Whether the scene data and the views made from it are there, or the clips need none: what
   * `prepareScenes` works towards. For the tests, which must not measure a run-up it lands in.
   */
  get scenesPrepared(): boolean {
    if (!this.needsScenes) return true;
    return (
      this.scenes !== null &&
      !this.asks.asking &&
      !this.scenesArrived &&
      this.renderer?.scenesPrepared === true
    );
  }

  /** Whether the picture shows a card whose data is still on its way. */
  get waiting(): boolean {
    return this.renderer?.waiting ?? false;
  }

  /** The frame rate the preview was made at. */
  get rate(): number {
    return this.fps;
  }

  /** Frames not drawn in the last second because the computer was behind. */
  get dropped(): number {
    return this.transport?.dropped ?? 0;
  }

  /** How far the exact frame being drawn is, 0–1; null when none is (or it is a short wait). */
  get exactProgress(): number | null {
    return this.transport?.exactProgress ?? null;
  }

  /** Makes every draw take `ms` more (the end-to-end tests use it to stand in for a slow computer). */
  slowDraw(ms: number): void {
    this.slowedBy = ms;
  }

  /**
   * Makes each frame an exact draw goes through take `ms` more (the tests use it to stand in for a
   * long project on a slow computer: the draw then takes at least that long for each frame, however
   * fast the computer is). The time is spent whenever the draw asks whether the caller has moved
   * on (`abandon`), which `FrameRun` does once before each frame it goes through (the `stop` of
   * its `LoopControl`) and once for each run of frames its search for the start looks at; it is
   * per frame only because the draw asks that often, so a draw that asked less often would take
   * less.
   */
  slowWarmUp(ms: number): void {
    this.warmSlowedBy = ms;
  }

  /** Makes every mixing of the sound take `ms` more (the tests use it to stand in for a long video's sound being read). */
  slowMix(ms: number): void {
    this.mixSlowedBy = ms;
  }

  /** Loses the WebGL context of the picture (the end-to-end tests check that it is made again). */
  loseContext(): void {
    this.canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  }

  /** The play's scene data, once the preview has asked for it (the cards read it); null before. */
  sceneData(): SceneData | null {
    return this.scenes?.data ?? null;
  }

  /** The lines of the text element `id` as the picture drew them; null for none. */
  textLines(id: string): LayoutRect[] | null {
    return this.renderer?.textLines(id) ?? null;
  }

  /** Whether the preview has a sound (the computer has an audio output), and where it is, video ms. */
  get audio(): {
    readonly on: boolean;
    readonly ms: number | null;
    readonly starved: boolean;
    readonly gain: number;
    /** The loudness normalisation's gain the sound was told (1: none). */
    readonly normalization: number;
  } {
    const sound = this.sound;
    return {
      on: sound !== null,
      ms: sound?.videoMs() ?? null,
      starved: sound?.starved ?? false,
      gain: this.listened,
      normalization: this.mix?.gain ?? 1,
    };
  }

  /** The peaks of the sound being heard (the mixer's meters); null while nothing sounds. */
  levels(): MeterReading | null {
    return this.sound?.levels() ?? null;
  }

  /** The most playbacks the preview holds at once (see `PreviewRenderer.sessions`). */
  get sessions(): number {
    return this.renderer?.sessions ?? 0;
  }

  /** The boxes the clips without their own rectangle are drawn in; empty until the first draw. */
  get resolvedRects(): ReadonlyMap<string, LayoutRect> {
    return this.renderer?.resolvedRects ?? new Map();
  }

  /** Shows the picture (the studio is open) or hides it; makes it the first time. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.holder.hidden = !visible;
    this.config.stage.toggleAttribute('data-preview-on', visible && this.renderer !== null);
    if (visible) {
      void this.start();
      // Asked for again if the studio was left before the data was, or before it was made again.
      if (this.needsScenes) this.armPrepare();
      this.asks.shown();
    } else {
      this.transport?.pause();
      // A preview that is not shown asks the website nothing: the player, or an export, may be
      // running meanwhile, and its asks are the ones that count.
      this.disarmPrepare();
    }
  }

  /** The project changed: the picture and the sound follow from the next frame. */
  changed(): void {
    this.dirty = true;
  }

  // ---- Making it -----------------------------------------------------------------------

  private async start(): Promise<void> {
    if (this.starting || this.disposed || this.transport !== null) return;
    const playback = this.config.playback();
    if (playback === null) return;
    this.starting = true;
    trace('preview', 'preview made');
    // What is made on the way, to be released when the start fails before the host holds it.
    const made: { screen: PreviewScreen | null; sound: PreviewSound | null } = {
      screen: null,
      sound: null,
    };
    try {
      const prefs = this.config.prefs();
      const video = prefs.export.video;
      const size = previewSize(video);
      // The setting "Preview frame rate"; one that follows the display uses the rate measured from
      // the boot on (60 until it is known), and a later change of it makes the preview again
      // (`stale`).
      this.fps = this.chosenRate();
      const project = this.projectOf();
      const feed = playback.session.widgetFeed;
      const renderer = await PreviewScreen.create({
        container: this.holder,
        play: playback.parts,
        widgets: feed ?? { sources: playback.session.widgetSources },
        facts: this.config.facts,
        look: primaryPlayfieldLook(this.config.state.timeline),
        size,
        videoSize: { width: video.width, height: video.height },
        motionBlur: video.motionBlur,
        fps: this.fps,
        project,
        onProblem: (message) => {
          if (this.told.has(message)) return;
          this.told.add(message);
          this.config.toast(message, 'warning');
        },
      });
      made.screen = renderer;
      if (this.disposed) {
        renderer.dispose();
        return;
      }
      // Fitted before anything is awaited: the canvas is on show at its own pixel size until then.
      this.fitCanvas(renderer.canvas);
      const sound = await this.makeSound();
      made.sound = sound;
      if (this.disposed) {
        sound?.dispose();
        renderer.dispose();
        return;
      }
      // Without a sound nothing is measured: the mixer says so instead of waiting. (Not from a
      // host that was replaced: the reading belongs to the one that replaced it.)
      if (sound === null) this.config.loudness.set({ state: 'unavailable' });
      const mix =
        sound === null
          ? null
          : new PreviewMix(
              sound,
              {
                play: playback.parts,
                events: playback.session.events,
                songUrl: playback.songUrl,
              },
              () => this.mixProject(),
              this.config.loudness,
              this.config.loudnessMemory,
              (message) => this.config.toast(message, 'error'),
            );
      const transport = new PreviewTransport({
        picture: {
          draw: async (index, how) => {
            const slow = this.warmSlowedBy;
            // The loop asks whether the caller has moved on once for each frame it goes through.
            const burn = (): boolean => {
              const until = performance.now() + slow;
              while (performance.now() < until);
              return how.abandon();
            };
            const outcome = await renderer.draw(index, slow > 0 ? { ...how, abandon: burn } : how);
            // The tests make the computer slow to see what the preview does when it is.
            const until = performance.now() + this.slowedBy;
            while (performance.now() < until);
            return outcome;
          },
        },
        mixing: {
          begin: async (ms, mode, loop) => {
            if (this.mixSlowedBy > 0) await new Promise((r) => setTimeout(r, this.mixSlowedBy));
            await mix?.begin(ms, mode, loop);
          },
        },
        sound,
        gainKnown: () => mix?.gainKnown ?? true,
        now: () => performance.now(),
        duration: () => timelineEnd(this.config.state.timeline),
        frameMs: () => 1000 / this.fps,
        changed: () => this.config.changed(),
        drawFailed: () => {
          this.config.toast('The preview could not draw this frame.', 'error');
        },
        soundFailed: (error) => {
          console.error('The preview could not mix the sound:', error);
          this.config.toast(
            'The sound of the preview could not be mixed; it plays without.',
            'error',
          );
        },
      });
      renderer.onViews = () => transport.invalidate();
      renderer.onSkins = () => transport.invalidate();
      // A picture or a frame of a video that was not decoded when the frame was drawn shows on a new draw.
      const stopMedia = windowAssetMedia().subscribe(() => {
        if (!transport.playing || transport.waitingForGain) transport.invalidate();
      });
      // The storyboard's pictures arrive as they are needed; what does not fit the memory is told once.
      const pictures = playback.parts.data.storyboard?.textures;
      let told: string | null = null;
      const stopStoryboard =
        pictures?.subscribe(() => {
          if (!transport.playing || transport.waitingForGain) transport.invalidate();
          if (pictures.problem !== null && pictures.problem !== told) {
            this.config.toast(pictures.problem, 'error');
          }
          told = pictures.problem;
        }) ?? (() => {});
      // Rows that have no picture to wait for (a library replay's) arrive with the boards alone.
      const stopBoards =
        feed?.onBoardsChange(() => {
          if (!transport.playing || transport.waitingForGain) transport.invalidate();
          // The cards rank the play among the boards: their data is made again.
          this.asks.boardsChanged();
        }) ?? (() => {});
      this.unsubscribeMedia = () => {
        stopMedia();
        stopStoryboard();
        stopBoards();
      };
      renderer.onNeedScenes = () => this.asks.first();
      this.renderer = renderer;
      this.transport = transport;
      this.sound = sound;
      this.mix = mix;
      // The host holds them from here on (`dispose` releases them).
      made.screen = null;
      made.sound = null;
      this.made = { video: videoKey(video), fps: this.fps, session: playback.session };
      this.unexpose = exposePreviewHook(
        this,
        () => 1000 / this.fps,
        (ms) => this.config.seekPlayhead(ms),
      );
      this.config.stage.toggleAttribute('data-preview-on', this.visible);
      this.volumeChanged();
      this.dirty = true;
      this.config.changed();
    } catch (error) {
      made.sound?.dispose();
      made.screen?.dispose();
      console.error('The preview could not be started:', error);
      this.config.toast('The preview could not be started.', 'error');
    } finally {
      this.starting = false;
    }
  }

  /** The sound of the preview; null when the computer has no audio output to make it on. */
  private async makeSound(): Promise<PreviewSound | null> {
    try {
      return await PreviewAudio.create(this.config.listenGain());
    } catch (error) {
      console.warn('The preview has no sound:', error);
      this.config.toast(
        'The preview has no sound: this computer has no audio output to play it on.',
        'warning',
      );
      return null;
    }
  }

  // ---- Following the project --------------------------------------------------------------

  /** The video's look and the files of its elements, and which of them the library lacks. */
  private lookOf(): {
    timeline: EditTimeline;
    assets: ReturnType<typeof layoutAssets>;
    absent: Set<string>;
  } {
    const { timeline } = this.config.state;
    const assets = layoutAssets({ clips: styledClipsOf(timeline) }, knownAssets(), timeline);
    const absent = new Set(assets.filter((asset) => !hasAsset(asset.sha256)).map((a) => a.sha256));
    return { timeline, assets, absent };
  }

  private projectOf(): PreviewProject {
    const { timeline, assets, absent } = this.lookOf();
    return {
      timeline,
      assets,
      absent,
      offline: new Map([...absent].map((hash) => [hash, assetName(hash)])),
      result: this.resultOf(),
    };
  }

  /** What the elements show on a card (the play's result), made again only when the widgets' sources change. */
  private resultOf(): HudState {
    const session = this.config.playback()?.session;
    const sources = session?.widgetSources ?? null;
    if (
      this.result === null ||
      this.result.sources !== sources ||
      this.result.session !== session
    ) {
      const made = resultHud(session!.result, sources, this.config.facts.play.end);
      // In the same session, a result that says what the one before said stays the same object:
      // the renderer is made again for another result (its element layers and frames), not for
      // one made again as a board answered. Another session has sources of its own (the text of a
      // result leaves out what its functions and maps hold), so its result is never the old one.
      const kept = this.result;
      const same =
        kept !== null &&
        kept.session === session &&
        this.resultText(kept.value) === JSON.stringify(made);
      this.result = { sources, session, value: same ? kept.value : made };
    }
    return this.result.value;
  }

  private readonly resultTexts = new WeakMap<HudState, string>();

  private resultText(value: HudState): string {
    let text = this.resultTexts.get(value);
    if (text === undefined) {
      text = JSON.stringify(value);
      this.resultTexts.set(value, text);
    }
    return text;
  }

  private mixProject(): MixProject {
    const prefs = this.config.prefs();
    const { timeline, absent } = this.lookOf();
    return {
      timeline,
      facts: this.config.facts,
      frameMs: 1000 / prefs.export.video.fps,
      offline: absent,
      solo: this.config.solo(),
      normalize: timeline.master.normalize ? timeline.master.targetLufs : null,
    };
  }

  /**
   * Has the loudness of the whole mix measured once the project has rested for a moment (a fader
   * being dragged changes it many times a second), whether the video plays or not.
   */
  private measureSoon(): void {
    if (this.mix !== null) this.measureRest.poke();
  }

  /** Measures the loudness now: of the project as it is, or again when `again` ("Analyze now"). */
  private measureNow(again: boolean): void {
    const mix = this.mix;
    if (mix === null || this.disposed) return;
    (again ? mix.analyze() : mix.refreshLoudness()).catch((error: unknown) => {
      // A host that was given up has closed the files the measure read.
      if (this.disposed) return;
      console.error('The preview could not measure the loudness:', error);
    });
  }

  /** Measures the whole mix again, though it was measured for the project as it is ("Analyze now"). */
  analyzeLoudness(): void {
    this.measureRest.cancel();
    this.measureNow(true);
  }

  /** Takes the listening gain up at the output (the user moved the slider or muted). */
  volumeChanged(): void {
    this.listened = this.config.listenGain();
    this.sound?.setVolume(this.listened);
  }

  /**
   * One animation frame: follows the project (the picture and the sound are made again for what
   * changed), then moves the transport. Cheap when nothing changed.
   */
  tick(): void {
    const transport = this.transport;
    const renderer = this.renderer;
    if (transport === null || renderer === null || !this.visible) return;
    const now = performance.now();
    if (installedPacks() !== this.packs) {
      this.packs = installedPacks();
      this.dirty = true;
    }
    // The listening volume is the gain at the output; it is not in the mix.
    if (now - this.volumeAt > 250) {
      this.volumeAt = now;
      this.volumeChanged();
    }
    transport.setLoop(this.config.loop());
    if (this.scenesArrived) {
      this.scenesArrived = false;
      renderer.sync(this.projectOf(), this.scenes);
      // The frame on show is drawn again only if it waited for them; an exact frame being worked
      // out for another one is not wiped by the data coming.
      if (renderer.waiting) transport.invalidate();
    }
    if (this.dirty) {
      this.dirty = false;
      const project = this.projectOf();
      renderer.sync(project, this.scenes);
      this.prepareScenes(project.timeline);
      transport.invalidate();
      transport.edited();
      // A new target is taken up at once; the measure itself waits for the project to rest.
      this.mix?.targetChanged();
      this.measureSoon();
    }
    // Play waits for the loudness: the edits are done (it was pressed after them), so the project
    // is claimed now and not once it has rested.
    if (transport.waitingForGain) this.measureRest.flush();
    transport.tick();
  }

  /**
   * Asks for the scene data soon after the project is shown, when its clips have a card or a
   * failure effect, so that the data and the views made from it are there before the playhead
   * gets to one: making them while the video plays into a card would stop the picture for as
   * long as it takes. (A frame that shows one before that still asks, see `SceneAsks.first`.)
   */
  private prepareScenes(timeline: EditTimeline): void {
    this.needsScenes = needsSceneData(timeline);
    if (this.needsScenes) this.armPrepare();
  }

  /** Waits to ask for the scene data, once, while the preview is shown. */
  private armPrepare(): void {
    if (this.preparing !== null || this.scenes !== null || !this.visible) return;
    this.preparing = setTimeout(() => {
      this.preparing = null;
      if (this.visible) this.asks.first();
    }, PREPARE_SCENES_MS);
  }

  private disarmPrepare(): void {
    if (this.preparing !== null) clearTimeout(this.preparing);
    this.preparing = null;
  }

  /** Takes the scene data `made`, the first or made again (a board changed). */
  private takeScenes(made: PlayScenes): void {
    const before = this.scenes;
    // Data that says what the data before said stays the same object: the panels that show it
    // (and the pointer resting on one) are drawn again only for data that is another.
    const unchanged = before !== null && JSON.stringify(before.data) === JSON.stringify(made.data);
    this.scenes = {
      data: unchanged ? before.data : made.data,
      dataFor: made.dataFor,
      avatarUrl: made.avatarUrl,
      covers: made.covers,
    };
    // Not an edit of the project: only cards and the failure effect read it.
    this.scenesArrived = true;
    if (!unchanged) this.config.sceneDataMade?.();
  }

  // ---- Commands --------------------------------------------------------------------------

  play(): void {
    this.transport?.play();
  }

  pause(): void {
    this.transport?.pause();
  }

  toggle(): void {
    if (this.transport?.playing === true) this.transport.pause();
    else this.transport?.play();
  }

  /** Moves the preview to video `ms`. */
  seek(ms: number): void {
    this.transport?.seek(ms);
  }

  /** Fits the canvas into the stage: as large as fits, in the video's shape. */
  fit(): void {
    const canvas = this.canvas;
    if (canvas !== null) this.fitCanvas(canvas);
  }

  private fitCanvas(canvas: HTMLCanvasElement): void {
    const box = this.config.stage.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return;
    const scale = Math.min(box.width / canvas.width, box.height / canvas.height);
    const width = `${Math.floor(canvas.width * scale)}px`;
    const height = `${Math.floor(canvas.height * scale)}px`;
    if (canvas.style.width !== width) canvas.style.width = width;
    if (canvas.style.height !== height) canvas.style.height = height;
  }

  /** The frame rate the preview draws at now: the user's choice, with the display's and the export's rates it may follow. */
  private chosenRate(): number {
    const { performance: perf, export: exported } = this.config.prefs();
    return previewRateOf(perf.previewRate, currentDisplayRate(), exported.video.fps);
  }

  /** Whether what the preview was made for no longer holds (the video's size or blur, the preview's rate, the playback, or the graphics). */
  stale(): boolean {
    const playback = this.config.playback();
    const made = this.made;
    if (made === null || playback === null) return false;
    if (this.renderer?.lost === true) {
      if (!this.lostReported) {
        this.lostReported = true;
        this.transport?.pause();
        console.error('The preview lost its WebGL context.');
        this.config.toast('The preview lost the graphics driver; it is made again.', 'warning');
      }
      return true;
    }
    return (
      made.video !== videoKey(this.config.prefs().export.video) ||
      made.fps !== this.chosenRate() ||
      made.session !== playback.session
    );
  }

  dispose(): void {
    this.disposed = true;
    this.disarmPrepare();
    this.measureRest.cancel();
    this.mix?.dispose();
    this.unexpose();
    this.unsubscribeMedia();
    this.transport?.dispose();
    this.sound?.dispose();
    this.renderer?.dispose();
    this.holder.remove();
    this.config.stage.removeAttribute('data-preview-on');
  }
}
