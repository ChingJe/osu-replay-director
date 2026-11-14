/**
 * The parts of the import panel the one-file and several-files panels share: the list of what is
 * in a file with a dot for each property, the choice of sound tracks, the verdict card (ready,
 * needs conversion, cannot import) and the choice between copying and linking.
 */

import type { FfmpegInfo, MediaFact, MediaInspection, Verdict } from '@ord/core';
import { el } from '../../../dom.ts';
import { formatBytes } from '../../../messages.ts';
import { icon } from '../../../ui/icons.ts';
import { Segmented } from '../../../ui/segmented.ts';
import {
  aboutTime,
  copyFits,
  effectiveStore,
  estimateOf,
  factLabel,
  isLibraryFile,
  trackDetail,
} from './import-model.ts';
import type { ImportChoice } from './import-model.ts';

/** What the parts need of the rest of the page. */
export interface PartsHost {
  /** The user's ffmpeg, for the Converter row; null while it is not known. */
  ffmpeg: FfmpegInfo | null;
  /** The settings' ffmpeg row. */
  openSettings(): void;
  /** Asks again what importing the file would do (the user installed ffmpeg); the panel redraws. */
  recheck(): void;
}

const DOT_CLASS: Readonly<Record<Verdict, string>> = {
  direct: 'ip-dot',
  convert: 'ip-dot ip-dot--convert',
  blocked: 'ip-dot ip-dot--blocked',
};

/** A fact's row of the list of what is in the file. */
function factRows(fact: MediaFact, verdict: Verdict = fact.verdict): HTMLElement[] {
  return [
    el('i', { class: DOT_CLASS[verdict], attrs: { 'data-verdict': verdict } }),
    el('span', { class: 'ip-fact__key', text: factLabel(fact) }),
    el('span', { class: 'ip-fact__value' }, [
      fact.value,
      fact.note === null ? null : el('small', { text: fact.note }),
    ]),
  ];
}

/** "What is in this file": the properties with their dots, the legend and the file's size. */
export function whatIsInTheFile(inspection: MediaInspection): HTMLElement {
  // A variable frame rate is read as it is, but a file that is converted anyway has it made constant: its dot says so.
  const verdictOf = (fact: MediaFact): Verdict =>
    fact.property === 'frameRate' &&
    fact.value.includes('variable') &&
    inspection.outcome === 'convert'
      ? 'convert'
      : fact.verdict;
  const rows = inspection.facts
    // The scan is told only when it is not the usual one (interlaced).
    .filter(
      (fact) =>
        fact.property !== 'sound' && !(fact.property === 'picture' && fact.verdict === 'direct'),
    )
    .flatMap((fact) => factRows(fact, verdictOf(fact)));
  rows.push(
    ...factRows({
      property: 'length',
      value: formatBytes(inspection.bytes),
      note: null,
      verdict: 'direct',
      reason: null,
    }).map((node, index) => {
      if (index === 1) node.textContent = 'File';
      return node;
    }),
  );
  const legend = el('p', { class: 'ip-legend' }, [
    el('span', {}, [el('i', { class: 'ip-dot' }), ' read as it is']),
    inspection.facts.some((fact) => verdictOf(fact) === 'convert')
      ? el('span', {}, [el('i', { class: 'ip-dot ip-dot--convert' }), ' will be converted'])
      : null,
    inspection.facts.some((fact) => fact.verdict === 'blocked')
      ? el('span', {}, [el('i', { class: 'ip-dot ip-dot--blocked' }), ' cannot be read'])
      : null,
  ]);
  return el('div', { class: 'ip-card', attrs: { 'data-part': 'facts' } }, [
    el('h4', { text: 'What is in this file' }),
    el('div', { class: 'ip-facts' }, rows),
    legend,
  ]);
}

/**
 * The sound tracks of a file and the choice of which come with it: a checkbox for one track; for
 * several, a checkbox for each, and one to mix the checked tracks into a single clip.
 */
