/** What the project list shows of a project: its play, its name and its size. */

import type { ProjectMeta, ProjectPlay, ReplayInfo } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import { assetName, knownAssets } from '../../assets/asset-catalogue.ts';
import { playerLabel } from '../../library/replay-model.ts';
import { projectPlay } from '../../project/project.ts';
import type { StudioProject } from '../../project/project.ts';
import type { NamedReplay } from '../../ui/replay-names.ts';
import { mediaRows } from '../media/media-rows.ts';

/** What the project list shows of the play a project is made for. */
export interface PlayDescription {
  /** The play's title (`Artist - Title [Difficulty]`). */
  readonly title: string;
  /** Whose play: `Replay by <player>`, or `Auto`. */
  readonly subtitle: string;
  /** Absent for Auto. */
  readonly replay?: NamedReplay;
  readonly beatmapMd5: string | null;
}

/**
 * The play on the player screen as a project is made for it: the play itself, and what the
 * project list shows of it (read at every save).
 */
export function projectOfPlay(play: {
  readonly replay: ReplayInfo | null;
  readonly beatmapMd5: string;
  readonly title: string;
}): { play: ProjectPlay; describe: () => PlayDescription } {
  return {
    play:
      play.replay === null ? projectPlay.auto(play.beatmapMd5) : projectPlay.replay(play.replay.id),
    describe: () => ({
      title: play.title,
      ...(play.replay === null
        ? { subtitle: 'Auto' }
        : {
            subtitle: `Replay by ${playerLabel(play.replay)}`,
            replay: play.replay,
          }),
      beatmapMd5: play.beatmapMd5,
    }),
  };
}

/** `replays`: those of the other plays, by their hash. */
export function projectMetaOf(
  project: StudioProject,
  play: ProjectPlay,
  { title, subtitle, replay, beatmapMd5 }: PlayDescription,
  version: Pick<ProjectMeta, 'name' | 'createdAt'>,
  replays: ReadonlyMap<string, NamedReplay>,
): ProjectMeta {
  const others = (project.timeline.others ?? []).map((other) => other.replay);
  return {
    name: version.name,
    plays: [play, ...others],
    title,
    subtitle,
    ...(others.length === 0
      ? {}
      : {
          players: [replay, ...others.map(({ hash }) => replays.get(hash))].map((one) =>
            one === undefined ? '' : playerLabel(one),
          ),
        }),
    beatmapMd5,
    durationMs: Math.round(timelineEnd(project.timeline)),
    mediaCount: mediaRows(project, knownAssets(), assetName).length,
    createdAt: version.createdAt,
  };
}
