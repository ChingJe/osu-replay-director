/** Loads what one frame of the video shows before it is drawn, as an export loads its job. */

import { findOfflineMedia, offlineWarning, subframePlans } from '@ord/core';
import type { AssetRef, ExportOnline, WidgetSources } from '@ord/core';
import {
  FramePlanner,
  cardClipsOf,
  clipLayers,
  styledClipsOf,
  clipsOfPlay,
  factsOfPlays,
  playsOf,
  timelineEnd,
  shapeOf,
} from '@ord/core/edit';
import type { EditTimeline, PlayNumber } from '@ord/core/edit';
import { knownAssets, layoutAssets } from '../../assets/asset-catalogue.ts';
import { loadPictures } from '../../export/export-load.ts';
import type { LoadedPictures } from '../../export/export-load.ts';
import { flagCodesOf } from '../../export/clip-media.ts';
import { jobLacks } from '../../export/job-lacks.ts';
import { drawnAvatars, previewOnline } from '../../export/job-online.ts';
import { askThrough } from '../../playback/online-play.ts';
import { projectBoardQueries } from '../../playback/project-boards.ts';
import { resolveHudStyle } from '../../render/hud/hud-styles.ts';
import { readsFeed } from '../../render/pack/feed-reads.ts';
import {
  currentStyles,
  installedPacks,
  packSourceOf,
  packSourcesOf,
} from '../../render/pack/installed-packs.ts';
import { preparePacks } from '../../render/pack/pack-resources.ts';
import { scenePlayOf } from '../../scenes/build-scene-data.ts';
import type { PreviewProject, PreviewRendererInput, PreviewScenes } from './preview-renderer.ts';
import type { FrameHost, FrameParts } from './frame-host.ts';
import { frameIndexAt } from './preview-transport.ts';
import { needsSceneData } from './scene-need.ts';

export interface LoadedFrame {
  readonly index: number;
  readonly input: Omit<PreviewRendererInput, 'container'>;
  readonly scenes: PreviewScenes | null;
  /** What the frame is drawn without, for the user. */
  readonly warnings: readonly string[];
  release(): void;
}

const LATE =
  'The values of this play are still being worked out. Save the frame again in a moment.';

/** How often the frame is made ready when its data changes while it is. */
const TRIES = 3;

function shownIn({ project, plays, video }: FrameParts, index: number): EditTimeline {
  const { timeline } = project;
  const facts = plays.map((play) => play.facts);
  const planner = new FramePlanner({
    timeline,
    facts: factsOfPlays(facts, playsOf(timeline)),
    frameMs: 1000 / video.fps,
    offline: new Map(),
    styles: currentStyles(),
    resolvedRects: new Map(),
  });
  const { plans } = subframePlans(planner, video.fps, video.motionBlur, index);
  const ids = new Set(plans.flatMap((plan) => clipLayers(plan.layers)).map((clip) => clip.clipId));
  return {
    ...timeline,
    audio: [],
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => ids.has(clip.id)),
    })),
  };
}

function showsFeed(shown: EditTimeline): boolean {
  if (needsSceneData(shown)) return true;
  const shape = shapeOf(shown);
  return styledClipsOf(shown).some((clip) => {
    if (clip.kind === 'scene') return true;
    const drawn = resolveHudStyle(clip, shape);
    if (!('id' in drawn)) return false;
    const pack = packSourceOf(drawn.id);
    return pack !== undefined && readsFeed(pack, drawn.options, clip.replay !== null);
  });
}

interface Told {
  readonly online: ExportOnline;
  readonly sources: WidgetSources | null;
  /** To be asked once the cards are made, which ask for their pictures too. */
  readonly lacks: () => readonly string[];
}

/** Of `play`, whose clips are all of `timeline` and in the frame `shown`. */
async function loadOnline(
  host: FrameHost,
  play: PlayNumber,
  timeline: EditTimeline,
  shown: EditTimeline,
  open: () => boolean,
): Promise<Told | null> {
  const { feed, sources: now, told } = host.plays.of(play);
  let sources = now();
  const asking = askThrough(window.ord!);
  const queriesOf = (drawn: EditTimeline) =>
    projectBoardQueries(drawn, shapeOf(drawn), null, currentStyles(), host.cardPlaces());
  const online = await previewOnline(feed?.noting(asking) ?? asking, feed, shown, {
    waiting: () => host.waiting(),
    open,
    // Every clip's, not only the shown ones': the feed lets go of the boards it is not asked for.
    boards: () => queriesOf(timeline),
    ...(feed !== null && cardClipsOf(timeline).length > 0
      ? { judge: () => feed.judgeCards() }
      : {}),
    // Asked for in the turn the feed's data is taken in: the sources of that data.
    play: () => {
      sources = now();
      return sources === null ? null : scenePlayOf(sources);
    },
  });
  if (online === 'closed') return null;
  if (online === 'loading') throw new Error(LATE);
  const lacks = (): string[] => {
    const reads = feed?.reads ?? null;
    if (feed === null || reads === null) return [];
    const drawn = { ...online, boards: feed.exportedBoards(queriesOf(shown)) };
    const page = sources?.playText?.beatmap_url ?? '';
    const { lostPictures } = feed;
    return jobLacks({ timeline: shown, online: drawn, page }, { ...reads, lostPictures }).map(told);
  };
  return { online, sources, lacks };
}

