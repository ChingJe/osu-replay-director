/**
 * The studio's project of a replay as an export job without a playback starts from it: the
 * version it opens with or, for a replay never opened, a new project. A new project is made from the
 * job's own layout preset when it has one (a command line job made in a layout preset's look),
 * else from the preset the user chose in the studio. The studio's choice never leaks into a job
 * that names its layout preset. No job is made of a replay whose project a newer version saved
 * last: it would be drawn in another look than the user's.
 */

import { builtinSceneLooks, defaultVersion, madeByNewer, savedByNewer } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { ExportFailure } from './export-failure.ts';
import type { StartInputs } from '../layout-presets/project-start.ts';
import { readLayoutPreset } from '../layout-presets/layout-preset-library.ts';
import { openProject, projectPlay } from '../project/project.ts';
import { call } from '../ipc.ts';
import { loadStoredProject } from '../project/project-files.ts';
import type { OpenedProject } from '../project/project.ts';
import { startNewProject } from '../layout-presets/project-start.ts';

export async function openJobProject(
  replayId: string,
  prefs: StartInputs['prefs'],
  layoutPreset: LayoutPreset | undefined,
): Promise<OpenedProject> {
  const scenes = builtinSceneLooks();
  const projects = await call('projects.list', {});
  const play = projectPlay.replay(replayId);
  const latest = defaultVersion(projects, play);
  const stored = latest === null ? null : await loadStoredProject(latest.id, { peek: true });
  if (savedByNewer(projects, play) || stored?.status === 'newer') {
    throw new ExportFailure(madeByNewer('This project'));
  }
  return startNewProject(
    openProject(scenes, stored?.status === 'ok' ? stored.project : null),
    // A replay's project has no Auto play.
    { scenes, prefs, autoPlay: false },
    // No skins: the export page gives the job's layout preset's skin part to the project itself.
    { source: readLayoutPreset, given: layoutPreset },
  );
}
