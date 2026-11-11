/**
 * What the import panel decides and says, from what the main process found out about a file
 * (`MediaInspection`): the choices of a file (copy or link, the quality and size of a
 * conversion, the sound tracks), what the main button is called, the time and size of a
 * conversion, and the summary of several files. Pure: no page, no IPC.
 */

import type {
  ConvertQuality,
  MediaImportItem,
  MediaFact,
  MediaInspection,
  SoundChoice,
} from '@ord/core';
import { spaceMargin } from '@ord/core';
import { countOf, formatBytes } from '../../../messages.ts';

/** What the user chose for one file. */
export interface ImportChoice {
  store: 'copy' | 'link';
  quality: ConvertQuality;
  size: 'full' | 'half';
  sounds: SoundChoice;
}

/** The choices a file starts with: what the settings and the file's own facts suggest. */
export function initialChoice(inspection: MediaInspection): ImportChoice {
  return {
    store: inspection.defaults.store,
    quality: inspection.defaults.quality,
    size: 'full',
    sounds: inspection.defaults.sounds,
  };
}

/** Whether the file can be imported (ready, or converted with the ffmpeg there is). */
export function importable(inspection: MediaInspection): boolean {
  return inspection.outcome === 'ready' || inspection.outcome === 'convert';
}

/** Whether the file is a file of the library (a replay, a beatmap…), not media: it is only pointed to. */
export function isLibraryFile(inspection: MediaInspection): boolean {
  return inspection.kind === 'library';
}

/** How much more room than its estimated size a conversion asks for (the main process asks the same). */
const CONVERTED_ROOM = 1.5;

/**
 * Whether the disk of the library has room for what a copy writes (the file, or the converted
 * file with room to spare, and the margin the main process keeps); true when the room is not known.
 */
export function copyFits(inspection: MediaInspection, choice: ImportChoice): boolean {
  if (inspection.freeBytes <= 0) return true;
  const written =
    inspection.outcome === 'convert'
      ? (estimateOf(inspection, choice)?.bytes ?? inspection.bytes) * CONVERTED_ROOM
      : inspection.bytes;
  return written + spaceMargin(written) <= inspection.freeBytes;
}

/**
 * What is done with the file: a file that has to be converted is always kept as the converted
 * copy; a file that cannot be copied for lack of room is linked when it can be.
 */
export function effectiveStore(inspection: MediaInspection, choice: ImportChoice): 'copy' | 'link' {
  if (!inspection.linkable) return 'copy';
  if (choice.store === 'link') return 'link';
  return inspection.outcome === 'ready' && !copyFits(inspection, choice) ? 'link' : 'copy';
}

/** The label of the main button for one file. */
export function primaryLabel(inspection: MediaInspection, choice: ImportChoice): string {
  if (inspection.outcome === 'convert') return 'Convert & import';
  return effectiveStore(inspection, choice) === 'link' ? 'Link file' : 'Copy into library';
}

/** The word on a file's row in the list of several: ready, needs conversion, cannot import, not media. */
export function resultWord(inspection: MediaInspection): string {
  if (isLibraryFile(inspection)) return 'Library';
  switch (inspection.outcome) {
    case 'ready':
      return 'Ready';
    case 'convert':
      return 'Needs conversion';
    default:
      return 'Cannot import';
  }
}

/** `about 1 min 8 s`, `about 2 s`, `about 1 h 5 min`: how long something takes, roughly. */
export function aboutTime(seconds: number): string {
  const total = Math.max(1, Math.round(seconds));
  if (total < 60) return `about ${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `about ${minutes} min ${total % 60} s`;
  return `about ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The time and size converting the file with `choice` takes, from the estimates; null for a file that is not converted. */
export function estimateOf(
  inspection: MediaInspection,
  choice: ImportChoice,
): { seconds: number; bytes: number } | null {
  return inspection.conversion?.estimates[choice.quality][choice.size] ?? null;
}

/** The names of the properties on the panel's list of what is in the file. */
const FACT_LABELS: Readonly<Record<MediaFact['property'], string>> = {
  container: 'Container',
  video: 'Video',
  picture: 'Scan',
  size: 'Picture',
  frameRate: 'Frame rate',
  color: 'Color',
  length: 'Length',
  image: 'Picture',
  sound: 'Sound',
};

export function factLabel(fact: MediaFact): string {
  return fact.property === 'sound' ? `Track ${(fact.sound ?? 0) + 1}` : FACT_LABELS[fact.property];
}

/** `3 sound tracks`, `1 sound track`, `no sound`. */
export function soundSummary(inspection: MediaInspection): string {
  return inspection.sounds.length === 0
    ? 'No sound'
    : countOf(inspection.sounds.length, 'sound track');
}

/** The one-line description of a file in the list of several: "Matroska · 1920 × 1080 · 60 fps · 12:04 · 1.1 GB". */
export function oneLine(inspection: MediaInspection): string {
  const keep = new Set<MediaFact['property']>([
    'container',
    'size',
    'frameRate',
    'length',
    'image',
  ]);
  const parts = inspection.facts
    .filter((fact) => keep.has(fact.property))
    .map((fact) => fact.value.replace(/ · variable \(.*\)$/, ' · variable'));
  return [...parts, formatBytes(inspection.bytes)].join(' · ');
}

/** The items `media.import` takes for the files that can be imported, with the choices made. */
export function importItems(
  inspections: readonly MediaInspection[],
  choices: ReadonlyMap<string, ImportChoice>,
): MediaImportItem[] {
  const items: MediaImportItem[] = [];
  for (const inspection of inspections) {
    const choice = choices.get(inspection.token);
    if (choice === undefined || !importable(inspection)) continue;
    items.push({
      token: inspection.token,
      store: effectiveStore(inspection, choice),
      quality: choice.quality,
      size: choice.size,
      sounds: choice.sounds,
    });
  }
  return items;
}

/** The bottom line of the panel of several files: how many are ready, to convert (and for how long) and not media. */
export function summaryOf(
  inspections: readonly MediaInspection[],
  choices: ReadonlyMap<string, ImportChoice>,
): string {
  let ready = 0;
  let convert = 0;
  let blocked = 0;
  let library = 0;
  let seconds = 0;
  for (const inspection of inspections) {
    const choice = choices.get(inspection.token);
    if (isLibraryFile(inspection)) library++;
    else if (inspection.outcome === 'ready') ready++;
    else if (inspection.outcome === 'convert' && choice !== undefined) {
      convert++;
      seconds += estimateOf(inspection, choice)?.seconds ?? 0;
    } else blocked++;
  }
  const parts: string[] = [];
  if (ready > 0) parts.push(`${ready} ready`);
  if (convert > 0) {
    parts.push(`${convert} to convert (${aboutTime(seconds)} in all)`);
  }
  if (blocked > 0) parts.push(`${blocked} cannot be imported`);
  if (library > 0) parts.push(`${library} not media`);
  return parts.join(' · ');
}

/** How a track is described on the panel: "AAC-LC · Stereo · 48 kHz". */
export function trackDetail(track: MediaInspection['sounds'][number]): string {
  const layout =
    track.channels === 1 ? 'Mono' : track.channels === 2 ? 'Stereo' : `${track.channels} channels`;
  return [
    track.codec,
    track.channels > 0 ? layout : null,
    track.sampleRate > 0 ? `${Number((track.sampleRate / 1000).toFixed(1))} kHz` : null,
  ]
    .filter((part) => part !== null)
    .join(' · ');
}
