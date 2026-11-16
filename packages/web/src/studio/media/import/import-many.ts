/**
 * The import panel for several files: one row for each with what is in it in a line, whether it is
 * ready, needs conversion or cannot be imported, whether to copy or link it and what to do with
 * its sound; Details opens the full list of facts. Files of the library (a replay, a beatmap) are
 * listed apart, as not media. A bar tells when some files cannot be converted for lack of ffmpeg.
 */

import type { MediaInspection } from '@ord/core';
import { el } from '../../../dom.ts';
import { formatBytes } from '../../../messages.ts';
import { icon } from '../../../ui/icons.ts';
import { Segmented } from '../../../ui/segmented.ts';
import { importable, isLibraryFile, oneLine, resultWord, soundSummary } from './import-model.ts';
import type { ImportChoice } from './import-model.ts';
import { poster } from './import-poster.ts';
import { soundsBlock, whatIsInTheFile } from './import-parts.ts';
import type { PartsHost } from './import-parts.ts';

function resultBadge(inspection: MediaInspection): HTMLElement {
  const tone = isLibraryFile(inspection)
    ? 'library'
    : inspection.outcome === 'ready'
      ? 'ready'
      : inspection.outcome === 'convert'
        ? 'convert'
        : 'blocked';
  return el('span', {
    class: `ip-badge ip-badge--${tone}`,
    text: resultWord(inspection),
    attrs: { 'data-result': tone },
  });
}

/** "Copy | Link", with what decided the default under it. */
function keepAs(
  inspection: MediaInspection,
  choice: ImportChoice,
  change: () => void,
): HTMLElement {
  const converts = inspection.outcome === 'convert';
  if (!importable(inspection)) return el('div', { class: 'ip-keep' });
  const control = new Segmented<'copy' | 'link'>({
    label: 'Keep as',
    name: 'import-store',
    options: [
      { value: 'copy', label: 'Copy' },
      { value: 'link', label: 'Link' },
    ],
    value: converts || !inspection.linkable ? 'copy' : choice.store,
    onChange: (value) => {
      choice.store = value;
      change();
    },
  });
  const buttons = control.element.querySelectorAll('button');
  if (converts || !inspection.linkable) {
    const link = buttons[1];
    if (link !== undefined) {
      link.disabled = true;
      // On the control, not the button: a disabled button takes no pointer events.
      control.element.dataset.tip = converts
        ? 'A converted copy is kept'
        : 'This file cannot be linked';
    }
  }
  const note = converts
    ? 'converted copy is kept'
    : inspection.stillWriting
      ? 'still being written'
      : inspection.linkable &&
          choice.store === 'link' &&
          inspection.bytes > 0 &&
          inspection.defaults.store === 'link'
        ? 'large file: link suggested'
        : null;
  return el('div', { class: 'ip-keep' }, [
    control.element,
    note === null ? null : el('small', { text: note }),
  ]);
}

/** "Each | Mixed | None" for a file with several sound tracks; the count for one; nothing for none. */
function soundColumn(
  inspection: MediaInspection,
  choice: ImportChoice,
  change: () => void,
): HTMLElement {
  if (!importable(inspection) || inspection.sounds.length === 0)
    return el('div', { class: 'ip-sound' });
  if (inspection.sounds.length === 1) {
    return el('div', { class: 'ip-sound' }, [el('small', { text: soundSummary(inspection) })]);
  }
  const all = inspection.sounds.map((track) => track.index);
  const mode = choice.sounds.tracks.length === 0 ? 'none' : choice.sounds.mix ? 'mixed' : 'each';
  const control = new Segmented<'each' | 'mixed' | 'none'>({
    label: 'Sound',
    name: 'import-sound',
    options: [
      { value: 'each', label: 'Each track' },
      { value: 'mixed', label: 'Mixed' },
      { value: 'none', label: 'None' },
    ],
    value: mode,
    onChange: (value) => {
      choice.sounds = { tracks: value === 'none' ? [] : all, mix: value === 'mixed' };
      change();
    },
  });
  return el('div', { class: 'ip-sound' }, [
    control.element,
    el('small', { text: soundSummary(inspection) }),
  ]);
}

