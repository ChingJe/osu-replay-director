/**
 * The row of a look folder the project follows, in the Layouts tab: its name, the version shown
 * (`‹` and `›`, `Use this version`), what is wrong with the folder, `Modified` with what the
 * studio changed and `Apply folder changes` / `Save to layout preset`, and `Save as…`,
 * `Install…` and `Stop watching`. Everything is the state the main process sends and what the
 * project does with it (see `project/style-links.ts`); the row only asks.
 */

import { layoutPresetOfShape, shapeOfLayoutPreset } from '@ord/core';
import type { LayoutPresetParts, StyleFolderState } from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { applyFolderChanges } from '../../layout-presets/look-steps.ts';
import { lookPartsOf } from '../../layout-presets/look-put-in.ts';
import { newLayoutPreset } from '../../layout-presets/layout-preset-look.ts';
import { shapeOfShown } from '../../project/look-plan.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { attachDropdown } from '../../ui/dropdown.ts';
import { showToast } from '../../ui/toast.ts';
import { button } from '../panel/parts.ts';
import { CHANGED_AGAIN } from '../style/style-folder-rows.ts';
import { announceFolder, guardedButton, keepFocus } from '../style/style-folder-attention.ts';
import {
  arrow,
  attempt,
  canUse,
  neighbour,
  problemRows,
  useVersionOf,
  versionText,
} from '../style/style-folder-rows.ts';

/** What a row needs from the tab. */
export interface LookRowInput {
  readonly links: StyleLinks;
  readonly state: StudioState;
  /** The look as the project has it now (read when the person saves it). */
  readonly parts: () => Promise<LayoutPresetParts>;
  readonly appVersion: () => string;
  /** Reads the person's own layout presets again (after one was made). */
  readonly refreshLayoutPresets: () => Promise<void>;
  /** Saves the look as one of the person's own layout presets, which they name. */
  readonly saveAsNew: () => Promise<void>;
  /** `Open again`: puts the whole look in, as `Open style folder…` does with a new one. */
  readonly openAgain: (folder: StyleFolderState) => Promise<void>;
  /** `Install…`: installs the styles of the version shown, then the project draws them. */
  readonly install: (folder: StyleFolderState) => Promise<void>;
  /** `Stop watching`: stops the link; the keyboard goes to the next row. */
  readonly stop: (folder: StyleFolderState) => Promise<void>;
}

const RESHAPED_NOTE =
  'The shape of this look changed, so the project does not follow it. Open again replaces the layout of the project with that of the folder.';

/** Most lines the row names (an element, card or the thumbnail each); the rest are counted. */
const MAX_LINES = 3;

/** The lines of what is modified: `Combo: position and size` for up to three, then `and 2 more`. */
function modifiedLines(lines: readonly string[]): string[] {
  if (lines.length <= MAX_LINES) return [...lines];
  return [...lines.slice(0, MAX_LINES), `and ${lines.length - MAX_LINES} more`];
}

/**
 * `Save to layout preset`: writes the studio's values into the folder's `layout.json`, a new version.
 * A folder of the other shape than the project keeps its shape: a new layout preset is saved then.
 * @internal
 */
export async function saveLayout(input: LookRowInput, folder: StyleFolderState): Promise<void> {
  const shape = shapeOf(input.state.committed.timeline);
  if (shapeOfLayoutPreset(shapeOfShown(folder)) !== shape) {
    await input.saveAsNew();
    return;
  }
  const parts = lookPartsOf(await input.parts());
  const preset = layoutPresetOfShape(
    newLayoutPreset(folder.name, parts, input.appVersion(), null, []),
    shape,
  );
  const write = (replace: boolean) =>
    call('styleFolders.saveLayout', { link: folder.link, preset, replace });
  let answer = await write(false);
  if (answer.status === 'unsaved') {
    const replace = await confirmDialog({
      title: 'Save to layout preset',
      name: 'style-folder-replace',
      body: [el('p', { text: 'The folder has changes that are in no version. Replace them?' })],
      confirmLabel: 'Replace',
    });
    if (!replace) return;
    answer = await write(true);
    // The folder was saved to again while the person confirmed: nothing was written.
    if (answer.status === 'unsaved') {
      showToast(CHANGED_AGAIN, 'error');
      return;
    }
  }
  if (answer.status === 'notWritten') {
    showToast('The folder is not watched any more, so nothing was written.', 'error');
    return;
  }
  if (answer.status !== 'saved') return;
  input.links.adopt(answer.state);
  showToast(
    answer.unheld.length === 0
      ? `Saved to ${folder.name}`
      : `Saved to ${folder.name}. Not kept in the folder: ${answer.unheld.join(' ')}`,
  );
}