export function soundsBlock(
  inspection: MediaInspection,
  choice: ImportChoice,
  change: () => void,
): HTMLElement | null {
  const tracks = inspection.sounds;
  if (tracks.length === 0) return null;
  const list = el(
    'div',
    { class: 'ip-tracks' },
    tracks.map((track) =>
      el('div', { class: 'ip-track', attrs: { 'data-track': String(track.index) } }, [
        el('span', { class: 'ip-track__n', text: `Track ${track.index + 1}` }),
        el('span', { class: 'ip-track__name', text: track.name }),
        el('span', { class: 'ip-track__detail', text: trackDetail(track) }),
      ]),
    ),
  );
  const heading = el('h4', {
    text: `Sound · ${tracks.length === 1 ? '1 track' : `${tracks.length} tracks`}`,
  });
  if (tracks.length === 1) {
    const box = el('input', { attrs: { type: 'checkbox', 'data-sound': 'bring' } });
    box.checked = choice.sounds.tracks.length > 0;
    box.addEventListener('change', () => {
      choice.sounds = box.checked ? { tracks: [0], mix: false } : { tracks: [], mix: false };
      change();
    });
    return el('div', { class: 'ip-sounds' }, [
      heading,
      list,
      el('label', { class: 'ip-check' }, [
        box,
        " Bring the video's sound with it (its own sound clip)",
      ]),
    ]);
  }
  // One checkbox for each track; the checked ones come with the video, each as a clip of its own
  // or, when asked, mixed into one. Nothing checked: no sound.
  const picked = new Set(choice.sounds.tracks);
  // What the checkbox says is kept while fewer than two are checked; the choice mixes only two or more.
  let wantMix = choice.sounds.mix;
  const apply = (): void => {
    choice.sounds = {
      tracks: [...picked].sort((a, b) => a - b),
      mix: wantMix && picked.size >= 2,
    };
    change();
  };
  const mix = el('input', { attrs: { type: 'checkbox', 'data-sound': 'mix' } });
  mix.checked = choice.sounds.mix;
  mix.disabled = picked.size < 2;
  mix.addEventListener('change', () => {
    wantMix = mix.checked;
    apply();
  });
  const boxes = tracks.map((track) => {
    const box = el('input', {
      attrs: { type: 'checkbox', 'data-sound': `track-${track.index}` },
    });
    box.checked = picked.has(track.index);
    box.addEventListener('change', () => {
      if (box.checked) picked.add(track.index);
      else picked.delete(track.index);
      apply();
    });
    // Laid out as the track rows are, with the box in front.
    return el('label', { class: 'ip-track', attrs: { 'data-track': String(track.index) } }, [
      box,
      el('span', { class: 'ip-track__n', text: `Track ${track.index + 1}` }),
      el('span', { class: 'ip-track__name', text: track.name }),
      el('span', { class: 'ip-track__detail', text: trackDetail(track) }),
    ]);
  });
  return el('div', { class: 'ip-sounds' }, [
    heading,
    el(
      'div',
      { class: 'ip-tracks', attrs: { role: 'group', 'aria-label': 'Sound tracks' } },
      boxes,
    ),
    el('label', { class: 'ip-check' }, [mix, ' Mix the checked tracks into one clip']),
  ]);
}

function segmented<T extends string>(
  label: string,
  name: string,
  options: readonly { value: T; label: string }[],
  value: T,
  onChange: (value: T) => void,
): HTMLElement {
  return new Segmented<T>({ label, name, options, value, onChange }).element;
}

/** The install instructions of a file that cannot be converted for lack of ffmpeg. */
function installHelp(old: boolean): HTMLElement[] {
  return [
    el('h5', { text: 'Install ffmpeg' }),
    el('ul', { class: 'ip-install' }, [
      el('li', {}, [
        el('b', { text: 'Windows' }),
        ': ',
        el('code', { text: 'winget install Gyan.FFmpeg' }),
      ]),
      el('li', {}, [el('b', { text: 'macOS' }), ': ', el('code', { text: 'brew install ffmpeg' })]),
      el('li', {}, [
        el('b', { text: 'Linux' }),
        ': your package manager (',
        el('code', { text: 'apt install ffmpeg' }),
        ')',
      ]),
    ]),
    el('p', {
      text: `${old ? 'Version 7.1 or newer is needed for these photos. ' : ''}Or choose the ffmpeg you already have in Settings › Video export › ffmpeg.`,
    }),
  ];
}

