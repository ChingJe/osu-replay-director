/**
 * The dialogs that import a project taken from another computer (what the file holds, and what
 * to do with a project the library has for the same play); exporting one is `export-project-dialog.ts`.
 */

import type { ProjectBeatmapState, ProjectImportPreview } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { formatBytes } from '../../text-format.ts';
import { openDialog } from '../../ui/dialog.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { replayLabels, replaySubjects } from './project-names.ts';

function button(
  label: (Node | string)[],
  className: string,
  action: string,
  onClick: () => void,
): HTMLButtonElement {
  const element = el(
    'button',
    { class: className, attrs: { type: 'button', 'data-action': action } },
    label,
  );
  element.addEventListener('click', onClick);
  return element;
}

// ---- Importing ----------------------------------------------------------------------------------

const BEATMAP_LINES: Readonly<Record<ProjectBeatmapState, string>> = {
  'in-library': 'The beatmap is in the library (found by its MD5).',
  included: 'The beatmap set is in the file and is imported with it.',
  missing: 'The beatmap is not in the library. Import its set, then open the project.',
};

function replayLine(
  state: ProjectImportPreview['replays'][number]['state'],
  subject: string,
): string {
  switch (state) {
    case 'included':
      return `${subject} is in the file and is imported with it.`;
    case 'in-library':
      return `${subject} is in the library.`;
    case 'missing':
      return `${subject} is not in the file or the library. Import it, then open the project.`;
  }
}

function assetsLine(assets: ProjectImportPreview['assets']): string | null {
  if (assets.total === 0) return null;
  const files = `${assets.total} picture, video or sound file${assets.total === 1 ? '' : 's'}`;
  return assets.named === 0
    ? `${files} used by the project, all in the file.`
    : `${files} used by the project; ${assets.named} not packed (left out, or too large), shown as missing until replaced.`;
}

/** What importing the project file `token` names did, in words for the user. */
function importedText(result: { name: string; beatmap: ProjectBeatmapState }): string {
  const how = `Imported as “${result.name}”`;
  return result.beatmap === 'missing'
    ? `${how}. Its beatmap is not in the library yet.`
    : `${how}.`;
}

/**
 * Reads the project file `token` names and shows what it holds; the user can import it, as a new
 * version of its play (the versions the library has are not touched). `onImported` runs when the
 * project has been added.
 */
export function openImportProjectDialog(token: string, onImported: () => void): void {
  call('projects.previewImport', { token }).then(
    (preview) => showImportDialog(token, preview, onImported),
    (error: unknown) => showToast(describeError(error), 'error'),
  );
}

function showImportDialog(
  token: string,
  preview: ProjectImportPreview,
  onImported: () => void,
): void {
  const { body, footer, close } = openDialog({
    title: 'Import project',
    name: 'import-project',
    size: 'sm',
  });
  const two = preview.replays.length > 1;
  const subject = replaySubjects(preview.replays);
  const lines = [
    ...preview.replays.map(({ hash, state }) => replayLine(state, subject(hash))),
    BEATMAP_LINES[preview.beatmap],
    assetsLine(preview.assets),
  ].filter((line): line is string => line !== null);
  body.append(
    el('p', {}, [
      el('b', { text: preview.meta.title }),
      el('br'),
      two ? replayLabels(preview.replays).join(' vs ') : preview.meta.subtitle,
      el('span', {
        class: 'faint',
        text: ` · ${preview.fileName} (${formatBytes(preview.bytes)})`,
      }),
    ]),
    el(
      'ul',
      { class: 'dialog__list' },
      lines.map((line) => el('li', { text: line })),
    ),
  );
  if (preview.versions > 0) {
    body.append(
      el('div', { class: 'missing-note', attrs: { 'data-field': 'existing' } }, [
        el('b', {}, [icon('triangle-alert'), 'You already have a project for this play']),
        el('p', {
          text: `The library has ${preview.versions} version${preview.versions === 1 ? '' : 's'} of this play. The imported project is added as a new version; yours are not changed.`,
        }),
      ]),
    );
  }
  const cancel = button(['Cancel'], 'btn', 'cancel', close);
  const importButton = button([icon('upload'), 'Import'], 'btn btn--primary', 'import', () => {
    importButton.disabled = true;
    call('projects.import', { token, sha256: preview.sha256 }).then(
      (result) => {
        close();
        showToast(importedText(result), result.beatmap === 'missing' ? 'warning' : 'success');
        for (const { hash, reason } of result.refused) {
          showToast(`${subject(hash)} in the file could not be imported (${reason}).`, 'warning');
        }
        for (const notice of result.notices) showToast(notice, 'warning');
        onImported();
      },
      (error: unknown) => {
        importButton.disabled = false;
        showToast(describeError(error), 'error');
      },
    );
  });
  footer.append(cancel, importButton);
  importButton.focus();
}

/** Asks for a `.ordproject` file in the open dialog and, if one was chosen, offers to import it. */
export function pickAndImportProject(onImported: () => void): void {
  call('projects.pickFile', {}).then(
    (token) => {
      if (token !== null) openImportProjectDialog(token, onImported);
    },
    (error: unknown) => showToast(describeError(error), 'error'),
  );
}
