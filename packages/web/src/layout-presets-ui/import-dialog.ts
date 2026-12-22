/**
 * The preview of an `.ordlayout` file before it is imported: who made it, with which version,
 * its size, what each part holds (with a tick to import it or not), the files it packs, and what
 * will not come out as its author saw it (a skin the library lacks, styles this version does not
 * have, ffmpeg not set up for export settings that use it). Nothing is written until Import:
 * then either a new layout preset of the ticked parts (applied at once if asked), or the ticked parts
 * applied to the current project only.
 */

import {
  holdsOnlyLegacyTheme,
  LAYOUT_PRESET_LIMITS,
  LAYOUT_PRESET_PARTS,
  layoutPresetWithParts,
} from '@ord/core';
import type {
  LayoutPresetImportPreview,
  LayoutPresetImportStylePack,
  LayoutPresetPart,
  StylePackChoice,
} from '@ord/core';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { formatBytes } from '../text-format.ts';
import { partSummary } from './part-summaries.ts';
import { legacyThemeNote, partRow } from './layout-preset-dialogs.ts';

/** What the user chose to import. */
export interface ImportChoice {
  parts: LayoutPresetPart[];
  /** The new layout preset's name; null to apply the parts to the current project only. */
  name: string | null;
  /** Whether to apply the new layout preset at once. */
  apply: boolean;
  /** For each style pack the user has in another version: which one to use. */
  stylePacks: Record<string, StylePackChoice>;
}

/**
 * One style pack the file carries: what it is and what happens to it (installed with the layout
 * preset, already installed, or installed in another version: then the user chooses). The
 * choice is read from the radio buttons named after the pack (`data-pack`).
 */
function packRow(pack: LayoutPresetImportStylePack): HTMLElement {
  const label = `${pack.name} ${pack.version}`;
  const head = el('div', { class: 'layout-preset-pack__head' }, [
    el('b', { text: label }),
    el('span', { class: 'faint', text: ` ${pack.id}` }),
  ]);
  if (pack.state !== 'conflict') {
    return el('div', { class: 'layout-preset-pack', attrs: { 'data-pack': pack.id } }, [
      head,
      el('small', {
        class: 'faint',
        text: pack.state === 'new' ? 'Will be installed' : 'Already installed',
      }),
    ]);
  }
  const radio = (value: StylePackChoice, text: string): HTMLElement =>
    el('label', { class: 'layout-preset-mode' }, [
      el('input', {
        attrs: {
          type: 'radio',
          name: `pack-${pack.id}`,
          value,
          'data-pack-choice': pack.id,
          ...(value === 'mine' ? { checked: '' } : {}),
        },
      }),
      text,
    ]);
  return el('div', { class: 'layout-preset-pack', attrs: { 'data-pack': pack.id } }, [
    head,
    el('small', {
      class: 'faint',
      text: `You have version ${pack.installedVersion ?? '?'} installed.`,
    }),
    radio('preset', `Use the layout preset's (${pack.version})`),
    radio('mine', `Keep mine (${pack.installedVersion ?? '?'})`),
  ]);
}

function note(kind: 'warn' | 'info', text: string): HTMLElement {
  return el('div', { class: `layout-preset-note layout-preset-note--${kind}` }, [
    icon(kind === 'warn' ? 'triangle-alert' : 'info', 'sm'),
    el('span', { text }),
  ]);
}

