import {
  builtinSceneLooks,
  comparisonVersionName,
  defaultVersion,
  freeVersionName,
  newProjectId,
  versionNames,
} from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import { call } from '../../ipc.ts';
import { startStudioProject } from '../../layout-presets/project-start.ts';
import { lookOfNewComparison } from '../../layout-presets/two-plays-look.ts';
import { loadPrefs, playerBackgroundDim } from '../../prefs/prefs-store.ts';
import { beginFileOperation, createNewProject } from '../../project/project-files.ts';
import { openProject, projectOf, projectPlay } from '../../project/project.ts';
import { projectMetaOf, projectOfPlay } from '../../studio/versions/project-meta.ts';
import { playerNames } from '../../ui/replay-names.ts';
import { showLongNotice } from '../../ui/long-notice.ts';
import { readPlay } from './read-beside.ts';

/** The first play of a comparison, and where it is in the library. */
export interface ComparedPlay {
  readonly replay: ReplayInfo;
  readonly setId: string;
  readonly filename: string;
  readonly title: string;
  readonly beatmapMd5: string;
  /** The name of the project the comparison is made beside; absent: that of the version the play opens with. */
  readonly projectName?: string | null;
  /** Who the second play of that project is, as its name says; absent: it has one play. */
  readonly opponent?: string;
}

/**
 * Makes the project that compares `first` with `second`; null when `closed`
 * aborted before anything was written.
 */
export async function createTwoPlays(
  first: ComparedPlay,
  second: ReplayInfo,
  closed: AbortSignal,
): Promise<{ id: string; name: string } | null> {
  const prefs = loadPrefs();
  const scenes = builtinSceneLooks();
  const other = projectPlay.replay(second.id);
  if (other.kind !== 'replay') throw new Error('The second play of a video is a replay.');
  const [one, two] = playerNames([first.replay, second]);
  const opened = await startStudioProject(
    {
      ...openProject(scenes),
      beside: { replay: other, players: [one!, two!], look: lookOfNewComparison(), left: 1 },
    },
    { scenes, autoPlay: false, prefs },
  );
  const from = { target: first, skipIntro: opened.look.skipIntro };
  const own = await readPlay(first.replay, from);
  try {
    const { facts } = await readPlay(second, from, own.played);
    const { project, notes } = projectOf(
      opened,
      prefs.export.timeline,
      own.facts,
      playerBackgroundDim(),
      [{ play: 2, facts }],
    );
    const { play, describe } = projectOfPlay(first);
    const listed = await call('projects.list', {});
    const name = comparisonVersionName(
      first.projectName ??
        defaultVersion(listed, play)?.meta?.name ??
        freeVersionName(first.title, []),
      two!,
      versionNames(listed, play),
      first.opponent,
    );
    if (closed.aborted) return null;
    const id = newProjectId();
    const meta = projectMetaOf(
      project,
      play,
      describe(),
      { name, createdAt: Date.now() },
      new Map([[other.hash, second]]),
    );
    const ended = beginFileOperation();
    try {
      await createNewProject(id, meta, project);
    } finally {
      ended();
    }
    if (notes.length > 0) showLongNotice(notes.join(' · '));
    return { id, name };
  } finally {
    own.played.play.data.storyboard?.textures.destroy();
  }
}