/** `Save as…`: a layout preset file, or one of the person's own layout presets. */
function saveAsButton(input: LookRowInput, folder: StyleFolderState): HTMLButtonElement {
  const node = button('Save as…', 'folder-save-as', () => {});
  attachDropdown(
    node,
    [
      {
        label: 'Layout preset file…',
        icon: null,
        name: 'folder-save-file',
        run: () =>
          void attempt(async () => {
            const name = await call('styleFolders.saveAs', { link: folder.link });
            if (name !== null) showToast(`Saved ${name}`);
          }),
      },
      {
        label: 'My layout presets',
        icon: null,
        name: 'folder-save-mine',
        run: () =>
          void attempt(async () => {
            const stored = await call('styleFolders.saveToMine', { link: folder.link });
            await input.refreshLayoutPresets();
            showToast(`Saved ${stored.layoutPreset.manifest.name} to your layout presets`);
          }),
      },
    ],
    'folder-save-as',
  );
  return node;
}

/** The row of the look folder `folder`. */
export function lookRow(input: LookRowInput, folder: StyleFolderState): HTMLElement {
  const { links, state } = input;
  const show = (number: number): void => void attempt(() => links.show(folder.link, number));
  const differences = links.modified(folder.link);
  const modified = differences.items.length > 0;
  const versionRow = el('div', { class: 'studio-folder__version' }, [
    arrow('previous', neighbour(folder, -1), show),
    el('span', {
      class: 'studio-folder__number',
      text: versionText(folder),
      attrs: { 'data-studio': 'folder-version' },
    }),
    arrow('next', neighbour(folder, 1), show),
    ...(canUse(folder)
      ? [guardedButton(folder.link, 'Use this version', 'folder-use', useVersionOf(links, folder))]
      : []),
  ]);
  const { reshaped } = differences;
  const apply = button('Apply folder changes', 'folder-apply', () => {
    const refused = applyFolderChanges(links, state, folder);
    if (refused !== null) showToast(refused, 'error');
  });
  const changes = el(
    'div',
    { class: 'studio-folder__modified', attrs: { 'data-studio': 'folder-modified' } },
    [
      el('span', { class: 'studio-modified-badge', text: 'Modified' }),
      el(
        'div',
        { class: 'studio-folder__changes', attrs: { 'data-studio': 'folder-modified-lines' } },
        modifiedLines(differences.lines).map((line) => el('div', { text: line })),
      ),
    ],
  );
  const group = el(
    'div',
    {
      class: 'studio-folder studio-folder--look',
      attrs: {
        'data-studio': 'style-folder',
        'data-link': folder.link,
        role: 'group',
        'aria-label': folder.name,
      },
    },
    [
      el('div', { class: 'studio-folder__name', text: folder.name, attrs: { title: folder.name } }),
      versionRow,
      ...(modified ? [changes] : []),
      ...(reshaped
        ? [
            el('div', {
              class: 'faint',
              text: RESHAPED_NOTE,
              attrs: { 'data-studio': 'folder-reshaped' },
            }),
          ]
        : []),
      problemRows(folder),
      el('div', { class: 'studio-actions' }, [
        ...(reshaped
          ? [
              guardedButton(folder.link, 'Open again', 'folder-open-again', () =>
                input.openAgain(folder),
              ),
            ]
          : []),
        ...(modified
          ? [
              apply,
              guardedButton(folder.link, 'Save to layout preset', 'folder-save-layout', () =>
                attempt(() => saveLayout(input, folder)),
              ),
            ]
          : []),
        saveAsButton(input, folder),
        guardedButton(folder.link, 'Install…', 'folder-install', () =>
          attempt(() => input.install(folder)),
        ),
        guardedButton(folder.link, 'Stop watching', 'folder-stop', () =>
          attempt(() => input.stop(folder)),
        ),
      ]),
    ],
  );
  announceFolder(folder.link, folder.name, versionText(folder), [
    ...(reshaped ? [RESHAPED_NOTE] : []),
    ...folder.problems,
    ...(folder.omitted > 0 ? [`and ${folder.omitted} more`] : []),
  ]);
  keepFocus(folder.link, group);
  return group;
}
