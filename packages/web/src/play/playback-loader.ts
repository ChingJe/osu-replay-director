/**
 * Loading the playback of the screen: the set-up of the session, the renderer and the sounds,
 * the player's bar, Auto's options, and the studio around the picture (`mount-studio.ts`); and
 * showing the playback once it is there.
 */

import { skipTargetTime } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { cursorPathOf } from '@ord/core/edit';
import type { PlayFacts, SkinEnvironment } from '@ord/core/edit';
import { mediaLengths } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { playFactsOf } from '../export/play-facts.ts';
import { modsWithSpeed, playerLabel } from '../library/replay-model.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { AutoGenerator } from '../playback/auto-generator.ts';
import { setUpPlayback } from '../playback/playback-setup.ts';
import type { PlaybackSetup } from '../playback/playback-setup.ts';
import { clampToTimeline } from '../playback/timeline-range.ts';
import { markersOf } from '../playback/timeline-markers.ts';
import type { MarkersContent } from '../playback/timeline-markers.ts';
import { projectVideoLook } from '../playback/video-look.ts';
import { lookOfOptions } from './project-look.ts';
import type { AutoSettings } from '../prefs/prefs.ts';
import type { LoadLook } from '../project/load-look.ts';
import { openedFirst } from '../project/project-files.ts';
import { openSettings } from '../settings/settings-screen.ts';
import { icon } from '../ui/icons.ts';
import { showLongNotice } from '../ui/long-notice.ts';
import { showToast } from '../ui/toast.ts';
import { PlayerFailure } from './player-failure.ts';
import { AutoModsVideo } from './auto-mods-video.ts';
import { AutoOptions } from './auto-options.ts';
import { pickerBaseOf } from '../playback/auto-mods-edit.ts';
import { PlayerSounds } from './player-sounds.ts';
import { setUpWithSkinFallback } from './skin-fallback.ts';
import { mountStudio } from './mount-studio.ts';
import { addBeatmapVideoToNewProject } from './new-project-video.ts';
import { addStoryboardToNewProject } from './new-project-storyboard.ts';
import { tellMadeInstead } from '../studio/versions/made-instead.ts';
import { comparePlay, opponentOf } from './compare-plays.ts';
import { loadOtherPlays } from './other-plays.ts';
import { PlayerPanel } from './player-panel.ts';
import { setScreenState } from './playback-chrome.ts';
import type { Loaded, PlayContext, Resume } from './playback-types.ts';
import {
  exposeEditHook,
  exposePlaybackHook,
  exposeProjectHook,
  exposeScheduleHook,
} from './test-hook.ts';
import { showSongNotice } from './song-notice.ts';
import { breakSpans, objectDensity } from './timeline-data.ts';

/** Bins of the timeline's density graph. */
const DENSITY_BINS = 160;

/** The markers of the play. Auto plays every object a 300: it has none (and never fails). */
function playMarkers(ctx: PlayContext, setup: PlaybackSetup): MarkersContent {
  return ctx.options.replay === null
    ? { markers: [], failTime: null, auto: true }
    : markersOf(setup.session.events);
}

function createPanel(ctx: PlayContext, setup: PlaybackSetup): PlayerPanel {
  const { data, range } = setup;
  const { controller, options } = ctx;
  return new PlayerPanel({
    range,
    density: objectDensity(data.beatmap, range, DENSITY_BINS),
    breaks: breakSpans(data.beatmap, range),
    markers: playMarkers(ctx, setup),
    speed: controller.speed,
    volume: ctx.volume,
    hudHidden: controller.hudHidden,
    handlers: {
      playPause: () => controller.playPause(),
      step: (action) => controller.step(action),
      scrubStart: () => controller.scrubStart(),
      scrub: (time) => controller.scrub(time),
      scrubEnd: () => controller.scrubEnd(),
      scrubTakeBack: () => controller.scrubTakeBack(),
      setSpeed: (speed) => controller.setSpeed(speed),
      setVolume: (next) => {
        ctx.volume = next;
        ctx.applyVolumes();
        options.onVolumeChange(next);
      },
      toggleHud: () => controller.toggleHud(),
      toggleFullscreen: () => ctx.fullScreen.toggle(),
      seekTo: (time) => controller.seekTo(time),
      jumpToMarker: (direction) => controller.jumpToMarker(direction),
    },
  });
}

/** The boxes drawn of the looks without a rect of their own (by look key), and the playfield's, as the edits need them. */
function studioBoxes(ctx: PlayContext): ReadonlyMap<string, LayoutRect> {
  return ctx.controller.current?.renderer.elementBoxes() ?? new Map();
}

