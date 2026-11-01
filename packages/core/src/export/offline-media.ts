/**
 * The missing files of a job (`findOfflineMedia`): which of the files it reads are not in the
 * library, and which clips use them. A missing file does not stop a job: the video draws a
 * placeholder where it would show, and its sound is silent. Pure: the library is asked
 * beforehand which hashes it has.
 */

import type { AssetRef } from '../asset-refs.ts';
import { clipEnd } from '../edit/clips.ts';
import type { ExportJob } from './job.ts';
import { jobElements } from './job-elements.ts';

/** A clip that uses a missing file: where it is, for the warning that lists them. */
export interface OfflineUse {
  clipId: string;
  /** The clip's name, else its kind's (an element clip: the element's id). */
  clip: string;
  /** The track's name, or its place (`V3`, `A2`) when it has none. */
  track: string;
  /** Video ms. */
  start: number;
  end: number;
}

/** A missing file and the enabled clips that use it. */
export interface OfflineFile {
  asset: AssetRef;
  uses: OfflineUse[];
}

export interface OfflineMedia {
  /** The missing files used by an enabled clip, in the order the job lists them. */
  files: OfflineFile[];
  /** Hash → file name, as the plan and the schedule take them (`PlanInput.offline`). */
  names: Map<string, string>;
}

/**
 * The files of `job` that `has` says the library lacks and an enabled clip uses: the file of an
 * element clip's element, the file of a sound clip. A clip is enabled when it, its track and its
 * track's group are. A missing file no enabled clip uses is of no concern.
 */
export function findOfflineMedia(
  job: Pick<ExportJob, 'look' | 'timeline'>,
  has: (sha256: string) => boolean,
): OfflineMedia {
  const { timeline } = job;
  const elements = jobElements(job.look.layout, job.look.assets);
  const groups = new Map(timeline.groups.map((group) => [group.id, group]));
  const found = new Map<string, OfflineFile>();
  const use = (asset: AssetRef | null, entry: OfflineUse): void => {
    if (asset === null || has(asset.sha256)) return;
    let file = found.get(asset.sha256);
    if (file === undefined) {
      file = { asset, uses: [] };
      found.set(asset.sha256, file);
    }
    file.uses.push(entry);
  };
  const enabled = (track: { group: string | null; disabled?: boolean; muted?: boolean }) => {
    if (track.disabled === true) return false;
    const group = track.group === null ? undefined : groups.get(track.group);
    return group === undefined || !('disabled' in group && group.disabled);
  };
  timeline.video.forEach((track, index) => {
    if (!enabled(track)) return;
    const label = track.name === '' ? `V${index + 1}` : track.name;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'element') continue;
      use(elements.get(clip.elementId)?.asset ?? null, {
        clipId: clip.id,
        clip: clip.name ?? clip.elementId,
        track: label,
        start: clip.start,
        end: clipEnd(clip, timeline.clockRate),
      });
    }
  });
  timeline.audio.forEach((track, index) => {
    if (track.muted) return;
    const group = track.group === null ? undefined : groups.get(track.group);
    if (group?.kind === 'audio' && group.muted) return;
    const label = track.name === '' ? `A${index + 1}` : track.name;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'media') continue;
      const asset =
        clip.source.kind === 'asset'
          ? clip.source.asset
          : (elements.get(clip.source.elementId)?.asset ?? null);
      use(asset, {
        clipId: clip.id,
        clip: clip.name ?? 'Sound',
        track: label,
        start: clip.start,
        end: clipEnd(clip, timeline.clockRate),
      });
    }
  });
  const files = job.look.assets.flatMap((asset) => {
    const file = found.get(asset.sha256);
    return file === undefined ? [] : [file];
  });
  return { files, names: new Map(files.map((file) => [file.asset.sha256, file.asset.name])) };
}

/** The longest warning, characters (the queue takes messages of up to 1,000). */
const MAX_WARNING_LENGTH = 600;

/**
 * The warning a queue item carries for missing files: how many, and which (the list is cut
 * where it would be too long). Null when none is missing.
 */
export function offlineWarning(media: Readonly<OfflineMedia>): string | null {
  const count = media.files.length;
  if (count === 0) return null;
  const names = media.files.map((file) => file.asset.name).join(', ');
  const text = `${count} media ${count === 1 ? 'file was' : 'files were'} missing; placeholders were drawn: ${names}`;
  if (text.length <= MAX_WARNING_LENGTH) return text;
  // Cut between characters: a pair of UTF-16 units (an emoji in a file name) is not split.
  let kept = '';
  for (const character of text) {
    if (kept.length + character.length > MAX_WARNING_LENGTH - 1) break;
    kept += character;
  }
  return `${kept}…`;
}
