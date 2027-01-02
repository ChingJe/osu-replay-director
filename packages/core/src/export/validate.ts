/**
 * The check every export job passes before it is queued: from the page (`export.enqueue`), from
 * a job file on the command line, and when the queue is read back after a restart. A job is
 * accepted only with exactly the fields of `ExportJob`, each in range; nothing is filled in or
 * clamped, so a job that is accepted renders exactly as written. A job is resolved: its element
 * and card clips name only styles this version has, with valid option values, and its time line
 * refers only to files the job has.
 *
 * Whether the files exist is not checked: a job with a missing file is valid, and the export
 * draws a placeholder and plays silence for it.
 */

import { checkAssetRefs } from '../asset-refs.ts';
import type { InstalledStylePack } from '../api-style-packs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { checkEditTimeline } from '../edit/check-edit-timeline.ts';
import { timelineEnd } from '../edit/clips.ts';
import { clipsOfPlay } from '../edit/plays.ts';
import type { EditTimeline } from '../edit/edit-timeline.ts';
import { cardClipsOf, styledClipsOf } from '../edit/card-look.ts';
import { shapeOf } from '../edit/frame-shape.ts';
import { EDIT_LIMITS, MAX_VIDEO_MS } from '../edit/limits.ts';
import { fail, firstProblem, isPlainObject, list, number, object, text } from '../field-checks.ts';
import { parseLibraryId } from '../library/ids.ts';
import { checkExportLoudness } from './loudness.ts';
import { assetReferences } from '../style-packs/style-assets.ts';
import {
  MAX_TEMPLATE_LENGTH,
  checkExportLocal,
  checkSource,
  checkVideo,
} from './check-job-parts.ts';
import { songOffsetOf } from '../song-offset.ts';
import { EXPORT_JOB_VERSION, NEWEST_EXPORT_JOB_VERSION } from './job.ts';
import type { ExportSource } from './job.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { checkJobStylePacks, jobStyles } from './job-packs.ts';
import { checkExportOnline } from './online.ts';
import type { ExportOnline } from './online.ts';
import {
  NO_CARD_PLACES,
  exportBoardId,
  keptBoardId,
  needsLocalRows,
  jobBoardQueries,
  websiteQueries,
} from './job-boards.ts';

const MAX_PATH_LENGTH = 32_767;

/**
 * The styles the element and card clips of `timeline` name, as far as it has them (the time line
 * is checked after the packs: its clips may name the packs' styles).
 */
function clipStyles(timeline: unknown): { styleId: string }[] {
  const video = (timeline as { video?: unknown } | null)?.video;
  if (!Array.isArray(video)) return [];
  const found: { styleId: string }[] = [];
  for (const track of video as ({ clips?: unknown } | null)[]) {
    if (!Array.isArray(track?.clips)) continue;
    for (const clip of track.clips as ({ kind?: unknown; styleId?: unknown } | null)[]) {
      if (
        (clip?.kind === 'element' || clip?.kind === 'scene') &&
        typeof clip.styleId === 'string'
      ) {
        found.push({ styleId: clip.styleId });
      }
    }
  }
  return found;
}

/** Throws at the first problem of `look` other than its files, which depend on the time line. */
function checkLook(
  value: unknown,
  path: string,
  timeline: unknown,
): {
  assets: AssetRef[];
  packs: InstalledStylePack[];
  styles: StyleRegistry;
} {
  const fields = object(value, path, ['stylePacks', 'assets']);
  // The packs are checked first: the clips may name their styles.
  const packs = checkJobStylePacks(fields.stylePacks, `${path}.stylePacks`, {
    clips: clipStyles(timeline),
  });
  const styles = jobStyles(packs);
  checkAssetRefs(fields.assets, `${path}.assets`);
  return { assets: fields.assets as AssetRef[], packs, styles };
}

/**
 * The files are exactly those the job reads: each file the element and card clips name,
 * of a kind its options take, and each file of the time line's sound clips (of any kind), each
 * once.
 */
function checkAssetList(
  assets: readonly AssetRef[],
  timeline: EditTimeline,
  path: string,
  packs: readonly InstalledStylePack[],
): void {
  const { known } = assetReferences({ clips: styledClipsOf(timeline) }, jobStyles(packs));
  const sounds = new Set<string>();
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media') sounds.add(clip.source.asset.sha256);
    }
  }
  const unlisted = new Set([...known.keys(), ...sounds]);
  for (const [index, asset] of assets.entries()) {
    const at = `${path}[${index}]`;
    const accepted = known.get(asset.sha256);
    if (accepted === undefined && !sounds.has(asset.sha256)) {
      fail(at, 'a file a clip or a sound clip uses');
    }
    if (accepted !== undefined && !accepted.includes(asset.type)) {
      fail(`${at}.type`, 'a kind of file its option takes');
    }
    unlisted.delete(asset.sha256);
  }
  const [missing] = unlisted;
  if (missing !== undefined) {
    fail(path, `a list with every file the job uses (${missing} is missing)`);
  }
}

