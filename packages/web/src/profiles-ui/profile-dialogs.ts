/**
 * The dialogs of style profiles: a name (to save or rename one), the export of an `.ordprofile`
 * file with the parts to include, and the confirmation of a delete.
 */

import { PROFILE_LIMITS, PROFILE_PARTS } from '@ord/core';
import type { ProfilePart, StoredProfile } from '@ord/core';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { PART_TITLES, partSummary } from './part-summaries.ts';

function button(
  content: (Node | string)[],
  className: string,
  action: string,
  onClick: () => void,
): HTMLButtonElement {
  const element = el(
    'button',
    { class: className, attrs: { type: 'button', 'data-action': action } },
    content,
  );
  element.addEventListener('click', onClick);
  return element;
}

/** Asks for a profile's name; resolves to it (trimmed), or null when the dialog was closed. */
export function askProfileName(options: {
  title: string;
  value: string;
  action: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const dialog = openDialog({
      title: options.title,
      name: 'profile-name',
      size: 'sm',
      onClose: () => resolve(result),
    });
    const input = el('input', {
      attrs: {
        type: 'text',
        maxlength: String(PROFILE_LIMITS.name),
        value: options.value,
        'aria-label': 'Profile name',
        'data-field': 'profile-name',
      },
    });
    const ok = button([options.action], 'btn btn--primary', 'confirm', () => {
      const name = input.value.trim();
      if (name === '') return;
      result = name;
      dialog.close();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') ok.click();
    });
    dialog.body.append(el('label', { class: 'input' }, [input]));
    dialog.footer.append(
      button(['Cancel'], 'btn', 'cancel', () => dialog.close()),
      ok,
    );
    input.focus();
    input.select();
  });
}

/** Asks before a profile is deleted; resolves to whether it was confirmed. */
export function confirmProfileDelete(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    let confirmed = false;
    const dialog = openDialog({
      title: 'Delete this style profile?',
      name: 'confirm-delete',
      size: 'sm',
      onClose: () => resolve(confirmed),
    });
    dialog.body.append(
      el('p', {
        text: `“${name}” will no longer be listed. Videos made with it stay as they are.`,
      }),
      el('p', { class: 'faint', text: 'It goes to the system’s trash, where it can be restored.' }),
    );
    const cancel = button(['Cancel'], 'btn', 'cancel', () => dialog.close());
    dialog.footer.append(
      cancel,
      button([icon('trash-2'), 'Delete'], 'btn btn--danger', 'confirm', () => {
        confirmed = true;
        dialog.close();
      }),
    );
    cancel.focus();
  });
}

/** A part's row: a checkbox, its title and what the profile has in it. */
export function partRow(
  part: ProfilePart,
  summary: string,
  checked: boolean,
  extra: HTMLElement[] = [],
): { row: HTMLElement; box: HTMLInputElement } {
  const box = el('input', {
    attrs: { type: 'checkbox', 'data-part': part, ...(checked ? { checked: '' } : {}) },
  });
  const row = el('label', { class: 'profile-part', attrs: { 'data-part-row': part } }, [
    box,
    el('span', { class: 'profile-part__text' }, [
      el('b', { text: PART_TITLES[part] }),
      el('small', { text: summary }),
      ...extra,
    ]),
  ]);
  const sync = (): void => {
    row.classList.toggle('is-off', !box.checked);
  };
  box.addEventListener('change', sync);
  sync();
  return { row, box };
}

/**
 * Ties the tracks part to the layout in a list of part rows: its clips show the layout's
 * elements, so ticking the tracks ticks the layout, and unticking the layout unticks the tracks.
 */
export function linkTracksToLayout(rows: readonly { box: HTMLInputElement }[]): void {
  const find = (part: ProfilePart) => rows.find((entry) => entry.box.dataset.part === part);
  const layout = find('layout');
  const tracks = find('tracks');
  if (layout === undefined || tracks === undefined) return;
  const changed = (box: HTMLInputElement): void => {
    box.dispatchEvent(new Event('change', { bubbles: true }));
  };
  tracks.box.addEventListener('change', () => {
    if (tracks.box.checked && !layout.box.checked) {
      layout.box.checked = true;
      changed(layout.box);
    }
  });
  layout.box.addEventListener('change', () => {
    if (!layout.box.checked && tracks.box.checked) {
      tracks.box.checked = false;
      changed(tracks.box);
    }
  });
}

