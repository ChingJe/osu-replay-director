/** Request checks of the media channels (`MediaChannels` in `@ord/core`). */
import {
  MAX_PEAK_WINDOWS,
  MEDIA_LIMITS,
  PEAKS_PER_WINDOW,
  isLinkKey,
  isPlainObject,
} from '@ord/core';
import type { MediaChannels } from '@ord/core';
import { isOfferToken } from './offered-paths.ts';
import { hasExactKeys, isAssetKey, isEmptyRequest, isIntegerIn, isPath } from './request-shapes.ts';

/** The key of a linked file. */
const isLinkedKey = (value: unknown): boolean => typeof value === 'string' && isLinkKey(value);

/** Most files one request names (a drop of several files at once). */
const MAX_FILES = 64;
/** The longest `ord://` URL of a beatmap's file taken (the protocol's own limit). */
const MAX_URL = 8192;
/** Most keys `media.status` asks about at once. */
const MAX_STATUS_KEYS = 500;
const QUALITIES: readonly unknown[] = ['efficient', 'balanced', 'high'];

function isSoundChoice(value: unknown): boolean {
  if (!hasExactKeys(value, ['tracks', 'mix']) || typeof value.mix !== 'boolean') return false;
  const { tracks } = value;
  if (!Array.isArray(tracks) || tracks.length > MEDIA_LIMITS.soundTracks) return false;
  // A mix is of two tracks or more.
  if (value.mix && tracks.length < 2) return false;
  // Ascending, so that each track is named once.
  return tracks.every(
    (track, place) =>
      isIntegerIn(track, 0, MEDIA_LIMITS.soundTracks - 1) &&
      (place === 0 || track > (tracks[place - 1] as number)),
  );
}

function isLinkMode(value: unknown): boolean {
  return (
    value === 'all' ||
    value === 'never' ||
    (hasExactKeys(value, ['above']) && isIntegerIn(value.above, 0, Number.MAX_SAFE_INTEGER))
  );
}

function isPrefs(value: unknown): boolean {
  return (
    hasExactKeys(value, ['linkMode', 'sounds', 'quality']) &&
    isLinkMode(value.linkMode) &&
    (value.sounds === 'each' ||
      value.sounds === 'first' ||
      value.sounds === 'mixed' ||
      value.sounds === 'none') &&
    QUALITIES.includes(value.quality)
  );
}

/** The longest title of a beatmap video (a name in the library is at most 255 characters). */
const MAX_TITLE = 255;

function isBeatmapVideo(value: unknown): boolean {
  return (
    hasExactKeys(value, ['title', 'source']) &&
    typeof value.title === 'string' &&
    value.title.length >= 1 &&
    value.title.length <= MAX_TITLE &&
    (value.source === 'stable' || value.source === 'lazer' || value.source === 'imported')
  );
}

function isImportItem(value: unknown): boolean {
  if (isPlainObject(value) && Object.hasOwn(value, 'beatmapVideo')) {
    const { beatmapVideo, ...rest } = value;
    return isBeatmapVideo(beatmapVideo) && isImportItemBase(rest);
  }
  return isImportItemBase(value);
}

function isImportItemBase(value: unknown): boolean {
  return (
    hasExactKeys(value, ['token', 'store', 'quality', 'size', 'sounds']) &&
    isOfferToken(value.token) &&
    (value.store === 'copy' || value.store === 'link') &&
    QUALITIES.includes(value.quality) &&
    (value.size === 'full' || value.size === 'half') &&
    isSoundChoice(value.sounds)
  );
}

export const MEDIA_VALIDATORS: {
  readonly [C in keyof MediaChannels]: (request: unknown) => boolean;
} = {
  'dialog.pickMedia': (value) =>
    hasExactKeys(value, ['multiple', 'prefs']) &&
    typeof value.multiple === 'boolean' &&
    isPrefs(value.prefs),
  // A path that is not a local file is refused by the handler, one file at a time.
  'media.dropFiles': (value) =>
    hasExactKeys(value, ['paths', 'prefs']) &&
    Array.isArray(value.paths) &&
    value.paths.length >= 1 &&
    value.paths.length <= MAX_FILES &&
    value.paths.every(isPath) &&
    isPrefs(value.prefs),
  'media.inspect': (value) =>
    hasExactKeys(value, ['tokens', 'prefs']) &&
    Array.isArray(value.tokens) &&
    value.tokens.length <= MAX_FILES &&
    value.tokens.every(isOfferToken) &&
    isPrefs(value.prefs),
  'media.inspectSetFile': (value) =>
    hasExactKeys(value, ['url', 'prefs']) &&
    typeof value.url === 'string' &&
    value.url.length <= MAX_URL &&
    isPrefs(value.prefs),
  'media.import': (value) =>
    hasExactKeys(value, ['items']) &&
    Array.isArray(value.items) &&
    value.items.length >= 1 &&
    value.items.length <= MAX_FILES &&
    value.items.every(isImportItem),
  'media.cancelImport': (value) =>
    hasExactKeys(value, ['jobId']) &&
    typeof value.jobId === 'string' &&
    /^[0-9a-f]{32}$/.test(value.jobId),
  'media.importCount': isEmptyRequest,
  'media.status': (value) =>
    hasExactKeys(value, ['keys']) &&
    Array.isArray(value.keys) &&
    value.keys.length <= MAX_STATUS_KEYS &&
    value.keys.every(isAssetKey),
  'media.relinkCandidates': (value) => hasExactKeys(value, ['key']) && isLinkedKey(value.key),
  'dialog.pickRelink': (value) => hasExactKeys(value, ['key']) && isLinkedKey(value.key),
  'media.relink': (value) =>
    hasExactKeys(value, ['key', 'token']) && isLinkedKey(value.key) && isOfferToken(value.token),
  'media.acceptChange': (value) => hasExactKeys(value, ['key']) && isLinkedKey(value.key),
  'media.removeLink': (value) => hasExactKeys(value, ['key']) && isLinkedKey(value.key),
  'media.copyLinked': (value) => hasExactKeys(value, ['key']) && isLinkedKey(value.key),
  'media.showFile': (value) => hasExactKeys(value, ['key']) && isAssetKey(value.key),
  'media.savePeaks': (value) =>
    hasExactKeys(value, ['key', 'stream', 'window', 'peaks']) &&
    isAssetKey(value.key) &&
    Number.isInteger(value.stream) &&
    (value.stream as number) >= 0 &&
    (value.stream as number) < MEDIA_LIMITS.soundTracks &&
    Number.isInteger(value.window) &&
    (value.window as number) >= 0 &&
    (value.window as number) < MAX_PEAK_WINDOWS &&
    value.peaks instanceof Float32Array &&
    value.peaks.length === PEAKS_PER_WINDOW,
};
