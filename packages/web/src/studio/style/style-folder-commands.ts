/**
 * The folder commands of the Style heading's menu: `New style folder…` (a dialog that makes one
 * from a style) and `Open style folder…` (a folder that is there already). Both end with the
 * clips shown in the folder's style as one step of the history, and the folder watched.
 */

import { currentStyles, isDraftStyle, packSourceOf } from '../../render/pack/installed-packs.ts';
import { isOfferedInShape } from '@ord/core';
import type { FrameShape, StyleFolderState, StyledType } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import type { FolderTarget } from '../../project/style-folder-target.ts';
import type { ProjectMark, StyleLinks } from '../../project/style-links.ts';
import { shownDraft } from '../../project/style-link-states.ts';
import { otherShapeNote } from '../panel/offered-styles.ts';
import { openDialog } from '../../ui/dialog.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { showToast } from '../../ui/toast.ts';
import { openNewStyleFolderDialog } from './new-style-folder-dialog.ts';
import type { StartStyle } from './new-style-folder-dialog.ts';

/** What the commands are made from. */
export interface FolderCommands {
  readonly type: StyledType;
  /** What a style of a type styles, for the refusal of a folder of another type (`combo elements`). */
  readonly describeType: (type: string) => string;
  readonly links: StyleLinks;
  readonly target: FolderTarget;
  /** The style the clips have now; null when they differ. */
  readonly styleId: string | null;
  /** The shape of the project's video. */
  readonly shape: FrameShape;
}

/** Whether the clips take the style `styleId`: one of the project's shape, or the one they have. */
function takes(commands: FolderCommands, styleId: string): boolean {
  const style = currentStyles().get(styleId);
  return (
    style === undefined ||
    styleId === commands.styleId ||
    isOfferedInShape(currentStyles(), style, commands.shape)
  );
}

/**
 * The styles a new folder can start from: those of the type that are style packs and that the
 * clips take, the application's first, and the version of a folder the clips are drawn in now, named with the folder's so that it
 * can be told from the style it was made from.
 */
function startingStyles(commands: FolderCommands): StartStyle[] {
  const starts: StartStyle[] = currentStyles()
    .stylesOf(commands.type)
    .filter((style) => !isDraftStyle(style.id) && packSourceOf(style.id) !== undefined)
    .filter((style) => takes(commands, style.id))
    .map((style) => ({ id: style.id, name: style.name }));
  const inUse = commands.styleId === null ? undefined : currentStyles().get(commands.styleId);
  const folder = commands.styleId === null ? null : commands.links.linkOf(commands.styleId);
  if (inUse !== undefined && folder !== null && isDraftStyle(inUse.id)) {
    starts.push({ id: inUse.id, name: `${folder.name} · ${inUse.name}` });
  }
  return starts;
}

/** Lists why a folder is not opened. */
export function showRefusal(name: string, problems: readonly string[], omitted: number): void {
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

/**
 * Makes the clips drawn in the folder `state` shows, as one step; `start` is the style it was made
 * from. When the project was left meanwhile, the link is stopped and nothing is changed. Throws
 * when the folder's style cannot be had.
 */
async function useFolder(
  commands: FolderCommands,
  state: StyleFolderState,
  start: string | null,
  mark: ProjectMark,
): Promise<void> {
  const draft = shownDraft(state);
  if (draft === undefined) return;
  // The draft's pictures and fonts are loaded first, so that nothing is blank for a moment.
  const ready = await commands.links.prepare([draft]);
  if (!(await commands.links.readyFor(mark))) {
    await commands.links.discard(state.link);
    return;
  }
  if (!ready) throw new Error('The folder could not be read. Try again.');
  const style = currentStyles().get(draft);
  // A folder just made from the style the clips have is that style, of the other shape or not.
  const own = start !== null && start === commands.styleId;
  if (style !== undefined && !own && !takes(commands, draft)) {
    throw new Error(otherShapeNote(state.name, style));
  }
  const refused = commands.target.use({ start, draft });
  if (refused !== null) throw new Error(refused);
}

/** `New style folder…`; disabled when no style of the type can start one. */
export function newFolderItem(commands: FolderCommands): DropdownItem {
  const starts = startingStyles(commands);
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
        made: async (draft, from, mark) => {
          const state = commands.links.linkOf(draft);
          if (state !== null) await useFolder(commands, state, from, mark);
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
        // The answer is for the project the folder was asked for in.
        const mark = commands.links.here();
        let linked: string | null = null;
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
              if (!commands.links.isHere(mark)) {
                await commands.links.discard(answer.state.link);
                return;
              }
              // A link the project had already is not one to give up when this goes wrong.
              if (!commands.links.states().some((known) => known.link === answer.state.link)) {
                linked = answer.state.link;
              }
              commands.links.adopt(answer.state);
              await useFolder(commands, answer.state, null, mark);
          }
        } catch (error) {
          // As it was before: no link.
          if (linked !== null) await commands.links.discard(linked);
          showToast(describeError(error), 'error');
        }
      })(),
  };
}