/** One file's row. */
function row(
  inspection: MediaInspection,
  choice: ImportChoice,
  expanded: Set<string>,
  change: () => void,
  redraw: () => void,
): HTMLElement {
  const open = expanded.has(inspection.token);
  const details = el('button', {
    class: 'btn btn--sm btn--ghost',
    text: open ? 'Details ▴' : 'Details ▾',
    attrs: { type: 'button', 'aria-expanded': String(open), 'data-action': 'details' },
  });
  details.addEventListener('click', () => {
    if (open) expanded.delete(inspection.token);
    else expanded.add(inspection.token);
    redraw();
  });
  const reason = inspection.facts.find((fact) => fact.reason !== null)?.reason ?? null;
  const summary = isLibraryFile(inspection)
    ? (inspection.refusal ?? '')
    : inspection.outcome === 'refused'
      ? (inspection.refusal ?? '')
      : inspection.outcome === 'ready'
        ? 'Read as it is · nothing is converted'
        : `${inspection.conversion?.label ?? ''}${reason === null ? '' : ` · ${reason.title}`}`;
  const main = el(
    'div',
    {
      class: `ip-row${inspection.outcome === 'blocked' || inspection.outcome === 'refused' ? ' ip-row--bad' : ''}${isLibraryFile(inspection) ? ' ip-row--library' : ''}`,
      attrs: { 'data-file': inspection.token, 'data-outcome': inspection.outcome },
    },
    [
      el('div', { class: 'ip-row__thumb' }, [poster(inspection)]),
      el('div', { class: 'ip-row__main' }, [
        el('div', { class: 'ip-row__name', text: inspection.name }),
        el('div', {
          class: 'ip-row__line',
          text: isLibraryFile(inspection) ? formatBytes(inspection.bytes) : oneLine(inspection),
        }),
        el('div', { class: 'ip-row__why', text: summary }),
      ]),
      resultBadge(inspection),
      keepAs(inspection, choice, change),
      soundColumn(inspection, choice, change),
      importable(inspection) ? details : el('span'),
    ],
  );
  if (!open) return main;
  main.append(
    el('div', { class: 'ip-row__details' }, [
      whatIsInTheFile(inspection),
      soundsBlock(inspection, choice, change) ?? el('div'),
    ]),
  );
  return main;
}

/** The body of the panel of several files: the ffmpeg bar, the rows, and the files that are not media. */
export function manyBody(
  inspections: readonly MediaInspection[],
  choices: ReadonlyMap<string, ImportChoice>,
  host: PartsHost,
  expanded: Set<string>,
  change: () => void,
  redraw: () => void,
): HTMLElement[] {
  const media = inspections.filter((inspection) => !isLibraryFile(inspection));
  const library = inspections.filter(isLibraryFile);
  const blocked = media.filter((inspection) => inspection.outcome === 'blocked');
  const parts: HTMLElement[] = [];
  if (blocked.length > 0) {
    const again = el('button', {
      class: 'btn btn--sm',
      text: 'I installed it · check again',
      attrs: { type: 'button', 'data-action': 'recheck' },
    });
    again.addEventListener('click', () => host.recheck());
    const settings = el('button', {
      class: 'btn btn--sm',
      text: 'Open Settings',
      attrs: { type: 'button', 'data-action': 'open-settings' },
    });
    settings.addEventListener('click', () => host.openSettings());
    parts.push(
      el('div', { class: 'ip-bar', attrs: { 'data-part': 'ffmpeg-bar' } }, [
        icon('circle-x'),
        el('span', {}, [
          el('b', { text: `${blocked.length} of these files need ffmpeg` }),
          ' to be converted, and it was not found on this computer. Install it (',
          el('code', { text: 'winget install Gyan.FFmpeg' }),
          ' · ',
          el('code', { text: 'brew install ffmpeg' }),
          ') or choose it in Settings › Video export › ffmpeg. The others are imported.',
        ]),
        settings,
        again,
      ]),
    );
  }
  parts.push(
    el('div', { class: 'ip-cols', attrs: { 'aria-hidden': 'true' } }, [
      el('span'),
      el('span', { text: 'File' }),
      el('span', { text: 'Result' }),
      el('span', { text: 'Keep as' }),
      el('span', { text: 'Sound' }),
      el('span'),
    ]),
  );
  for (const inspection of media) {
    parts.push(row(inspection, choices.get(inspection.token)!, expanded, change, redraw));
  }
  if (library.length > 0) {
    parts.push(el('div', { class: 'ip-group', text: `Not media · ${library.length}` }));
    for (const inspection of library) {
      parts.push(row(inspection, choices.get(inspection.token)!, expanded, change, redraw));
    }
  }
  return parts;
}
