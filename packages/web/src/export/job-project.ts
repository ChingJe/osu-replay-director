/**
 * The studio's project of a replay as an export job without a playback starts from it: the
 * version saved last or, for a replay never opened, a new project. A new project is made from the
 * job's own layout preset when it has one (a command line job made in a layout preset's look),
 * else from the preset the user chose in the studio. The studio's choice never leaks into a job
 * that names its layout preset.
 */

import { latestVersion } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import type { Prefs } from '../prefs/prefs.ts';
import { readLayoutPreset } from '../layout-presets/layout-preset-library.ts';
import { openProject, projectPlay, settingsScenes } from '../project/project.ts';
import { call } from '../ipc.ts';
import { loadStoredProject } from '../project/project-files.ts';
import type { OpenedProject } from '../project/project.ts';
import { startNewProject } from '../layout-presets/project-start.ts';

export async function openJobProject(
  replayId: string,
  prefs: Pick<Prefs, 'export'>,
  layoutPreset: LayoutPreset | undefined,
): Promise<OpenedProject> {
  const scenes = settingsScenes(prefs.export);
  const latest = latestVersion(await call('projects.list', {}), projectPlay.replay(replayId));
  const stored = latest === null ? null : await loadStoredProject(latest.id, { peek: true });
  return startNewProject(
    openProject(scenes, stored?.status === 'ok' ? stored.project : null),
    { scenes, prefs },
    { source: readLayoutPreset, given: layoutPreset },
  );
}