/** The verdict card: what the file needs and, when it is converted, what the conversion does and takes. */
export function verdictCard(
  inspection: MediaInspection,
  choice: ImportChoice,
  host: PartsHost,
  change: () => void,
): HTMLElement {
  const card = el('div', {
    class: `ip-verdict ip-verdict--${verdictClass(inspection)}`,
    attrs: { 'data-verdict-card': inspection.outcome },
  });
  const head = (title: string, name: 'circle-check' | 'repeat' | 'circle-x' | 'info') =>
    el('div', { class: 'ip-verdict__head' }, [icon(name), el('span', { text: title })]);
  if (isLibraryFile(inspection)) {
    card.append(head('Not media', 'info'), el('p', { text: inspection.refusal ?? '' }));
    return card;
  }
  if (inspection.outcome === 'refused') {
    card.append(
      head('Cannot import this file', 'circle-x'),
      el('p', { text: inspection.refusal ?? 'This file cannot be used.' }),
    );
    return card;
  }
  if (inspection.outcome === 'blocked') {
    const old = inspection.blockedBy === 'oldFfmpeg';
    const none = inspection.blockedBy === 'noEncoder';
    card.append(
      head('Cannot import this file yet', 'circle-x'),
      el('p', {
        text: none
          ? 'The app cannot read it as it is, and your ffmpeg has no encoder to convert it with.'
          : `The app cannot read it as it is, and converting it needs ffmpeg${old ? ' 7.1 or newer' : ''}, which ${old ? 'is not the version this computer has' : 'was not found on this computer'}.`,
      }),
      el('h5', { text: 'What stops it' }),
      el('ul', {}, reasonItems(inspection)),
      ...(none ? [] : installHelp(old)),
    );
    const open = el('button', {
      class: 'btn btn--sm',
      text: 'Open Settings',
      attrs: { type: 'button', 'data-action': 'open-settings' },
    });
    open.addEventListener('click', () => host.openSettings());
    const again = el('button', {
      class: 'btn btn--sm',
      text: 'I installed it · check again',
      attrs: { type: 'button', 'data-action': 'recheck' },
    });
    again.addEventListener('click', () => host.recheck());
    card.append(el('div', { class: 'ip-actions' }, [open, again]));
    return card;
  }
  if (inspection.outcome === 'convert') {
    const estimate = estimateOf(inspection, choice);
    const conversion = inspection.conversion;
    const ffmpeg = host.ffmpeg;
    card.append(
      head('Needs conversion', 'repeat'),
      el('p', {}, [
        'Replay Director makes a copy it can read. ',
        el('b', { text: 'The original is never changed.' }),
      ]),
      el('h5', { text: 'Why' }),
      el('ul', {}, reasonItems(inspection)),
    );
    const also = [...(conversion?.also ?? [])];
    if (inspection.sounds.length > 0 && choice.sounds.tracks.length > 0)
      also.push('Sound is re-encoded to AAC');
    if (also.length > 0) {
      card.append(
        el('h5', { text: 'While converting' }),
        el(
          'ul',
          {},
          also.map((item) => el('li', { text: item })),
        ),
      );
    }
    card.append(
      el('div', { class: 'ip-estimate' }, [
        el('span', { text: 'Result' }),
        el('b', { text: conversion?.label ?? '' }),
        el('span', { text: 'Time' }),
        el('b', { text: estimate === null ? '' : `${aboutTime(estimate.seconds)} here` }),
        el('span', { text: 'New size' }),
        el('b', {}, [
          estimate === null ? '' : `about ${formatBytes(estimate.bytes)}`,
          el('small', { text: ` (original ${formatBytes(inspection.bytes)})` }),
        ]),
        ffmpeg?.found === true && ffmpeg.path !== null ? el('span', { text: 'Converter' }) : null,
        ffmpeg?.found === true && ffmpeg.path !== null
          ? el('b', { text: `${ffmpeg.path} · ${ffmpeg.version ?? ''}` })
          : null,
      ]),
      el('div', { class: 'ip-option' }, [
        el('span', { text: 'Quality' }),
        segmented(
          'Quality',
          'import-quality',
          [
            { value: 'efficient', label: 'Efficient' },
            { value: 'balanced', label: 'Balanced' },
            { value: 'high', label: 'High' },
          ],
          choice.quality,
          (value) => {
            choice.quality = value;
            change();
          },
        ),
        inspection.kind === 'video' || inspection.kind === 'other'
          ? el('span', { text: 'Size' })
          : null,
        inspection.kind === 'video' || inspection.kind === 'other'
          ? segmented(
              'Size',
              'import-size',
              [
                { value: 'full', label: 'As is' },
                { value: 'half', label: 'Half' },
              ],
              choice.size,
              (value) => {
                choice.size = value;
                change();
              },
            )
          : null,
      ]),
    );
    return card;
  }
  card.append(
    head('Ready to use', 'circle-check'),
    el('p', {}, ['The app reads this file as it is. ', el('b', { text: 'Nothing is converted.' })]),
    el('h5', { text: 'Good to know' }),
    el(
      'ul',
      {},
      goodToKnow(inspection).map((item) => el('li', { text: item })),
    ),
  );
  return card;
}

