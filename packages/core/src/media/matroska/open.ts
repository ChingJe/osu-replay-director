/**
 * The start of a Matroska or WebM file (RFC 9559): the EBML header and its `DocType` (`webm` or
 * `matroska`), the segment, and the segment's `Info` (`TimestampScale`, `Duration`) and
 * `Tracks` (every track, in the order of the file), which come before the first `Cluster`.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import { ID, children, element, float, text, uint } from './elements.ts';
import type { Element } from './elements.ts';
import { readTrack } from './tracks.ts';
import type { Track } from './tracks.ts';

export interface MatroskaFile {
  docType: 'webm' | 'matroska';
  segment: Element;
  /** Where the segment's contents end: its own end, or the file's when it has no size. */
  end: number;
  /** Nanoseconds per timestamp unit. */
  scale: number;
  /** The duration `Info` declares (timestamp units); 0 for none. */
  declared: number;
  tracks: Track[];
  /** Whether a `Tracks` element was found. */
  tracksRead: boolean;
  /** Where the first `Cluster` starts; null when there is none. */
  firstCluster: number | null;
}

/**
 * Opens the file of `reader`. `extended` takes a file cut short: an element that runs past the
 * file is taken as far as the file goes.
 */
export function openMatroska(reader: VideoReader, extended: boolean): MatroskaFile {
  const length = reader.length;
  const header = element(reader, 0, length);
  if (header.id !== ID.ebml || header.end === null) throw damaged('it has no EBML header');
  let docType = '';
  children(reader, header, (item) => {
    if (item.id === ID.docType) docType = text(reader, item);
  });
  if (docType !== 'webm' && docType !== 'matroska') {
    throw new VideoProblem('The file is not a WebM video.');
  }
  let at = header.end;
  let segment: Element | null = null;
  while (at < length) {
    const item = element(reader, at, length, extended);
    if (item.id === ID.segment) {
      segment = item;
      break;
    }
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    at = item.end;
  }
  if (segment === null) throw damaged('it has no segment');
  const end = segment.end ?? length;
  const file: MatroskaFile = {
    docType,
    segment,
    end,
    scale: 1_000_000,
    declared: 0,
    tracks: [],
    tracksRead: false,
    firstCluster: null,
  };
  for (at = segment.data; at < end;) {
    const item = element(reader, at, end, extended);
    if (item.id === ID.cluster) {
      file.firstCluster = at;
      break;
    }
    if (item.cut) break;
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    if (item.id === ID.info) readInfo(reader, item, file);
    else if (item.id === ID.tracks && !file.tracksRead) {
      children(reader, item, (entry) => {
        if (entry.id === ID.trackEntry) file.tracks.push(readTrack(reader, entry, extended));
      });
      file.tracksRead = true;
    }
    at = item.end;
  }
  return file;
}

/** Reads the segment `Info` element `item` into `file`. */
export function readInfo(reader: VideoReader, item: Element, file: MatroskaFile): void {
  children(reader, item, (field) => {
    if (field.id === ID.timestampScale) file.scale = uint(reader, field);
    else if (field.id === ID.duration) file.declared = float(reader, field);
  });
}
