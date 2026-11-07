/**
 * The studio's project of a replay as an export job without a playback starts from it: the stored
 * one, or, for a replay never opened, a new one made from the job's own layout preset when it has one
 * (a command line job made in a layout preset's look), else from the preset the user chose in the
 * studio. The studio's choice never leaks into a job that names its layout preset.
 */

import type { LayoutPreset } from '@ord/core';
import type { Prefs } from '../prefs.ts';
import { readLayoutPreset } from '../layout-presets-ui/layout-preset-library.ts';
import { openProject, projectKey, settingsScenes } from '../studio/project.ts';
import { loadStoredProject } from '../studio/project-files.ts';
import type { OpenedProject } from '../studio/project.ts';
import { startNewProject } from '../studio/project-start.ts';

export async function openJobProject(
  replayId: string,
  prefs: Pick<Prefs, 'export'>,
  layoutPreset: LayoutPreset | undefined,
): Promise<OpenedProject> {
  const scenes = settingsScenes(prefs.export);
  const stored = await loadStoredProject(projectKey.replay(replayId), { peek: true });
  return startNewProject(
    openProject(scenes, stored.status === 'ok' ? stored.project : null),
    { scenes, prefs },
    { source: readLayoutPreset, given: layoutPreset },
  );
}
