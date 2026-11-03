/**
 * The preview of an `.ordprofile` file before it is imported: who made it, with which version,
 * its size, what each part holds (with a tick to import it or not), the files it packs, and what
 * will not come out as its author saw it (a skin the library lacks, styles this version does not
 * have, ffmpeg not set up for export settings that use it). Nothing is written until Import:
 * then either a new profile of the ticked parts (applied at once if asked), or the ticked parts
 * applied to the current project only.
 */

import { PROFILE_LIMITS, PROFILE_PARTS, profileWithParts } from '@ord/core';
import type { ProfileImportPreview, ProfilePart } from '@ord/core';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { formatBytes, partSummary } from './part-summaries.ts';
import { linkTracksToLayout, partRow } from './profile-dialogs.ts';

/** What the user chose to import. */
export interface ImportChoice {
  parts: ProfilePart[];
  /** The new profile's name; null to apply the parts to the current project only. */
  name: string | null;
  /** Whether to apply the new profile at once. */
  apply: boolean;
}

function note(kind: 'warn' | 'info', text: string): HTMLElement {
  return el('div', { class: `profile-note profile-note--${kind}` }, [
    icon(kind === 'warn' ? 'triangle-alert' : 'info', 'sm'),
    el('span', { text }),
  ]);
}

/** What the part `part` of the previewed file says besides its summary. */
function partNotes(preview: ProfileImportPreview, part: ProfilePart): HTMLElement[] {
  const { profile } = preview;
  if (part === 'skin' && preview.missingSkin !== null) {
    return [
      note(
        'warn',
        `The skin “${preview.missingSkin}” is not in your library: the default skin is used until you import it. Skins are never packed in profiles; they belong to their authors.`,
      ),
    ];
  }
  if (
    part === 'export' &&
    !preview.ffmpegReady &&
    profile.parts.export?.video.encoder.kind === 'ffmpeg'
  ) {
    return [
      note(
        'info',
        'FFmpeg is not set up here: set it up in Settings → Video export to export with it.',
      ),
    ];
  }
  if (part === 'tracks') {
    const named = profile.assets.filter((asset) => !asset.packed);
    return named.length === 0
      ? []
      : [
          note(
            'warn',
            `${named.length === 1 ? 'A file is' : `${named.length} files are`} only referred to (${named.map((asset) => asset.name).join(', ')}): the clips that use ${named.length === 1 ? 'it show' : 'them show'} as missing until you point them to a file with Replace file…`,
          ),
        ];
  }
  if (part === 'layout') {
    const notes: HTMLElement[] = [];
    if (preview.unknownStyles.length > 0) {
      notes.push(
        note(
          'warn',
          `Made with styles this version does not have (${preview.unknownStyles.join(', ')}): those elements show in their default style.`,
        ),
      );
    }
    if (profile.assets.length > 0) {
      notes.push(
        el(
          'div',
          { class: 'profile-files' },
          profile.assets.map((asset) =>
            el('div', { class: 'profile-file' }, [
              el('span', { class: 'profile-file__type', text: asset.type }),
              el('span', {
                class: 'profile-file__name',
                text: asset.packed ? asset.name : `${asset.name} (not packed)`,
              }),
              el('span', { text: formatBytes(asset.bytes) }),
            ]),
          ),
        ),
      );
    }
    return notes;
  }
  return [];
}

/**
 * Shows what `preview` holds; `run` imports the choice (the dialog stays open, its button
 * disabled, until it settles, and closes when it succeeds).
 */