function withAbsent(
  project: PreviewProject,
  shown: readonly AssetRef[],
  lost: ReadonlySet<string>,
): PreviewProject {
  const present = new Set(shown.map((asset) => asset.sha256).filter((sha256) => !lost.has(sha256)));
  const absent = new Set([...project.absent, ...lost].filter((sha256) => !present.has(sha256)));
  const names = new Map(shown.map((asset) => [asset.sha256, asset.name]));
  const offline = new Map(
    [...absent].map((sha256) => [
      sha256,
      project.offline.get(sha256) ?? names.get(sha256) ?? sha256,
    ]),
  );
  return { ...project, absent, offline };
}

interface Ready {
  readonly pictures: LoadedPictures;
  readonly scenes: PreviewScenes | null;
  readonly parts: FrameParts;
  readonly lacks: readonly string[];
}

/** What the frame is drawn from once all of it has loaded; null once `read` gives nothing. */
async function waitFor(
  host: FrameHost,
  timeline: EditTimeline,
  shown: EditTimeline,
  assets: readonly AssetRef[],
  read: () => FrameParts | null,
): Promise<Ready | null> {
  for (let tried = 0; tried < TRIES; tried++) {
    const plays: (Told & { readonly play: PlayNumber; readonly shown: EditTimeline })[] = [];
    for (const play of host.plays.entries().map(([number]) => number)) {
      const own = clipsOfPlay(shown, play);
      if (!showsFeed(own)) continue;
      const all = clipsOfPlay(timeline, play);
      const told = await loadOnline(host, play, all, own, () => read() !== null);
      if (told === null) return null;
      plays.push({ ...told, play, shown: own });
    }
    const pictures = await loadPictures({
      look: { assets },
      online: {
        avatars: plays.flatMap(({ online, shown: own }) => drawnAvatars(online, own)),
        pictures: plays.flatMap(({ online }) => online.pictures),
      },
      flags: flagCodesOf(
        shown,
        plays.flatMap(({ sources, online }) => [sources?.player, online.player]),
      ),
    });
    let kept = false;
    try {
      const scenes = needsSceneData(shown) ? await host.scenes() : null;
      // Read after the last wait: what was read before one may have been replaced since.
      const parts = read();
      if (parts === null) return null;
      kept = plays.every(({ play, sources }) => host.plays.of(play).sources() === sources);
      if (kept) return { pictures, scenes, parts, lacks: plays.flatMap(({ lacks }) => lacks()) };
    } finally {
      if (!kept) pictures.release();
    }
  }
  throw new Error(LATE);
}

/** The frame at video time `ms`; null when the project was changed or the playback let go of meanwhile. */
export async function loadFrame(host: FrameHost, ms: number): Promise<LoadedFrame | null> {
  const pressed = host.read();
  if (pressed === null) return null;
  const { timeline } = pressed.project;
  const { fps } = pressed.video;
  const index = frameIndexAt(ms, 1000 / fps, timelineEnd(timeline));
  const installed = installedPacks();
  const asked = JSON.stringify(pressed.video);
  const unchanged = (): FrameParts | null => {
    const now = host.read();
    const same =
      now?.project.timeline === timeline &&
      JSON.stringify(now.video) === asked &&
      installedPacks() === installed;
    return same ? now : null;
  };

  const shown = shownIn(pressed, index);
  const clips = styledClipsOf(shown);
  const stylePacks = installed.filter((pack) =>
    clips.some((clip) => clip.styleId === pack.manifest.id),
  );
  const packs = await preparePacks(packSourcesOf(clips));
  const assets = layoutAssets({ clips }, knownAssets());
  let ready: Ready | null = null;
  try {
    if (packs.missing !== null) throw new Error(packs.missing);
    ready = await waitFor(host, timeline, shown, assets, unchanged);
  } finally {
    if (ready === null) packs.release();
  }
  if (ready === null) return null;

  const { pictures, scenes, parts, lacks } = ready;
  const missing = offlineWarning(
    findOfflineMedia(
      { look: { assets, stylePacks }, timeline: shown },
      (sha256) => !pictures.absent.has(sha256),
    ),
  );
  const { video, ...drawn } = parts;
  return {
    index,
    input: {
      ...drawn,
      plays: parts.plays.map((play) => ({ ...play, widgets: { sources: play.widgets.sources } })),
      project: withAbsent(parts.project, assets, pictures.absent),
      size: { width: video.width, height: video.height },
      fps,
      motionBlur: video.motionBlur,
    },
    scenes,
    warnings: [
      ...(missing === null ? [] : [missing]),
      ...pictures.warnings,
      ...packs.problems,
      ...lacks,
    ],
    release: () => {
      pictures.release();
      packs.release();
    },
  };
}