/** Auto's cursor menu and options, regenerating the play on every change. */
function autoOptions(
  ctx: PlayContext,
  setup: PlaybackSetup,
  settings: AutoSettings,
  onCursor: (path: NonNullable<PlayFacts['cursor']>) => void,
): NonNullable<Loaded['auto']> {
  const generator = new AutoGenerator(setup.data.beatmap, setup.data.parsed, setup.rules.mods);
  const auto = new AutoOptions({
    settings,
    generator,
    picker: {
      base: () => pickerBaseOf(setup.data.parsed),
      beatmap: setup.data.parsed,
      video: new AutoModsVideo({
        data: setup.data,
        songLength: setup.songLength,
        skipIntro: () => ctx.look.skipIntro,
        timeline: () => ctx.project.state?.committed.timeline ?? null,
      }),
    },
    onMods: (next) => ctx.changeAutoMods(next),
    // Where a change goes is decided when it is made: the studio can open and close on this panel.
    onChange: (next) => ctx.changeAuto(next),
    onDrag: (next) => ctx.dragAuto(next),
    onFrames: (frames) => {
      ctx.controller.playAutoFrames(frames);
      onCursor(cursorPathOf(frames));
    },
    onPanel() {
      // The picture's area changes; the resize observer refits it.
      ctx.wake();
    },
  });
  return { options: auto, generator };
}

