/** Two small buttons of the player's top bar: the settings, and the project's menu. */

import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { exportProject } from '../shell/projects/export-project-dialog.ts';
import { attachDropdown } from '../ui/dropdown.ts';
import { icon } from '../ui/icons.ts';
import { lockWhilePractising } from '../ui/practice-lock.ts';
import { showToast } from '../ui/toast.ts';

/** The settings button; `onClick` opens them. */
export function settingsButton(onClick: () => void): HTMLButtonElement {
  const button = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        id: 'player-settings-button',
        type: 'button',
        'aria-label': 'Settings',
        'data-tip': 'Settings',
      },
    },
    [icon('settings')],
  );
  button.addEventListener('click', onClick);
  return lockWhilePractising(button);
}

/**
 * The project's menu: export the project as a file. The project is written first (`keep`, which
 * also makes the file of a play not changed yet), so that the file holds what the studio shows.
 */
export function projectMenuButton(project: {
  /** The id of the project's file; null while it is a draft with none. */
  readonly id: string | null;
  keep(): Promise<void>;
}): HTMLButtonElement {
  const button = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        id: 'project-menu-button',
        type: 'button',
        'aria-label': 'Project',
        'data-tip': 'Project',
      },
    },
    [icon('folder-open')],
  );
  attachDropdown(
    button,
    [
      {
        label: 'Export project…',
        icon: 'upload',
        name: 'export-project',
        run: () => {
          void (async () => {
            await project.keep();
            const { id } = project;
            const found = (await call('projects.list', {})).find((entry) => entry.id === id);
            if (found === undefined) {
              showToast('The project has not been saved yet; try again in a moment.', 'warning');
            } else {
              void exportProject(found);
            }
          })().catch((error: unknown) => showToast(describeError(error), 'error'));
        },
      },
    ],
    'project-menu',
  );
  return button;
}
