/** Loads what one frame of the video shows before it is drawn, as an export loads its job. */

import { findOfflineMedia, offlineWarning, subframePlans } from '@ord/core';
import type { AssetRef, CardPlaceJudge, ExportOnline, VideoSettings } from '@ord/core';
import { FramePlanner, cardClipsOf, clipLayers, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { knownAssets, layoutAssets } from '../../assets/asset-catalogue.ts';
import { loadPictures } from '../../export/export-load.ts';
import { drawnAvatars, previewOnline } from '../../export/job-online.ts';
import { askThrough } from '../../playback/online-play.ts';
import { projectBoardQueries } from '../../playback/project-boards.ts';
import type { PlaybackSession } from '../../playback/session.ts';
import { INCOMPLETE_LEADERBOARD_MESSAGE } from '../../playback/widget-sources.ts';
import { currentStyles, installedPacks } from '../../render/pack/installed-packs.ts';
import { preparePacks } from '../../render/pack/pack-resources.ts';
import { scenePlayOf } from '../../scenes/build-scene-data.ts';
import type { PreviewProject, PreviewScenes } from './preview-renderer.ts';
import { needsSceneData } from './scene-need.ts';

export interface FrameLoadInput {
  readonly index: number;
  readonly video: VideoSettings;
  readonly project: PreviewProject;
  readonly facts: PlayFacts;
  readonly session: Pick<PlaybackSession, 'widgetFeed' | 'widgetSources'>;
  scenes(): Promise<PreviewScenes | null>;
  cardPlaces(): CardPlaceJudge | undefined;
  /** Called when the website's data is waited for. */
  waiting(): void;
  /** Whether the session was let go of. */
  gone(): boolean;
}

export interface LoadedFrame {
  readonly project: PreviewProject;
  readonly scenes: PreviewScenes | null;
  /** What the frame is drawn without, for the user. */
  readonly warnings: readonly string[];
  release(): void;
}

/** `timeline` with only the clips frame `index` draws. */
function shownIn({ index, video, project, facts }: FrameLoadInput): EditTimeline {
  const { timeline } = project;
  const planner = new FramePlanner({
    timeline,
    facts,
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

async function loadOnline(
  input: FrameLoadInput,
  shown: EditTimeline,
): Promise<ExportOnline | null> {
  const { timeline } = input.project;
  const { widgetFeed: feed, widgetSources } = input.session;
  const online = await previewOnline(askThrough(window.ord!), feed, shown, {
    waiting: () => input.waiting(),
    open: () => !input.gone(),
    // Every clip's, not only the shown ones': the feed lets go of the boards it is not asked for.
    boards: () => projectBoardQueries(timeline, null, currentStyles(), input.cardPlaces()),
    ...(feed !== null && cardClipsOf(timeline).length > 0
      ? { judge: () => feed.judgeCards() }
      : {}),
    play: () => (widgetSources == null ? null : scenePlayOf(widgetSources)),
  });
  if (online === 'closed') return null;
  if (online === 'loading') {
    throw new Error(
      'The osu! website’s data of this play is still loading. Save the frame again in a moment.',
    );
  }
  return online;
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

/** Null when the session was let go of meanwhile. */
export async function loadFrame(input: FrameLoadInput): Promise<LoadedFrame | null> {
  const shown = shownIn(input);
  const clips = styledClipsOf(shown);
  const stylePacks = installedPacks().filter((pack) =>
    clips.some((clip) => clip.styleId === pack.manifest.id),
  );
  const packs = await preparePacks(stylePacks);
  if (packs.missing.length > 0) {
    throw new Error(
      `The files of a style pack in this frame are no longer kept (${packs.missing.join(', ')}). Install the pack again.`,
    );
  }
  const online = await loadOnline(input, shown);
  if (online === null) return null;
  const assets = layoutAssets({ clips }, knownAssets());
  const pictures = await loadPictures({
    look: { assets },
    online: { avatars: drawnAvatars(online, shown), pictures: online.pictures },
  });
  try {
    const scenes = needsSceneData(shown) ? await input.scenes() : null;
    if (input.gone()) {
      pictures.release();
      return null;
    }
    const missing = offlineWarning(
      findOfflineMedia(
        { look: { assets, stylePacks }, timeline: shown },
        (sha256) => !pictures.absent.has(sha256),
      ),
    );
    const boards = input.session.widgetFeed?.exportedBoards(projectBoardQueries(shown)) ?? [];
    return {
      project: withAbsent(input.project, assets, pictures.absent),
      scenes,
      warnings: [
        ...(missing === null ? [] : [missing]),
        ...pictures.warnings,
        ...packs.problems,
        ...(boards.some((board) => board.incomplete) ? [INCOMPLETE_LEADERBOARD_MESSAGE] : []),
      ],
      release: pictures.release,
    };
  } catch (error) {
    pictures.release();
    throw error;
  }
}