/** Sets the playback up and makes the studio of its project, which is opened with it when `opensStudio`. */
export async function loadPlayback(
  ctx: PlayContext,
  opensStudio: boolean,
): Promise<{
  loaded: Loaded;
  setup: PlaybackSetup;
  look: LoadLook;
  /** The skin environment the renderer was loaded with. */
  environment: SkinEnvironment;
}> {
  const { options, project, controller, chrome } = ctx;
  // A new project's look (the layout preset it starts from) is needed to draw the video.
  await project.ready();
  // The playback is the project's: its first clip's skin and what of the beatmap that leaves out,
  // its intro skip, and for an Auto play its mods (its time line is laid out for that play) and
  // cursor.
  const wanted = ctx.wanted();
  // The step of the history this load is for: the project may be at another one when it ends.
  const step = project.step;
  ctx.look = wanted.playback;
  const { auto } = wanted;
  await ctx.skins.look([wanted.target.skinId]);
  const { setup, skinId } = await setUpWithSkinFallback(
    wanted.target.skinId,
    (skin) =>
      setUpPlayback({
        target: { ...wanted.target, skinId: skin },
        replay: options.replay,
        auto: auto.cursor,
        autoMods: auto.mods,
        speed: controller.speed,
        renderer: ctx.rendererSettings,
        audio: options.output.context,
        master: options.master,
        music: ctx.music,
        notice: (message) => showToast(message, 'warning'),
        songNotice: showSongNotice,
        opensStudio,
      }),
    () => ctx.disposed,
  );
  const target = { ...wanted.target, skinId };
  const { data, replay, playedAt, rules, notices, bank, range, audioMissing } = setup;
  const release = (): void => {
    setup.session.stop();
    bank.dispose();
    setup.renderer.destroy();
  };
  if (ctx.disposed) {
    // Another mount took this one's place while it loaded: its play must not reach the project.
    release();
    throw new Error('The playback was replaced while it loaded.');
  }
  const others = await loadOtherPlays({
    wanted: wanted.others ?? [],
    target,
    beside: setup,
    beatmapMd5: options.beatmapMd5,
    skipIntro: ctx.look.skipIntro,
    timeline: () => project.state?.timeline ?? null,
    kept: () => project.website,
    known: (hash) => project.replayOf(hash),
    gone: () => ctx.disposed,
  }).catch((error: unknown) => {
    release();
    throw error;
  });
  if (ctx.disposed) {
    release();
    throw new Error('The playback was replaced while it loaded.');
  }
  const panel = createPanel(ctx, setup);
  const markers = playMarkers(ctx, setup);
  // Read through a getter: the project and the studio hold these facts when Auto makes a new play.
  let cursor = cursorPathOf(setup.parts().frames);
  const facts: PlayFacts = {
    ...playFactsOf(
      { data, rules, startTime: range.start, songLength: setup.songLength },
      ctx.look.skipIntro,
      markers.failTime,
      setup.session.record,
      setup.session.events,
    ),
    get cursor() {
      return cursor;
    },
  };
  // The look the play was loaded with: the facts depend on it (Skip intro, an Auto play's mods).
  const look = lookOfOptions({
    target: wanted.target,
    playback: ctx.look,
    replay: options.replay,
    auto,
    others: wanted.others,
  });
  // The project's time line for this play: kept, fitted to it, or new.
  const attached = project.attach(
    facts,
    () => ({
      mediaLengths: mediaLengths(),
      resolvedRects: studioBoxes(ctx),
    }),
    look,
    { step, wanted: () => lookOfOptions(ctx.wanted()) },
    others,
  );
  if (attached.origin === 'fitted') {
    showLongNotice('The timeline had parts outside this play; they were cut to fit it.');
  }
  if (attached.instead !== null) tellMadeInstead(attached.instead);
  // What of the layout preset's tracks the new time line could not have as the layout preset does.
  if (attached.notes.length > 0) showLongNotice(attached.notes.join(' · '));
  // The skins of the other clips, before anything of them is loaded.
  await ctx.skins.look();
  // Each game sound clip of the project hears its own skin's sounds, from the first moment: the
  // sample sets its clips need are loaded before the playback starts.
  const sounds = new PlayerSounds({
    bank,
    data,
    skinId: target.skinId,
    own: setup.hitSounds,
    facts: { first: facts, others },
    frameMs: () => project.frameMs(),
    timeline: () => project.state?.timeline ?? null,
    onProblem: (message) => showToast(message, 'warning'),
  });
  const failure =
    facts.play.failTime === null
      ? null
      : playerFailure(ctx, facts.play.failTime, facts.play.clockRate);
  setup.routeHitSounds(
    (time, part) => sounds.at(time, part),
    (time) => sounds.musicAt(time),
    (time) => failure?.songSpeedAt(time) ?? null,
  );
  await sounds.follow();
  const loaded: Loaded = {
    data,
    replay,
    playedAt,
    rules,
    notices,
    bank,
    sounds,
    failure,
    range,
    audioMissing,
    panel,
    studio: mountStudio({
      screen: chrome.screen,
      view: chrome.view,
      stage: chrome.stage,
      top: chrome.top,
      controlsAnchor: chrome.controlsAnchor,
      panel,
      controller,
      project: attached.state,
      setup,
      facts,
      replay: options.replay,
      others,
      opponent: opponentOf(ctx, { target, data, others }),
      target,
      markers,
      frameMs: () => project.frameMs(),
      timing: ctx.timing,
      skins: ctx.skins,
      skinOf: (environment) => ctx.skinOf(environment),
      prefs: () => ({ ...loadPrefs(), volume: ctx.volume }),
      setListenVolume: (listen) => {
        ctx.volume = { ...ctx.volume, listen };
        options.onVolumeChange(ctx.volume);
      },
      applyPrefs: (next) => ctx.applyPrefs(next),
      openSettings: (page) => openSettings(page),
      layout: {
        prefs: loadPrefs().studio,
        save: (layout) => options.onStudioLayoutChange(layout),
      },
      layoutPresets: options.layoutPresets,
      startSeed: ctx.startSeed,
      file: project.file,
      showInProjects: () => ctx.exit(project.play),
      ...(options.replay === null ? {} : { compare: () => comparePlay(ctx) }),
      showInLibrary: (tokens) => ctx.exit(undefined, tokens),
      toast: (message, kind) => showToast(message, kind),
      wake: () => ctx.wake(),
      syncLook: (open) => ctx.syncLook(open),
      onStudio: (open) => ctx.loaded?.auto?.options.setStudio(open),
    }),
    videoMap: attached.videoMap,
    auto: options.replay
      ? null
      : autoOptions(ctx, setup, auto, (path) => {
          cursor = path;
        }),
    facts,
    others,
    songLength: setup.songLength,
  };
  // A project made in place of an unusable one gets nothing by itself: its file must stay until an edit.
  const first = openedFirst(project.id);
  if ((first || attached.origin === 'new') && attached.instead === null) {
    addStoryboardToNewProject({
      state: attached.state,
      prefs: loadPrefs,
      layoutPresets: options.layoutPresets,
    });
    void addBeatmapVideoToNewProject({
      state: attached.state,
      data,
      prefs: loadPrefs,
      layoutPresets: options.layoutPresets,
      toast: (message, kind) => showToast(message, kind),
    });
  }
  const environment: SkinEnvironment = {
    skinId: target.skinId,
    ignoreBeatmapSkin: ctx.look.ignoreBeatmapSkin,
    ignoreBeatmapColours: ctx.look.ignoreBeatmapColours,
  };
  return { loaded, setup, look, environment };
}

