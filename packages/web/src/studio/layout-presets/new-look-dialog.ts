/**
 * The dialog that makes a new look folder: choose what it starts from (a built-in layout preset,
 * one of the person's own, or the project as it looks now), see the project drawn in it and what
 * the folder cannot hold of it, and `Create folder` asks where to make the folder (a save dialog
 * of the system), writes it, watches it and puts the look in the project as one step. The choice
 * of the start is `StartChoice`, what comes of the answer is `NewFolderFlow` and the step is
 * `putLookIn`. What would refuse the step is told before a folder is written. Cancel, Escape and
 * the cross leave the project, its history and its saved mark exactly as they were; the dialog
 * can be closed at any moment.
 */

import { BUILTIN_LAYOUT_PRESETS, builtinLayoutPresetById, layoutPresetOfShape } from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import { styleIdsByRole, unheldSentence } from '@ord/core/style-folders';
import type { LayoutPreset, LayoutPresetParts, LookSource, StoredLayoutPreset } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import {
  lockedStyles,
  lookPartsOf,
  lookPreview,
  lookRefusal,
  putLookIn,
} from '../../layout-presets/look-put-in.ts';
import { newLayoutPreset } from '../../layout-presets/layout-preset-look.ts';
import { describeError } from '../../messages.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { fittedParts, isShrunkFor, misfitOf } from '../../project/look-fit.ts';
import type { FitInto, ShapedParts } from '../../project/look-fit.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { openDialog } from '../../ui/dialog.ts';
import { Select } from '../../ui/select.ts';
import { showToast } from '../../ui/toast.ts';
import { tellFolderShrunk } from './layouts-apply.ts';
import { StartChoice } from './look-start-choice.ts';
import type { Told } from './look-start-choice.ts';
import { showPicture } from '../style/new-style-folder-dialog.ts';
import { monitorPicture } from '../style/monitor-picture.ts';
import { NewFolderFlow } from '../style/new-folder-flow.ts';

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

/** The value of the option for the project as it is: nothing of it is taken away (`keep` of `putLookIn`). */
const NOW = 'now';
/** The built-in layout preset the dialog opens on when the project is in none that a folder holds whole. */
const ARC = 'built-in:builtin:arc';
/** What the values of the options for a built-in layout preset and one of the person's own start with. */
const BUILT_IN = 'built-in:';
const MINE = 'mine:';

/**
 * The starts the project can take, those of its own shape first.
 * @internal
 */
export function startOptions(
  saved: readonly StoredLayoutPreset[],
  timeline: FitInto['timeline'],
): { value: string; label: string }[] {
  const fitting = <T>(entries: readonly T[], presetOf: (entry: T) => Pick<LayoutPreset, 'shape'>) =>
    entries
      .filter(
        (entry) =>
          misfitOf(presetOf(entry), timeline) === null || isShrunkFor(presetOf(entry), timeline),
      )
      .toSorted(
        (a, b) =>
          Number(isShrunkFor(presetOf(a), timeline)) - Number(isShrunkFor(presetOf(b), timeline)),
      );
  const size = (preset: Pick<LayoutPreset, 'shape'>): string =>
    isShrunkFor(preset, timeline) ? ' · shrinks to 56%' : '';
  return [
    ...fitting(BUILTIN_LAYOUT_PRESETS, (preset) => preset).map((preset) => ({
      value: `${BUILT_IN}${preset.id}`,
      label: `Built-in · ${preset.name}${size(preset)}`,
    })),
    { value: NOW, label: 'This project as it looks now' },
    ...fitting(saved, (entry) => entry.layoutPreset).map(({ id, layoutPreset }) => ({
      value: `${MINE}${id}`,
      label: `Mine · ${layoutPreset.manifest.name}${size(layoutPreset)}`,
    })),
  ];
}

/** @internal */
export function projectSource(
  parts: LayoutPresetParts,
  appVersion: string,
  timeline: FitInto['timeline'],
): Extract<LookSource, { kind: 'preset' }> {
  const preset = newLayoutPreset('Project', lookPartsOf(parts), appVersion, null);
  return { kind: 'preset', preset: layoutPresetOfShape(preset, shapeOf(timeline)) };
}