/** `output`: where and under which name, and the range of the video to write (`range`). */
function checkOutput(value: unknown, path: string, timeline: EditTimeline, fps: number): void {
  const fields = object(value, path, ['folder', 'fileNameTemplate', 'range']);
  if (fields.folder !== null) text(fields.folder, `${path}.folder`, MAX_PATH_LENGTH);
  text(fields.fileNameTemplate, `${path}.fileNameTemplate`, MAX_TEMPLATE_LENGTH);
  if (fields.range === null) return;
  const range = object(fields.range, `${path}.range`, ['start', 'end']);
  const start = number(range.start, `${path}.range.start`, 0, MAX_VIDEO_MS);
  const end = number(range.end, `${path}.range.end`, 0, MAX_VIDEO_MS);
  if (!(end > start)) fail(`${path}.range.end`, 'after the range start');
  // The range starts on a frame, so that its frames are the video's own frames.
  const frame = (start * fps) / 1000;
  if (Math.abs(frame - Math.round(frame)) > 1e-6) {
    fail(`${path}.range.start`, 'a time on a frame of the video');
  }
  if (!(start < timelineEnd(timeline))) fail(`${path}.range.start`, 'before the end of the video');
}

/**
 * Throws `Invalid` when the website told of the play (its beatmap is known) and a clip of the
 * timeline asks for a board the job does not keep: the video would draw it as if the website had
 * nothing. A job without the website's data keeps no board. The board of a card is not required:
 * the job's maker leaves it out for a card whose look draws no place, which this check cannot
 * tell (it has no play to draw the card with).
 */
function checkBoardsCovered(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  shape: FrameShape,
  styles: StyleRegistry,
  online: Readonly<ExportOnline>,
  path: string,
): void {
  if (online.beatmap === null) return;
  const kept = new Set(online.boards.map(keptBoardId));
  // A board that lists only the library's replays asks the website for nothing.
  for (const query of websiteQueries(jobBoardQueries(timeline, shape, styles, NO_CARD_PLACES))) {
    if (!kept.has(exportBoardId(query))) {
      fail(`${path}.boards`, 'a board for every mods filter and order the clips ask for');
    }
  }
}

/**
 * Throws `Invalid` unless the job keeps the library's replays when a clip of the timeline lists
 * them (`Scores from` Local or Both), and only then: the video would draw a board of no rows, or
 * carry rows nothing draws.
 */
function checkLocalKept(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  shape: FrameShape,
  styles: StyleRegistry,
  local: unknown,
  path: string,
): void {
  // Rows only a card lists may be kept or not: the card may draw no place (see `checkBoardsCovered`).
  const needed = needsLocalRows(jobBoardQueries(timeline, shape, styles, NO_CARD_PLACES));
  const listed = needsLocalRows(jobBoardQueries(timeline, shape, styles));
  const kept = local !== undefined && local !== null;
  if (needed && !kept) fail(path, 'present when a clip lists local replays');
  if (!listed && kept) fail(path, 'left out when no clip lists local replays');
}

/** `online` and `local` of the play whose clips `clips` has; `at`: what its fields are written after. */
function checkWebsiteData(
  fields: Readonly<Record<string, unknown>>,
  clips: Readonly<Pick<EditTimeline, 'video'>>,
  shape: FrameShape,
  styles: StyleRegistry,
  at: string,
): void {
  checkExportOnline(fields.online, `${at}online`);
  checkBoardsCovered(clips, shape, styles, fields.online as ExportOnline, `${at}online`);
  if (fields.local !== undefined && fields.local !== null) {
    checkExportLocal(fields.local, `${at}local`);
  }
  checkLocalKept(clips, shape, styles, fields.local, `${at}local`);
}

