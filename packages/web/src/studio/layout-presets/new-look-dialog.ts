/**
 * The dialog that makes a new look folder: choose what it starts from (a built-in layout preset,
 * one of the person's own, or the project as it looks now), see the project drawn in it and what
 * the folder cannot hold of it, and `Create folder` asks where to make the folder (a save dialog
 * of the system), writes it, watches it and puts the look in the project as one step. While the
 * dialog is open a start that is not the project is shown as an edit in progress: `Cancel`,
 * Escape and a click outside take that back and leave the project, its history and its saved
 * mark exactly as they were. An answer that comes after the dialog was closed or the project was
 * left is not used; its link is stopped. The dialog can always be closed.
 */

import { BUILTIN_LAYOUT_PRESETS } from '@ord/core';
import type { LayoutPresetParts, LookSource, StoredLayoutPreset } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { lookPartsOf, lookPreview, putLookIn } from '../../layout-presets/look-put-in.ts';
import { newLayoutPreset } from '../../layout-presets/layout-preset-look.ts';
import { describeError } from '../../messages.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { openDialog } from '../../ui/dialog.ts';
import { Select } from '../../ui/select.ts';
import { showToast } from '../../ui/toast.ts';
import { StartChoice } from './look-start-choice.ts';
import { showPicture } from '../style/new-style-folder-dialog.ts';
import { monitorPicture } from '../style/monitor-picture.ts';

/** What the dialog is made from. */
export interface NewLookDialogInput {
  readonly links: StyleLinks;
  readonly state: StudioState;
  readonly prefs: () => Prefs;
  /** The look as the project has it now. */
  readonly parts: () => Promise<LayoutPresetParts>;
  readonly appVersion: () => string;
  readonly saved: readonly StoredLayoutPreset[];
}

/** The value of the option for the project as it is. */
const NOW = 'now';
/** What the values of the options for a built-in layout preset and one of the person's own start with. */
const BUILT_IN = 'built-in:';
const MINE = 'mine:';

/** Opens the dialog; resolves when it has closed. */
export function openNewLookDialog(input: NewLookDialogInput): Promise<void> {
  const { links, state } = input;
  return new Promise((resolve) => {
    let closed = false;
    /** Whether the answer for the choice shown has come: only then can the folder be made. */
    let ready = false;
    let stopPicture = (): void => {};
    let choice: StartChoice | null = null;
    const dialog = openDialog({
      title: 'New style folder',
      name: 'new-look-folder',
      size: 'lg',
      onClose: () => {
        closed = true;
        stopPicture();
        choice?.close();
        resolve();
      },
    });
    const picture = el('canvas', {
      class: 'studio-folder-dialog__picture',
      attrs: { 'data-studio': 'folder-picture', 'aria-label': 'The project in the look chosen' },
    });
    stopPicture = showPicture(picture, () => monitorPicture());
    const unheld = el('div', {
      class: 'studio-folder-dialog__unheld',
      attrs: { 'data-field': 'look-unheld', 'aria-live': 'polite' },
    });
    const create = el('button', {
      class: 'btn btn--primary',
      text: 'Create folder',
      attrs: { type: 'button', 'data-action': 'create' },
    });
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    cancel.addEventListener('click', dialog.close);

    const partsOf = (value: string): LayoutPresetParts | null => {
      if (value.startsWith(BUILT_IN)) {
        const id = value.slice(BUILT_IN.length);
        return BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === id)?.parts ?? null;
      }
      const id = value.slice(MINE.length);
      return input.saved.find((entry) => entry.id === id)?.layoutPreset.parts ?? null;
    };
    const sourceOf = async (value: string): Promise<LookSource> => {
      if (value.startsWith(BUILT_IN)) return { kind: 'builtin', id: value.slice(BUILT_IN.length) };
      if (value.startsWith(MINE)) return { kind: 'saved', id: value.slice(MINE.length) };
      const parts = lookPartsOf(await input.parts());
      return {
        kind: 'preset',
        preset: newLayoutPreset('Project', parts, input.appVersion(), null),
      };
    };
    const say = (lines: readonly string[], failed: boolean): void => {
      unheld.replaceChildren();
      if (lines.length === 0) {
        if (!failed && ready) {
          unheld.append(el('p', { class: 'faint', text: 'The folder holds all of this look.' }));
        }
        return;
      }
      unheld.append(
        el('p', {
          class: failed ? 'studio-problem' : 'faint',
          text: failed ? 'The folder could not be checked:' : 'The folder cannot hold:',
        }),
        el(
          'ul',
          { class: 'studio-pack-errors' },
          lines.map((line) => el('li', { text: line })),
        ),
      );
    };
    choice = new StartChoice(
      {
        parts: (value) => (value === NOW ? null : partsOf(value)),
        preview: (parts) => state.preview(lookPreview(parts, state, input.prefs())),
        cancelPreview: () => void state.cancel(),
        ask: async (value) =>
          (await call('styleFolders.previewLook', { from: await sourceOf(value) })).unheld,
        tell: say,
        ready: (value) => {
          ready = value;
          create.disabled = !value;
        },
      },
      NOW,
    );
    const options = [
      { value: NOW, label: 'This project as it looks now' },
      ...BUILTIN_LAYOUT_PRESETS.map((preset) => ({
        value: `${BUILT_IN}${preset.id}`,
        label: `Built-in · ${preset.name}`,
      })),
      ...input.saved.map((entry) => ({
        value: `${MINE}${entry.id}`,
        label: `Mine · ${entry.layoutPreset.manifest.name}`,
      })),
    ];
    const select = new Select({
      label: 'Start from',
      name: 'look-start',
      options,
      value: NOW,
      onChange: (value) => choice?.choose(value),
    });
    create.addEventListener('click', () => {
      // The project is the one the dialog was opened in.
      const mark = links.here();
      create.disabled = true;
      void (async () => {
        try {
          const answer = await call('styleFolders.createLook', {
            from: await sourceOf(choice!.current),
          });
          if (answer.status === 'cancelled') return;
          const link = answer.state.link;
          if (closed || !links.isHere(mark)) {
            await links.discard(link);
            return;
          }
          // The preview is taken back before the step that puts the look in.
          choice?.takeBack();
          links.adopt(answer.state);
          try {
            const done = await putLookIn({
              links,
              state,
              folder: answer.state,
              label: 'New style folder',
              mark,
              prefs: input.prefs(),
            });
            if (done === 'left') return;
          } catch (error) {
            // As it was before: the project shown in the start chosen, and no link.
            await links.discard(link);
            if (!closed) choice?.choose(choice.current);
            throw error;
          }
          dialog.close();
        } catch (error) {
          showToast(describeError(error), 'error');
        } finally {
          if (!closed) create.disabled = !ready;
        }
      })();
    });
    dialog.body.append(
      el('div', { class: 'studio-folder-dialog' }, [
        el('div', { class: 'studio-folder-dialog__start' }, [
          el('span', { class: 'faint', text: 'Start from' }),
          select.element,
        ]),
        picture,
        unheld,
      ]),
    );
    dialog.footer.append(cancel, create);
    choice.choose(NOW);
  });
}