export function openImportDialog(
  preview: ProfileImportPreview,
  run: (choice: ImportChoice) => Promise<void>,
): void {
  const { profile } = preview;
  const { manifest } = profile;
  const dialog = openDialog({ title: 'Import style profile', name: 'profile-import', size: 'lg' });
  const made = [
    preview.fileName,
    formatBytes(preview.bytes),
    `made with osu-replay-director ${manifest.appVersion}`,
  ].join(' · ');
  const rows = PROFILE_PARTS.filter((part) => Object.hasOwn(profile.parts, part)).map((part) =>
    partRow(part, partSummary(profile, part), true, partNotes(preview, part)),
  );
  linkTracksToLayout(rows);
  const name = el('input', {
    attrs: {
      type: 'text',
      maxlength: String(PROFILE_LIMITS.name),
      value: manifest.name,
      'aria-label': 'Name of the new profile',
      'data-field': 'import-name',
    },
  });
  const radio = (value: string, checked: boolean): HTMLInputElement =>
    el('input', {
      attrs: {
        type: 'radio',
        name: 'profile-import-mode',
        value,
        'data-field': `mode-${value}`,
        ...(checked ? { checked: '' } : {}),
      },
    });
  const asNew = radio('new', true);
  const merge = radio('merge', false);
  const applyBox = el('input', { attrs: { type: 'checkbox', 'data-field': 'import-apply' } });
  dialog.body.append(
    el('div', { class: 'profile-file-head' }, [
      el('span', { class: 'profile-file-head__icon', text: '.ord' }),
      el('div', {}, [
        el('div', {}, [
          el('b', { text: manifest.name }),
          manifest.author === ''
            ? null
            : el('span', { class: 'faint', text: ` by ${manifest.author}` }),
        ]),
        el('small', { class: 'faint', text: made }),
        manifest.description === null ? null : el('p', { text: manifest.description }),
      ]),
    ]),
    el('p', { text: 'Choose what to import. Nothing changes until you press Import.' }),
    el(
      'div',
      { class: 'profile-parts' },
      rows.map((entry) => entry.row),
    ),
    el('div', { class: 'profile-modes' }, [
      el('label', { class: 'profile-mode' }, [asNew, 'Import as a new profile']),
      el('span', { class: 'input input--sm' }, [name]),
      el('label', { class: 'profile-mode' }, [applyBox, 'and apply it']),
    ]),
    el('div', { class: 'profile-modes' }, [
      el('label', { class: 'profile-mode' }, [
        merge,
        'Only apply the ticked parts to the current project (no new profile)',
      ]),
    ]),
  );
  const count = el('span', { class: 'faint profile-count' });
  const go = el('button', {
    class: 'btn btn--primary',
    text: 'Import',
    attrs: { type: 'button', 'data-action': 'confirm' },
  });
  const cancel = el('button', {
    class: 'btn',
    text: 'Cancel',
    attrs: { type: 'button', 'data-action': 'cancel' },
  });
  cancel.addEventListener('click', () => dialog.close());
  const chosen = (): ProfilePart[] =>
    rows.filter((entry) => entry.box.checked).map((entry) => entry.box.dataset.part as ProfilePart);
  const update = (): void => {
    const parts = chosen();
    // The files the chosen parts use: those the import copies.
    const files = profileWithParts(profile, parts).assets;
    const bytes = files.reduce((sum, asset) => sum + asset.bytes, 0);
    count.textContent =
      `${parts.length} of ${rows.length} parts` +
      (files.length > 0 ? ` · ${formatBytes(bytes)} of files will be copied` : '');
    const named = merge.checked || name.value.trim() !== '';
    go.disabled = parts.length === 0 || !named;
    go.textContent =
      parts.length === 0 ? 'Import' : `Import ${parts.length} part${parts.length === 1 ? '' : 's'}`;
    name.disabled = merge.checked;
    applyBox.disabled = merge.checked;
  };
  for (const entry of rows) entry.box.addEventListener('change', update);
  for (const input of [asNew, merge, name]) {
    input.addEventListener('input', update);
    input.addEventListener('change', update);
  }
  go.addEventListener('click', () => {
    go.disabled = true;
    const choice: ImportChoice = {
      parts: chosen(),
      name: merge.checked ? null : name.value.trim(),
      apply: merge.checked || applyBox.checked,
    };
    run(choice).then(
      () => dialog.close(),
      () => update(),
    );
  });
  update();
  dialog.footer.append(count, cancel, go);
  go.focus();
}