/** Opens the dialog; resolves when it has closed. */
export function openNewLookDialog(input: NewLookDialogInput): Promise<void> {
  const { links, state } = input;
  const inBuiltin = builtinLayoutPresetById(state.project.layoutPresetId);
  const start = inBuiltin === undefined ? ARC : `${BUILT_IN}${inBuiltin.id}`;
  return new Promise((resolve) => {
    let choice: StartChoice | null = null;
    const flow = new NewFolderFlow(links, {
      show: () => choice?.choose(choice.current),
      takeBack: () => choice?.takeBack(),
    });
    /** Whether the answer for the choice shown has come and nothing refuses it: only then can the folder be made. */
    let ready = false;
    /** Whether the folder is being made: from the click until it ended or failed. */
    let creating = false;
    let stopPicture = (): void => {};
    const dialog = openDialog({
      title: 'New style folder',
      name: 'new-look-folder',
      size: 'lg',
      onClose: () => {
        flow.close();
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

    const lookOf = (value: string): ShapedParts | null => {
      const id = value.slice((value.startsWith(BUILT_IN) ? BUILT_IN : MINE).length);
      const preset = value.startsWith(BUILT_IN)
        ? BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)
        : input.saved.find((entry) => entry.id === id)?.layoutPreset;
      if (preset === undefined) return null;
      const { shape, parts } = preset;
      return { ...(shape === undefined ? {} : { shape }), parts: lookPartsOf(parts) };
    };
    const into = (): FitInto => ({ timeline: state.committed.timeline, fit: links.fit });
    const partsOf = (value: string): LayoutPresetParts => {
      const look = lookOf(value);
      if (look === null) return {};
      const fitted = fittedParts(look, into());
      if (fitted === null) throw new Error('The skin of the project could not be read. Try again.');
      return fitted.parts;
    };
    const sourceOf = async (value: string): Promise<LookSource> => {
      if (value.startsWith(BUILT_IN)) return { kind: 'builtin', id: value.slice(BUILT_IN.length) };
      if (value.startsWith(MINE)) return { kind: 'saved', id: value.slice(MINE.length) };
      return projectSource(await input.parts(), input.appVersion(), state.committed.timeline);
    };
    const say = (told: Told): void => {
      unheld.replaceChildren();
      if (told.kind === 'unheld') {
        if (told.lines.length > 0) {
          unheld.append(
            el('p', {
              class: 'faint',
              text: unheldSentence(told.lines),
              attrs: { 'data-field': 'look-unheld-text' },
            }),
          );
        } else if (ready) {
          unheld.append(el('p', { class: 'faint', text: 'The folder holds all of this look.' }));
        }
      } else if (told.kind === 'refused') {
        unheld.append(
          el('p', {
            class: 'studio-problem',
            text: `No folder is made: ${told.text}`,
            attrs: { 'data-field': 'look-refusal', role: 'alert' },
          }),
        );
      } else if (told.kind === 'failed') {
        unheld.append(
          el('p', {
            class: 'studio-problem',
            text: `The folder could not be checked: ${told.text}`,
          }),
        );
      }
    };
    /** Why the step that puts the look of the start `value` in would be refused; null when it would not. */
    const refusalOf = (value: string, source: LookSource): string | null =>
      source.kind === 'preset'
        ? lockedStyles(state.committed.timeline, new Set(styleIdsByRole(source.preset).values()))
        : lookRefusal(partsOf(value), state, input.prefs(), links.fit);
    choice = new StartChoice(
      {
        prepare: (value) => {
          const look = value === NOW ? null : lookOf(value);
          const { timeline, fit } = into();
          if (look === null || fit === null || !isShrunkFor(look, timeline)) return null;
          return fit.prepare(look, timeline);
        },
        parts: (value) => (value === NOW ? null : partsOf(value)),
        preview: (parts) => state.preview(lookPreview(parts, state, input.prefs(), links.fit)),
        cancelPreview: () => void state.cancel(),
        check: async (value) => {
          const source = await sourceOf(value);
          const { unheld: lines } = await call('styleFolders.previewLook', { from: source });
          return { unheld: lines, refusal: refusalOf(value, source) };
        },
        tell: say,
        ready: (value) => {
          ready = value;
          create.disabled = creating || !value;
        },
        chosen: (value) => select.setValue(value),
      },
      start,
      start === ARC ? undefined : ARC,
    );
    const options = startOptions(input.saved, state.committed.timeline);
    const select = new Select({
      label: 'Start from',
      name: 'look-start',
      options,
      value: start,
      onChange: (value) => choice?.choose(value),
    });
    create.addEventListener('click', () => {
      if (creating || flow.closed) return;
      creating = true;
      create.disabled = true;
      select.disable('');
      const mark = flow.here();
      void (async () => {
        try {
          const value = choice!.current;
          const source = await sourceOf(value);
          // What would refuse the step is found before a folder is written.
          const refusal = refusalOf(value, source);
          if (refusal !== null) {
            ready = false;
            say({ kind: 'refused', text: refusal });
            return;
          }
          const answer = await call('styleFolders.createLook', { from: source });
          if (answer.status === 'cancelled') return;
          const done = await flow.finish(answer.state, mark, (folder) =>
            putLookIn({
              links,
              state,
              folder,
              label: 'New style folder',
              mark,
              prefs: input.prefs(),
              cancelled: () => flow.closed,
              shrunk: (notes) => tellFolderShrunk(state, folder.name, notes),
              ...(source.kind === 'preset' ? { keep: styleIdsByRole(source.preset) } : {}),
            }),
          );
          if (done) dialog.close();
        } catch (error) {
          showToast(describeError(error), 'error');
        } finally {
          creating = false;
          if (!flow.closed) {
            select.disable(null);
            create.disabled = !ready;
          }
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
    choice.begin();
  });
}