/**
 * The application of `stored` to the project, part by part (all ticked): `run` applies the parts
 * ticked as one step of the project's history; the dialog closes when it is done.
 */
export function openApplyDialog(stored: StoredProfile, run: (parts: ProfilePart[]) => void): void {
  const { profile } = stored;
  const dialog = openDialog({
    title: `Apply “${profile.manifest.name}”`,
    name: 'profile-apply',
    size: 'md',
  });
  const note = (text: string): HTMLElement => el('small', { class: 'faint', text });
  const rows = PROFILE_PARTS.filter((part) => Object.hasOwn(profile.parts, part)).map((part) =>
    partRow(
      part,
      partSummary(profile, part),
      true,
      part === 'tracks'
        ? [
            note(
              'Replaces this project’s element and sound tracks, their groups and links. The main track, the game audio, the cards’ music and your cuts of the play stay.',
            ),
          ]
        : part === 'layout'
          ? [
              note(
                'Elements shown get clips by the rules of a new time line when the tracks are not applied too.',
              ),
            ]
          : [],
    ),
  );
  linkTracksToLayout(rows);
  dialog.body.append(
    el('p', { text: 'Choose what to apply to this project. It is one step you can undo.' }),
    el(
      'div',
      { class: 'profile-parts' },
      rows.map((entry) => entry.row),
    ),
  );
  const go = button(['Apply'], 'btn btn--primary', 'confirm', () => {
    const parts = rows.filter((entry) => entry.box.checked).map((entry) => entry.box.dataset.part);
    dialog.close();
    run(parts as ProfilePart[]);
  });
  const update = (): void => {
    go.disabled = !rows.some((entry) => entry.box.checked);
  };
  for (const entry of rows) entry.box.addEventListener('change', update);
  update();
  dialog.footer.append(
    button(['Cancel'], 'btn', 'cancel', () => dialog.close()),
    go,
  );
}

/**
 * The export of `stored` as an `.ordprofile` file: the parts it has (all ticked) and the author
 * to write in it. `save` writes the file (through the save dialog) and resolves to its name, or
 * null when that dialog was cancelled.
 */
export function openExportDialog(
  stored: StoredProfile,
  save: (parts: ProfilePart[], author: string) => Promise<string | null>,
  done: (fileName: string) => void,
  failed: (error: unknown) => void,
): void {
  const { profile } = stored;
  const dialog = openDialog({
    title: `Export “${profile.manifest.name}”`,
    name: 'profile-export',
    size: 'md',
  });
  const rows = PROFILE_PARTS.filter((part) => Object.hasOwn(profile.parts, part)).map((part) =>
    partRow(part, partSummary(profile, part), true, [
      ...(part === 'skin'
        ? [el('small', { class: 'faint', text: 'Only the skin’s name is saved, never its files.' })]
        : []),
    ]),
  );
  linkTracksToLayout(rows);
  const author = el('input', {
    attrs: {
      type: 'text',
      maxlength: String(PROFILE_LIMITS.author),
      value: profile.manifest.author,
      placeholder: 'Your name or channel (optional)',
      'aria-label': 'Author',
      'data-field': 'profile-author',
    },
  });
  dialog.body.append(
    el('p', { text: 'Makes an .ordprofile file to share or keep. Choose what to include.' }),
    el(
      'div',
      { class: 'profile-parts' },
      rows.map((entry) => entry.row),
    ),
    el('label', { class: 'profile-field' }, [
      el('span', { text: 'Author' }),
      el('span', { class: 'input' }, [author]),
    ]),
  );
  const go = button([icon('download'), 'Save .ordprofile…'], 'btn btn--primary', 'confirm', () => {
    const parts = rows.filter((entry) => entry.box.checked).map((entry) => entry.box.dataset.part);
    go.disabled = true;
    save(parts as ProfilePart[], author.value).then(
      (fileName) => {
        go.disabled = false;
        if (fileName === null) return;
        dialog.close();
        done(fileName);
      },
      (error: unknown) => {
        go.disabled = false;
        failed(error);
      },
    );
  });
  const update = (): void => {
    go.disabled = !rows.some((entry) => entry.box.checked);
  };
  for (const entry of rows) entry.box.addEventListener('change', update);
  update();
  dialog.footer.append(
    button(['Cancel'], 'btn', 'cancel', () => dialog.close()),
    go,
  );
}
