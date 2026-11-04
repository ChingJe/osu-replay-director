/**
 * The dialogs that take a project to another computer: exporting one as a `.ordproject` file
 * (with or without its beatmap set) and importing one (what the file holds, and what to do with
 * a project the library has for the same play).
 */

import type { ProjectBeatmapState, ProjectImportPreview, ProjectSummary } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { formatReplayDate } from '../library/replay-model.ts';
import { describeError, formatBytes } from '../messages.ts';
import { settleSaves } from '../save-guard.ts';
import { saveProblem } from '../save-problems.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { Segmented } from '../ui/segmented.ts';
import { showToast } from '../ui/toast.ts';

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

// ---- Exporting ----------------------------------------------------------------------------------

/**
 * Exports the project after what is waiting has been written; when it cannot be, nothing is
 * exported (the file would hold an older version of the project than the page has).
 */
export async function exportProject(
  project: Pick<ProjectSummary, 'id' | 'title' | 'subtitle'>,
): Promise<void> {
  if (await settleSaves()) {
    openExportProjectDialog(project);
    return;
  }
  showToast(
    `${saveProblem()?.short ?? 'Not saved.'} The file would hold an older version of the project, so it was not exported.`,
    'error',
  );
}

/** Asks what the file is to hold, then writes it where the user chooses. */
export function openExportProjectDialog(
  project: Pick<ProjectSummary, 'id' | 'title' | 'subtitle'>,
): void {
  const { body, footer, close } = openDialog({
    title: 'Export project',
    name: 'export-project',
    size: 'sm',
  });
  const box = el('input', { attrs: { type: 'checkbox', 'data-field': 'include-beatmap-set' } });
  body.append(
    el('p', {}, [el('b', { text: project.title }), el('br'), project.subtitle]),
    el('p', {
      class: 'faint',
      text: 'The file holds the project, the pictures, videos and sounds it uses, and the replay it was made for. A file over 300 MB (or past 1 GB in all) is listed by name only, and shows as missing where the project is opened.',
    }),
    el('label', { class: 'check-row' }, [box, 'Include the beatmap set']),
    el('p', {
      class: 'faint',
      text: 'Without it, the computer that opens the project looks for the beatmap by its MD5 in its library and osu! folders, and tells you if it is missing.',
    }),
  );
  const cancel = button(['Cancel'], 'btn', 'cancel', close);
  const exportButton = button([icon('upload'), 'Export…'], 'btn btn--primary', 'export', () => {
    exportButton.disabled = true;
    call('projects.exportFile', { id: project.id, includeBeatmapSet: box.checked }).then(
      (result) => {
        if (result === null) {
          exportButton.disabled = false;
          return;
        }
        close();
        showToast(`Exported ${result.fileName}.`, 'success');
        for (const notice of result.notices) showToast(notice, 'warning');
      },
      (error: unknown) => {
        exportButton.disabled = false;
        showToast(describeError(error), 'error');
      },
    );
  });
  footer.append(cancel, exportButton);
  exportButton.focus();
}

// ---- Importing ----------------------------------------------------------------------------------

const BEATMAP_LINES: Readonly<Record<ProjectBeatmapState, string>> = {
  'in-library': 'The beatmap is in the library (found by its MD5).',
  included: 'The beatmap set is in the file and is imported with it.',
  missing: 'The beatmap is not in the library. Import its set, then open the project.',
};

function replayLine(replay: ProjectImportPreview['replay']): string | null {
  switch (replay) {
    case 'included':
      return 'The replay is in the file and is imported with it.';
    case 'in-library':
      return 'The replay is in the library.';
    case 'missing':
      return 'The replay is not in the file or the library. Import it, then open the project.';
    case 'none':
      return null;
  }
}

function assetsLine(assets: ProjectImportPreview['assets']): string | null {
  if (assets.total === 0) return null;
  const files = `${assets.total} picture, video or sound file${assets.total === 1 ? '' : 's'}`;
  return assets.named === 0
    ? `${files} used by the project, all in the file.`
    : `${files} used by the project; ${assets.named} too large to pack, shown as missing until replaced.`;
}

/** What importing the project file `token` names did, in words for the user. */
function importedText(result: {
  replaced: boolean;
  copied: boolean;
  beatmap: ProjectBeatmapState;
}): string {
  const how = result.copied
    ? 'Imported as a copy'
    : result.replaced
      ? 'Imported, replacing yours'
      : 'Imported';
  return result.beatmap === 'missing'
    ? `${how}. Its beatmap is not in the library yet.`
    : `${how}.`;
}

/**
 * Reads the project file `token` names and shows what it holds; the user can import it (and, for
 * a play the library has a project for, choose between replacing that and keeping both).
 * `onImported` runs when the project has been added.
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
  const lines = [
    replayLine(preview.replay),
    BEATMAP_LINES[preview.beatmap],
    assetsLine(preview.assets),
  ].filter((line): line is string => line !== null);
  body.append(
    el('p', {}, [
      el('b', { text: preview.meta.title }),
      el('br'),
      preview.meta.subtitle,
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
  let choice: 'replace' | 'copy' = 'copy';
  if (preview.existing !== null) {
    const choose = new Segmented<'replace' | 'copy'>({
      label: 'What to do with your project for this play',
      name: 'import-project-existing',
      value: choice,
      options: [
        { value: 'copy', label: 'Keep both' },
        { value: 'replace', label: 'Replace mine' },
      ],
      onChange: (value) => {
        choice = value;
      },
    });
    body.append(
      el('div', { class: 'missing-note', attrs: { 'data-field': 'existing' } }, [
        el('b', {}, [icon('triangle-alert'), 'You already have a project for this play']),
        el('p', {
          text: `Yours was saved ${formatReplayDate(preview.existing.modifiedAt)}. Keep both to add the imported one as a copy (opened from the Projects tab), or replace yours with it.`,
        }),
        choose.element,
      ]),
    );
  }
  const cancel = button(['Cancel'], 'btn', 'cancel', close);
  const importButton = button([icon('upload'), 'Import'], 'btn btn--primary', 'import', () => {
    importButton.disabled = true;
    call('projects.import', { token, sha256: preview.sha256, onExisting: choice }).then(
      (result) => {
        close();
        showToast(importedText(result), result.beatmap === 'missing' ? 'warning' : 'success');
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
