/**
 * The folder commands of the Style heading's menu: `New style folder…` (a dialog that makes one
 * from a style) and `Open style folder…` (a folder that is there already). Both end with the
 * clips shown in the folder's style as one step of the history, and the folder watched.
 */

import { currentStyles, isDraftStyle, packSourceOf } from '../../render/pack/installed-packs.ts';
import type { StyleDefinition, StyleFolderState, StyledType } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import type { FolderTarget } from '../../project/style-folder-target.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import { openDialog } from '../../ui/dialog.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { showToast } from '../../ui/toast.ts';
import { openNewStyleFolderDialog } from './new-style-folder-dialog.ts';

/** What the commands are made from. */
export interface FolderCommands {
  readonly type: StyledType;
  /** What a style of a type styles, for the refusal of a folder of another type (`combo elements`). */
  readonly describeType: (type: string) => string;
  readonly links: StyleLinks;
  readonly target: FolderTarget;
  /** The style the clips have now; null when they differ. */
  readonly styleId: string | null;
}

/** The styles a new folder can start from: those of the type that are style packs, the application's first. */
function startingStyles(type: StyledType): StyleDefinition[] {
  return currentStyles()
    .stylesOf(type)
    .filter((style) => !isDraftStyle(style.id) && packSourceOf(style.id) !== undefined);
}

/** The id of the draft a link shows, for the style of a folder of one style. */
function shownDraft(state: StyleFolderState): string | undefined {
  return state.versions.find((version) => version.number === state.shown)?.styles[''];
}

/** Lists why a folder is not opened. */
function showRefusal(name: string, problems: readonly string[], omitted: number): void {
  const dialog = openDialog({
    title: `${name} can't be opened`,
    name: 'style-folder-refused',
    size: 'md',
  });
  const total = problems.length + omitted;
  dialog.body.append(
    el('p', {
      text: `Nothing was opened. ${total} problem${total === 1 ? '' : 's'} in the folder:`,
    }),
    el(
      'ul',
      { class: 'studio-pack-errors', attrs: { 'data-field': 'folder-errors' } },
      problems.map((line) => el('li', { text: line })),
    ),
    ...(omitted > 0 ? [el('p', { class: 'faint', text: `and ${omitted} more.` })] : []),
  );
  const close = el('button', {
    class: 'btn',
    text: 'OK',
    attrs: { type: 'button', 'data-action': 'cancel' },
  });
  close.addEventListener('click', dialog.close);
  dialog.footer.append(close);
}

/** Makes the clips drawn in the folder `state` shows, as one step; `start` is the style it was made from. */
async function useFolder(
  commands: FolderCommands,
  state: StyleFolderState,
  start: string | null,
): Promise<void> {
  const draft = shownDraft(state);
  if (draft === undefined) return;
  // The draft's pictures and fonts are loaded first, so that nothing is blank for a moment.
  if (!(await commands.links.prepare([draft]))) {
    throw new Error('The folder could not be read. Try again.');
  }
  commands.target.use({ start, draft });
}

/** `New style folder…`; disabled when no style of the type can start one. */
export function newFolderItem(commands: FolderCommands): DropdownItem {
  const starts = startingStyles(commands.type);
  return {
    label: 'New style folder…',
    icon: null,
    name: 'new-style-folder',
    disabled: starts.length === 0,
    ...(starts.length === 0 ? { tip: 'No style of this kind can start a folder' } : {}),
    run: () =>
      void openNewStyleFolderDialog({
        target: commands.target,
        links: commands.links,
        starts,
        current: commands.styleId,
        made: async (draft, from) => {
          const state = commands.links.linkOf(draft);
          if (state !== null) await useFolder(commands, state, from);
        },
      }),
  };
}

/** `Open style folder…`: chooses a folder, and shows the clips in its style when it holds one. */
export function openFolderItem(commands: FolderCommands): DropdownItem {
  return {
    label: 'Open style folder…',
    icon: null,
    name: 'open-style-folder',
    run: () =>
      void (async () => {
        try {
          const answer = await call('styleFolders.open', { type: commands.type });
          switch (answer.status) {
            case 'cancelled':
              return;
            case 'refused':
              showRefusal(answer.name, answer.problems, answer.omitted);
              return;
            case 'wrongType':
              showToast(`${answer.name} holds a style for ${commands.describeType(answer.type)}.`);
              return;
            case 'linked':
              commands.links.adopt(answer.state);
              await useFolder(commands, answer.state, null);
          }
        } catch (error) {
          showToast(describeError(error), 'error');
        }
      })(),
  };
}