function verdictClass(inspection: MediaInspection): string {
  if (isLibraryFile(inspection)) return 'library';
  return inspection.outcome === 'refused' ? 'blocked' : inspection.outcome;
}

/** The reasons the facts give for a conversion (or for a file that cannot be read), each with its title and detail. */
function reasonItems(inspection: MediaInspection): HTMLElement[] {
  const reasons = inspection.facts.flatMap((fact) => (fact.reason === null ? [] : [fact.reason]));
  return reasons.map((reason) =>
    el('li', {}, [el('b', { text: reason.title }), el('br'), reason.detail]),
  );
}

function goodToKnow(inspection: MediaInspection): string[] {
  const container = inspection.facts.find((fact) => fact.property === 'container')?.value ?? '';
  const notes: string[] = [];
  if (/Matroska|WebM/i.test(container)) notes.push(`${container} is read as it is: no conversion.`);
  if (inspection.facts.some((fact) => fact.note?.includes('rotation tag') === true)) {
    notes.push('The rotation tag is applied while the video is read.');
  }
  if (
    inspection.facts.some(
      (fact) => fact.property === 'frameRate' && fact.value.includes('variable'),
    )
  ) {
    notes.push('The frame times are not evenly spaced: every frame is shown at its own time.');
  }
  if (inspection.kind === 'video' || inspection.kind === 'audio') {
    notes.push('Only the part of the file you use is read, so its length is no problem.');
  }
  return notes;
}

/** The two ways to keep a file: a copy in the library, or a link to the original. */
export function storageOptions(
  inspection: MediaInspection,
  choice: ImportChoice,
  change: () => void,
): HTMLElement {
  const converts = inspection.outcome === 'convert';
  const store = effectiveStore(inspection, choice);
  const copyTitle = converts ? 'Keep the converted copy in the library' : 'Copy into library';
  const option = (
    value: 'copy' | 'link',
    title: string,
    summary: string,
    notes: string[],
    unavailable: string | null,
  ): HTMLElement => {
    const input = el('input', {
      attrs: { type: 'radio', name: 'ip-store', value, 'data-store': value },
    });
    input.checked = store === value;
    input.disabled = unavailable !== null;
    input.addEventListener('change', () => {
      choice.store = value;
      change();
    });
    return el(
      'label',
      {
        class: `ip-store${store === value ? ' ip-store--on' : ''}${unavailable === null ? '' : ' ip-store--off'}`,
      },
      [
        input,
        el('span', { class: 'ip-store__title' }, [
          icon(value === 'link' ? 'link' : 'copy', 'sm'),
          title,
        ]),
        el('span', { class: 'ip-store__summary', text: summary }),
        el(
          'ul',
          {},
          notes.map((note) => el('li', { text: note })),
        ),
        unavailable === null ? null : el('span', { class: 'ip-store__why', text: unavailable }),
      ],
    );
  };
  const unavailableLink = converts
    ? 'Not available: this file has to be converted, so a converted copy is what gets stored. Only files the app can read as they are can be linked.'
    : inspection.stillWriting
      ? 'Not available: this file is still being written. Link it when the recording has ended.'
      : !inspection.linkable
        ? 'Not available: only video and sound files on this computer can be linked.'
        : null;
  return el('div', { class: 'ip-stores' }, [
    option(
      'copy',
      copyTitle,
      converts
        ? `The converted file (about ${formatBytes(estimateOf(inspection, choice)?.bytes ?? inspection.bytes)}) is stored in the library.`
        : `A private copy (${formatBytes(inspection.bytes)}) is stored in the library.`,
      converts
        ? [
            'The original stays where it is, untouched',
            'Frame-accurate, and the same on every computer',
          ]
        : [
            'The original can move or be deleted',
            'Goes along in layout presets and project files up to 300 MB',
          ],
      !converts && !copyFits(inspection, choice)
        ? 'Not enough free space on the disk of the library. Link the file instead.'
        : null,
    ),
    option(
      'link',
      'Link to original',
      'Nothing is copied. The library points to the file where it is, and never writes to it.',
      inspection.existing === null
        ? ['No disk space used', 'Shows Media offline if the file moves or the drive is gone']
        : ['This file is already linked: it is used as it is'],
      unavailableLink,
    ),
  ]);
}