/** What the part `part` of the previewed file says besides its summary. */
function partNotes(preview: LayoutPresetImportPreview, part: LayoutPresetPart): HTMLElement[] {
  const { layoutPreset } = preview;
  if (part === 'skin' && preview.missingSkin !== null) {
    return [
      note(
        'warn',
        `The skin “${preview.missingSkin}” is not in your library: the default skin is used until you import it. Skins are never packed in layout presets; they belong to their authors.`,
      ),
    ];
  }
  if (
    part === 'export' &&
    !preview.ffmpegReady &&
    layoutPreset.parts.export?.video.encoder.kind === 'ffmpeg'
  ) {
    return [
      note(
        'info',
        'FFmpeg is not set up here: set it up in Settings → Video export to export with it.',
      ),
    ];
  }
  if (part === 'tracks') {
    const notes: HTMLElement[] = [];
    const named = layoutPreset.assets.filter((asset) => !asset.packed);
    if (named.length > 0) {
      notes.push(
        note(
          'warn',
          `${named.length === 1 ? 'A file is' : `${named.length} files are`} only referred to (${named.map((asset) => asset.name).join(', ')}): the clips that use ${named.length === 1 ? 'it show' : 'them show'} as missing until you point them to a file with Replace file…`,
        ),
      );
    }
    if (preview.unknownStyles.length > 0) {
      notes.push(
        note(
          'warn',
          `Made with styles this version does not have (${preview.unknownStyles.join(', ')}): those clips show in their default style.`,
        ),
      );
    }
    if (layoutPreset.assets.length > 0) {
      notes.push(
        el(
          'div',
          { class: 'layout-preset-files' },
          layoutPreset.assets.map((asset) =>
            el('div', { class: 'layout-preset-file' }, [
              el('span', { class: 'layout-preset-file__type', text: asset.type }),
              el('span', {
                class: 'layout-preset-file__name',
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
 * disabled, until it settles, and closes when it succeeds). `misfit` is why it cannot be applied to
 * the project that is open: it can then only be kept. `nameRefusal` is why it cannot be kept under
 * a name, null when it can.
 */
export function openImportDialog(
  preview: LayoutPresetImportPreview,
  run: (choice: ImportChoice) => Promise<void>,
  misfit: string | null = null,
  nameRefusal: (name: string) => string | null = () => null,
): void {
  const { layoutPreset } = preview;
  const { manifest } = layoutPreset;
  const dialog = openDialog({
    title: 'Import layout preset',
    name: 'layout-preset-import',
    size: 'lg',
  });
  const made = [
    preview.fileName,
    formatBytes(preview.bytes),
    `made with osu-replay-director ${manifest.appVersion}`,
  ].join(' · ');
  const rows = LAYOUT_PRESET_PARTS.filter((part) => Object.hasOwn(layoutPreset.parts, part)).map(
    (part) => partRow(part, partSummary(layoutPreset, part), true, partNotes(preview, part)),
  );
  // The theme of a version 1 file is no part to tick; a file of nothing else can be used as it is.
  const onlyTheme = holdsOnlyLegacyTheme(layoutPreset.parts);
  const name = el('input', {
    attrs: {
      type: 'text',
      maxlength: String(LAYOUT_PRESET_LIMITS.name),
      value: manifest.name,
      'aria-label': 'Name of the new layout preset',
      'data-field': 'import-name',
    },
  });
  const radio = (value: string, checked: boolean): HTMLInputElement =>
    el('input', {
      attrs: {
        type: 'radio',
        name: 'layout-preset-import-mode',
        value,
        'data-field': `mode-${value}`,
        ...(checked ? { checked: '' } : {}),
      },
    });
  const asNew = radio('new', true);
  const merge = radio('merge', false);
  const refused = el('p', {
    class: 'layout-preset-note layout-preset-note--warn',
    attrs: { 'data-field': 'import-name-refused' },
  });
  const applyBox = el('input', { attrs: { type: 'checkbox', 'data-field': 'import-apply' } });
  dialog.body.append(
    el('div', { class: 'layout-preset-file-head' }, [
      el('span', { class: 'layout-preset-file-head__icon', text: '.ord' }),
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
      { class: 'layout-preset-parts' },
      rows.map((entry) => entry.row),
    ),
    ...(layoutPreset.parts.theme !== undefined
      ? [el('p', { class: 'faint', text: legacyThemeNote(onlyTheme) })]
      : []),
    ...(preview.stylePacks.length === 0
      ? []
      : [
          el('div', { class: 'layout-preset-packs', attrs: { 'data-field': 'style-packs' } }, [
            el('div', { class: 'studio-sec', text: 'Style packs' }),
            ...preview.stylePacks.map(packRow),
          ]),
        ]),
    el('div', { class: 'layout-preset-modes' }, [
      el('label', { class: 'layout-preset-mode' }, [asNew, 'Import as a new layout preset']),
      el('span', { class: 'input input--sm' }, [name]),
      el('label', { class: 'layout-preset-mode' }, [applyBox, 'and apply it']),
    ]),
    refused,
    el('div', { class: 'layout-preset-modes' }, [
      el('label', { class: 'layout-preset-mode' }, [
        merge,
        'Only apply the ticked parts to the current project (no new layout preset)',
      ]),
    ]),
    ...(misfit === null
      ? []
      : [el('p', { class: 'faint', text: misfit, attrs: { 'data-field': 'import-misfit' } })]),
  );
  merge.disabled = misfit !== null;
  const count = el('span', { class: 'faint layout-preset-count' });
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
  const chosen = (): LayoutPresetPart[] =>
    rows
      .filter((entry) => entry.box.checked)
      .map((entry) => entry.box.dataset.part as LayoutPresetPart);
  const update = (): void => {
    const parts = chosen();
    // The files the chosen parts use: those the import copies.
    const files = layoutPresetWithParts(layoutPreset, parts).assets;
    const bytes = files.reduce((sum, asset) => sum + asset.bytes, 0);
    count.textContent =
      `${parts.length} of ${rows.length} parts` +
      (files.length > 0 ? ` · ${formatBytes(bytes)} of files will be copied` : '');
    const named = merge.checked || name.value.trim() !== '';
    const refusal = merge.checked ? null : nameRefusal(name.value);
    refused.hidden = refusal === null;
    refused.textContent = refusal ?? '';
    go.disabled = (parts.length === 0 && !onlyTheme) || !named || refusal !== null;
    go.textContent =
      parts.length === 0 ? 'Import' : `Import ${parts.length} part${parts.length === 1 ? '' : 's'}`;
    name.disabled = merge.checked;
    applyBox.disabled = merge.checked || misfit !== null;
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
      stylePacks: Object.fromEntries(
        preview.stylePacks
          .filter((pack) => pack.state === 'conflict')
          .map((pack) => [
            pack.id,
            dialog.body.querySelector<HTMLInputElement>(
              `input[data-pack-choice="${pack.id}"]:checked`,
            )?.value === 'preset'
              ? 'preset'
              : 'mine',
          ]),
      ) as Record<string, StylePackChoice>,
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