/** `others`: the plays of the time line's own list, each another replay of the first one's difficulty. */
function checkOthers(
  value: unknown,
  first: ExportSource,
  timeline: Readonly<EditTimeline>,
  styles: StyleRegistry,
): void {
  const { others } = timeline;
  if (others === undefined) {
    fail('timeline.others', `present in a job of version ${NEWEST_EXPORT_JOB_VERSION}`);
  }
  if (first.kind !== 'replay') fail('source.kind', 'replay beside another play');
  const entries = list(value, 'others', others.length);
  if (entries.length !== others.length) fail('others', 'every play the timeline names');
  // The part after the library names the file: a replay is the same one in whichever it is.
  const fileOf = (replayId: string): string => parseLibraryId(replayId)?.id ?? replayId;
  const replays = new Set([fileOf(first.replayId)]);
  others.forEach((named, index) => {
    const at = `others[${index}]`;
    const fields = object(entries[index], at, ['play', 'source', 'online'], ['local']);
    if (fields.play !== named.play) fail(`${at}.play`, `${named.play}, as in the timeline`);
    checkSource(fields.source, `${at}.source`);
    const source = fields.source as ExportSource;
    if (source.kind !== 'replay') fail(`${at}.source.kind`, 'replay');
    if (source.beatmap.md5 !== first.beatmap.md5) {
      fail(`${at}.source.beatmap.md5`, 'that of the first play');
    }
    const file = fileOf(source.replayId);
    if (replays.has(file)) {
      fail(`${at}.source.replayId`, 'another replay than the plays before it');
    }
    if (file !== named.replay.hash) fail(`${at}.source.replayId`, 'the replay the timeline names');
    replays.add(file);
    checkWebsiteData(
      fields,
      clipsOfPlay(timeline, named.play),
      shapeOf(timeline),
      styles,
      `${at}.`,
    );
  });
}

/**
 * `placeCards`: each entry the id of a different card clip of the time line (a job made by an
 * earlier version has none). The cards listed are not required to have a board: see
 * `checkBoardsCovered`.
 */
function checkPlaceCards(value: unknown, path: string, timeline: Readonly<EditTimeline>): void {
  const cards = new Set(cardClipsOf(timeline).map((card) => card.id));
  const listed = list(value, path, EDIT_LIMITS.clips);
  const seen = new Set<unknown>();
  listed.forEach((entry, index) => {
    if (typeof entry !== 'string' || !cards.has(entry) || seen.has(entry)) {
      fail(`${path}[${index}]`, 'the id of a card clip of the timeline, listed once');
    }
    seen.add(entry);
  });
}

/**
 * Null when `value` is a valid `ExportJob`; otherwise what is wrong with the first bad field,
 * in English, starting with its path (for example `video.fps must be one of 30, 60, 120, 240`),
 * for the command line and the log. The main process also requires `output.folder` to be an
 * absolute path of its platform, which this platform-neutral check cannot tell.
 */
export function checkExportJob(value: unknown): string | null {
  return firstProblem(() => {
    const newest = isPlainObject(value) && value.version === NEWEST_EXPORT_JOB_VERSION;
    const fields = object(
      value,
      'job',
      ['version', 'source', 'look', 'timeline', 'video', 'output', 'online'],
      ['loudness', 'local', 'placeCards', ...(newest ? ['others', 'songOffsetMs'] : [])],
    );
    if (!newest && fields.version !== EXPORT_JOB_VERSION) {
      fail('job.version', String(EXPORT_JOB_VERSION));
    }
    checkSource(fields.source, 'source');
    const { assets, packs, styles } = checkLook(fields.look, 'look', fields.timeline);
    checkEditTimeline(fields.timeline, 'timeline', {
      looks: 'resolved',
      styles,
      assets,
      ...(newest ? { severalPlays: true } : {}),
    });
    checkAssetList(assets, fields.timeline as EditTimeline, 'look.assets', packs);
    const shape = shapeOf(fields.timeline as EditTimeline);
    checkVideo(fields.video, 'video', shape);
    checkOutput(
      fields.output,
      'output',
      fields.timeline as EditTimeline,
      (fields.video as { fps: number }).fps,
    );
    const clips = clipsOfPlay(fields.timeline as EditTimeline, 1);
    checkWebsiteData(fields, clips, shape, styles, '');
    const { others } = fields.timeline as EditTimeline;
    const onePlay = others === undefined && fields.others === undefined;
    if (newest && !(onePlay && fields.songOffsetMs !== undefined)) {
      checkOthers(
        fields.others,
        fields.source as ExportSource,
        fields.timeline as EditTimeline,
        styles,
      );
    }
    if (fields.placeCards !== undefined) {
      checkPlaceCards(fields.placeCards, 'placeCards', fields.timeline as EditTimeline);
    }
    if (fields.loudness !== undefined && fields.loudness !== null) {
      checkExportLoudness(fields.loudness, 'loudness');
    }
    const { songOffsetMs } = fields;
    if (songOffsetMs !== undefined && songOffsetOf(songOffsetMs) === 0) {
      fail('songOffsetMs', 'whole milliseconds within a second, and not 0');
    }
  });
}