/** Takes a loaded playback down. */
export function releasePlayback(
  target: Loaded,
  live: Pick<PlaybackSetup, 'session' | 'renderer'>,
): void {
  live.session.stop();
  target.auto?.options.dispose();
  target.auto?.generator.dispose();
  target.sounds.dispose();
  target.studio.destroy();
  target.panel.destroy();
  target.bank.dispose();
  live.renderer.destroy();
  // After the renderer, whose views drew them: the storyboard's pictures were loaded for this playback alone.
  target.data.storyboard?.textures.destroy();
}

/**
 * Puts a loaded playback on the screen and starts it: the controller takes the session and the
 * renderer, the title and the player's bar are filled in, and it plays from the start (or from
 * where the one it replaces was).
 */
export function showLoadedPlayback(
  ctx: PlayContext,
  result: Loaded,
  setup: PlaybackSetup,
  resume: Resume | null,
  watchContext: (renderer: PlaybackSetup['renderer']) => void,
): void {
  const { options, project, controller, chrome } = ctx;
  ctx.loaded = result;
  ctx.applyVolumes();
  controller.attach({
    session: setup.session,
    renderer: setup.renderer,
    range: result.range,
    skipTarget: skipTargetTime(setup.data.beatmap),
    panel: result.panel,
    autoSession: setup.autoSession,
    ...(result.failure === null ? {} : { fail: result.failure }),
  });
  // The time line is there now: the renderer draws the video by it (the playfield, the
  // elements), which it was made without.
  setup.renderer.setVideo(projectVideoLook(project.video, ctx.timing, ctx.skinOf));
  exposeProjectHook(() => project.snapshot());
  exposeEditHook((edit) => {
    const result = project.editOpen(edit);
    return result === null ? 'No project is open' : result.ok ? null : result.reason;
  });
  exposeScheduleHook(
    () => project.state,
    () => project.frameMs(),
  );
  watchContext(setup.renderer);
  const { data } = result;
  const general = data.parsed.metadata;
  const player = options.replay
    ? `${playerLabel(options.replay)} · ${modsWithSpeed(options.replay.mods)}`
    : 'Auto';
  chrome.title.replaceChildren(
    el('b', { text: `${general.artist} - ${general.title}` }),
    el('span', { text: ` [${general.version}] · ${player}` }),
  );
  chrome.title.after(
    ...result.notices.map((notice) =>
      el(
        'span',
        {
          class: 'badge badge--warning playback-notice',
          attrs: { 'data-tip': notice.detail, 'aria-label': notice.detail },
        },
        [icon('triangle-alert'), notice.label],
      ),
    ),
  );
  chrome.bottom.replaceChildren(result.panel.element);
  result.panel.setFullscreen(ctx.fullScreen.isOn);
  if (result.auto) {
    chrome.addControls(...result.auto.options.controls);
    chrome.screen.append(result.auto.options.host);
  }
  chrome.status.hidden = true;
  setScreenState(chrome, 'ready');
  if (result.audioMissing) {
    showToast('The audio file of this beatmap is missing; it plays without music.', 'warning');
  }
  // What the tests read of Auto's play: the frames it started with, then the latest generated.
  if (result.auto && ctx.controller.autoGenerations.count === 0) {
    ctx.controller.autoGenerations.frames = setup.parts().frames;
  }
  exposePlaybackHook(
    () => controller.current?.session ?? setup.session,
    result.auto ? controller.autoGenerations : null,
    result.range,
    data.beatmap,
    () => ({
      master: options.master.gain.value,
      music: ctx.music.volume,
      effects: result.bank.volume,
    }),
    () => controller.current?.renderer.drawnElements() ?? [],
    () => controller.framesDrawn,
    () => ctx.project.boardQueries,
    ctx.signal,
  );
  if (resume?.studio) {
    result.studio.toggle({ goingOn: resume.video !== undefined });
    if (resume.video !== undefined) {
      result.studio.resumeAt(result.videoMap(resume.video.time), resume.video.playing, resume.view);
    }
    if (resume.selected !== undefined) ctx.project.state?.select(resume.selected);
  }
  const from = resume?.time ?? null;
  if (from === null) controller.playFromStart();
  else if (resume?.playing) setup.session.start(clampToTimeline(from, result.range));
  else setup.session.prepare(clampToTimeline(from, result.range));
}

function playerFailure(ctx: PlayContext, time: number, clockRate: number): PlayerFailure {
  return new PlayerFailure({
    time,
    clockRate,
    timeline: () => ctx.project.state?.timeline ?? null,
    withoutProject: () => ({ duration: loadPrefs().export.timeline.failure.effectMs }),
    boxes: () => studioBoxes(ctx),
    failing: (moment) => ctx.timing.failing(moment),
  });
}
