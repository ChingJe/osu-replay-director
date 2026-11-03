/**
 * The studio's project of a replay as an export job without a playback starts from it: the stored
 * one, or, for a replay never opened, a new one made from the job's own profile when it has one
 * (a command line job made in a profile's look), else from the preset the user chose in the
 * studio. The studio's choice never leaks into a job that names its profile.
 */

import type { Profile } from '@ord/core';
import type { Prefs } from '../prefs.ts';
import { readProfile } from '../profiles-ui/profile-library.ts';
import { openProject, projectKey, settingsScenes } from '../studio/project.ts';
import type { OpenedProject } from '../studio/project.ts';
import { startNewProject } from '../studio/project-start.ts';

export function openJobProject(
  replayId: string,
  prefs: Pick<Prefs, 'export'>,
  profile: Profile | undefined,
): Promise<OpenedProject> {
  const scenes = settingsScenes(prefs.export);
  return startNewProject(
    openProject(projectKey.replay(replayId), scenes),
    { scenes, prefs },
    { source: readProfile, given: profile },
  );
}
