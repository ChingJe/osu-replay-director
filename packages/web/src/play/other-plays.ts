import { findByHash } from '@ord/core';
import type { KeptWebsite, ReplayInfo } from '@ord/core';
import { clipsOfPlay, shapeOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { exportPlayFacts, loadExportPlay } from '../export/export-play.ts';
import { exportSourceOf } from '../export/export-source.ts';
import { call } from '../ipc.ts';
import { playerLabel } from '../library/replay-model.ts';
import { feedWidgets } from '../playback/feed-widgets.ts';
import { keptFor } from '../playback/kept-website.ts';
import { PlayLoadError } from '../playback/load.ts';
import type { PlaybackSetup } from '../playback/playback-setup.ts';
import { projectBoards } from '../playback/project-boards.ts';
import { WidgetFeed } from '../playback/widget-sources.ts';
import type { PlayTarget } from '../playback/load.ts';
import type { OtherPlayWanted } from '../project/load-look.ts';
import { notInLibrary } from '../project/missing-replay.ts';
import type { OtherPlayLoaded } from '../studio/control/other-play.ts';
import { replayInWords } from '../ui/replay-names.ts';
import type { NamedReplay } from '../ui/replay-names.ts';
import { setUpWithSkinFallback } from './skin-fallback.ts';

export interface OtherPlaysInput {
  readonly wanted: readonly OtherPlayWanted[];
  readonly target: PlayTarget;
  /** The first play, whose files the others share. */
  readonly beside: Pick<PlaybackSetup, 'data'>;
  readonly beatmapMd5: string;
  readonly skipIntro: boolean;
  timeline(): Readonly<EditTimeline> | null;
  /** The website's data the project keeps. */
  kept(): KeptWebsite | undefined;
  /** What the open project knows of the replay `hash` from before. */
  known(hash: string): NamedReplay | undefined;
  gone(): boolean;
}

/** Loads the plays a project has besides its first, as an export of it does; their website data comes later. */
export async function loadOtherPlays(input: OtherPlaysInput): Promise<OtherPlayLoaded[]> {
  const { wanted, beatmapMd5 } = input;
  if (wanted.length === 0) return [];
  const listed = await call('library.listReplays', { beatmapMd5 });
  const others: OtherPlayLoaded[] = [];
  for (const other of wanted) {
    const info = findByHash(listed, other.replay.hash);
    if (info === undefined) {
      const known = input.known(other.replay.hash);
      throw new PlayLoadError(
        known === undefined
          ? 'This project uses a replay that is not in the library. Import it, then open the project again.'
          : notInLibrary(replayInWords(known)),
      );
    }
    others.push(await loadOther(input, other, info));
  }
  return others;
}

async function loadOther(
  { target, beside, skipIntro, timeline, kept, gone }: OtherPlaysInput,
  { play, replay, look }: OtherPlayWanted,
  info: ReplayInfo,
): Promise<OtherPlayLoaded> {
  const source = await exportSourceOf({ target, replay: info }, info.timestamp, null);
  const first = { target, play: { data: beside.data } };
  const { setup: loaded } = await setUpWithSkinFallback(
    look.skinId,
    (skinId) =>
      loadExportPlay({ source: { ...source, skipIntro }, look: { ...look, skinId } }, first),
    gone,
  );
  const { data, rules, startTime } = loaded.play;
  const feed = new WidgetFeed();
  feedWidgets(feed, loaded.events, {
    data,
    rules,
    target: loaded.target,
    replay: loaded.play.replay,
    startTime,
    playedAt: info.timestamp,
    replayId: info.id,
    kept: () => keptFor(kept(), play),
    boards: () => {
      const shown = timeline();
      return shown === null
        ? { clips: [], thumbnail: [] }
        : projectBoards(clipsOfPlay(shown, play), shapeOf(shown));
    },
  });
  return {
    play,
    replay,
    info,
    player: playerLabel(info),
    facts: exportPlayFacts(loaded),
    parts: loaded.play,
    session: {
      events: loaded.events,
      result: loaded.result,
      record: loaded.record,
      standardisedScores: loaded.standardisedScores,
      widgetFeed: feed,
      get widgetSources() {
        return feed.sources;
      },
    },
    source,
  };
}
