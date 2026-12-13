/**
 * The import panel: what Add file shows for the files the user chose, before anything is copied,
 * linked or converted. One file gets the full panel (what is in it, what it needs, how to keep
 * it); several get a row each. It resolves to the files to import with the choices made, or null
 * when the user cancelled.
 */

import type { FfmpegInfo, MediaImportItem, MediaInspection } from '@ord/core';
import { el } from '../../../dom.ts';
import { openDialog } from '../../../ui/dialog.ts';
import { manyBody } from './import-many.ts';
import {
  importItems,
  importable,
  initialChoice,
  isLibraryFile,
  primaryLabel,
  summaryOf,
} from '../../../assets/import-model.ts';
import type { ImportChoice } from '../../../assets/import-model.ts';
import { poster } from './import-poster.ts';
import { soundsBlock, storageOptions, verdictCard, whatIsInTheFile } from './import-parts.ts';
import type { PartsHost } from './import-parts.ts';

/** What the foot of the panel of a file that can be imported says. */
const NOTE_WHILE_IMPORTING =
  'You can keep editing while it runs, and cancel at any time. The original file is never modified.';

/** Where the files of a drop go once they are imported: said in the panel, and on its main button. */
export interface Destination {
  /** "Dropped on the timeline: the clips are laid one after another on V2 from 0:41.20." */
  readonly text: string;
  /** What the main button adds to its label: "place" or "add"; null for a drop that only imports. */
  readonly after: 'place' | 'add' | null;
}

/** What the panel needs of the rest of the page. */
export interface ImportPanelHost {
  /** The user's ffmpeg now (shown as the converter); null when it cannot be asked. */
  ffmpeg(): Promise<FfmpegInfo | null>;
  /** The settings' ffmpeg row. */
  openSettings(): void;
  /** What importing the files would do now (the user installed ffmpeg). */
  recheck(tokens: readonly string[]): Promise<MediaInspection[]>;
}

/** The picture at the top of the one-file panel: the file's kind, its name and where it is. */
function fileHead(inspection: MediaInspection): HTMLElement {
  return el('div', { class: 'ip-head' }, [
    el('div', { class: 'ip-head__icon' }, [poster(inspection)]),
    el('div', {}, [
      el('div', { class: 'ip-head__name', text: inspection.name }),
      el('div', { class: 'ip-head__path', text: inspection.displayPath }),
    ]),
  ]);
}

/** The body of the panel of one file. */
function oneBody(
  inspection: MediaInspection,
  choice: ImportChoice,
  parts: PartsHost,
  change: () => void,
): HTMLElement[] {
  const left = el('div', { class: 'ip-left' }, [
    whatIsInTheFile(inspection),
    soundsBlock(inspection, choice, change),
  ]);
  const grid = el('div', { class: 'ip-grid' }, [
    left,
    verdictCard(inspection, choice, parts, change),
  ]);
  return [
    fileHead(inspection),
    ...(isLibraryFile(inspection) || inspection.outcome === 'refused'
      ? [verdictCard(inspection, choice, parts, change)]
      : [grid, ...(importable(inspection) ? [storageOptions(inspection, choice, change)] : [])]),
  ];
}

/**
 * Shows the panel for `first`. Resolves to the items `media.import` takes (the files that can be
 * imported, with the choices made), or null when the user cancels or there is nothing to import.
 */
export function openImportPanel(
  first: readonly MediaInspection[],
  host: ImportPanelHost,
  destination: Destination | null = null,
): Promise<MediaImportItem[] | null> {
  return new Promise((resolve) => {
    let inspections = [...first];
    let ffmpeg: FfmpegInfo | null = null;
    const choices = new Map<string, ImportChoice>();
    const expanded = new Set<string>();
    let result: MediaImportItem[] | null = null;
    const several = (): boolean => inspections.length > 1;
    const { body, footer, close } = openDialog({
      title: several() ? `Import ${inspections.length} files` : 'Import file',
      name: 'import-panel',
      size: 'lg',
      onClose: () => resolve(result),
    });
    const note = el('span', { class: 'ip-foot__note', text: NOTE_WHILE_IMPORTING });
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    cancel.addEventListener('click', close);
    const confirm = el('button', {
      class: 'btn btn--primary',
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    confirm.addEventListener('click', () => {
      result = importItems(inspections, choices);
      close();
    });
    const summary = el('span', { class: 'ip-foot__summary', attrs: { 'data-part': 'summary' } });
    footer.append(note, summary, cancel, confirm);
    const parts: PartsHost = {
      get ffmpeg() {
        return ffmpeg;
      },
      openSettings: () => host.openSettings(),
      recheck: () => {
        void host
          .recheck(inspections.map((inspection) => inspection.token))
          .then((next) => {
            inspections = next;
            draw();
          })
          // A check that failed leaves the panel as it was.
          .catch(() => undefined);
      },
    };

    function draw(): void {
      for (const inspection of inspections) {
        if (!choices.has(inspection.token))
          choices.set(inspection.token, initialChoice(inspection));
      }
      const focus =
        document.activeElement instanceof HTMLElement
          ? focusSelector(document.activeElement)
          : null;
      const change = (): void => draw();
      body.replaceChildren(
        ...(destination === null
          ? []
          : [
              el('div', { class: 'ip-destination', attrs: { 'data-part': 'destination' } }, [
                el('span', { text: destination.text }),
              ]),
            ]),
        ...(several()
          ? manyBody(inspections, choices, parts, expanded, change, draw)
          : oneBody(inspections[0]!, choices.get(inspections[0]!.token)!, parts, change)),
      );
      const items = importItems(inspections, choices);
      confirm.disabled = items.length === 0;
      if (several()) {
        const then = destination?.after ?? null;
        const all = items.length === 0 ? 'Import all' : `Import all (${items.length})`;
        confirm.textContent = then === null ? all : `${all} & ${then}`;
        summary.textContent = summaryOf(inspections, choices);
        note.hidden = true;
      } else {
        const one = inspections[0]!;
        const then = destination?.after ?? null;
        const label = importable(one) ? primaryLabel(one, choices.get(one.token)!) : 'Import';
        confirm.textContent = then === null || !importable(one) ? label : `${label} & ${then}`;
        summary.textContent = '';
        note.hidden = false;
        note.textContent = importable(one) ? NOTE_WHILE_IMPORTING : 'Nothing has been imported.';
        cancel.textContent = importable(one) ? 'Cancel' : 'Close';
      }
      if (focus !== null) body.querySelector<HTMLElement>(focus)?.focus();
    }
    void host.ffmpeg().then((info) => {
      ffmpeg = info;
      draw();
    });
    draw();
  });
}

/** A selector that finds the control that has the focus again once the panel is drawn anew; null for any other element. */
function focusSelector(element: HTMLElement): string | null {
  const group = element.closest('[data-segmented]')?.getAttribute('data-segmented');
  const value = element.getAttribute('data-value');
  if (group !== null && group !== undefined && value !== null) {
    return `[data-segmented="${group}"] [data-value="${value}"]`;
  }
  for (const name of ['data-sound', 'data-store']) {
    const own = element.getAttribute(name);
    if (own !== null) return `[${name}="${own}"]`;
  }
  return null;
}
