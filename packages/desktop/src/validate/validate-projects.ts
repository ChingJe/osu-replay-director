import { MAX_ASSETS, MAX_PROJECT_BYTES, checkProjectMeta, isProjectId } from '@ord/core';
import { OTHER_PLAYS } from '@ord/core/edit';
import type { ProjectChannels } from '@ord/core';
import { isLocalPath, isOfferToken } from './offered-paths.ts';
import { hasExactKeys, isEmptyRequest, isJsonObject, isSha256 } from './request-shapes.ts';
import { isPictureUrls } from './validate-osu-api.ts';

/** A name as asked for: a text of a sane length (the main process checks it as a name). */
function isName(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 1000;
}

function isMeta(value: unknown): boolean {
  return !('problem' in checkProjectMeta(value));
}

const REPLAY_HASH = /^[0-9a-f]{32}$/;

/** The hashes of the replays to pack: at most one for each play, none twice. */
function isReplayHashes(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 1 + OTHER_PLAYS.length &&
    value.every((hash) => typeof hash === 'string' && REPLAY_HASH.test(hash)) &&
    new Set(value).size === value.length
  );
}

function isPack(value: unknown): boolean {
  if (!hasExactKeys(value, ['assets', 'replays', 'beatmapSet', 'website'])) return false;
  const { assets } = value;
  return (
    Array.isArray(assets) &&
    assets.length <= MAX_ASSETS &&
    assets.every(isSha256) &&
    new Set(assets).size === assets.length &&
    isReplayHashes(value.replays) &&
    typeof value.beatmapSet === 'boolean' &&
    typeof value.website === 'boolean'
  );
}

export const PROJECT_VALIDATORS: {
  readonly [C in keyof ProjectChannels]: (request: unknown) => boolean;
} = {
  'projects.list': isEmptyRequest,
  'projects.get': (value) =>
    (hasExactKeys(value, ['id']) ||
      (hasExactKeys(value, ['id', 'peek']) && typeof value.peek === 'boolean')) &&
    isProjectId(value.id),
  'projects.setAside': (value) => hasExactKeys(value, ['id']) && isProjectId(value.id),
  'projects.save': (value) =>
    (hasExactKeys(value, ['id', 'meta', 'project', 'create']) ||
      (hasExactKeys(value, ['id', 'meta', 'project', 'create', 'keepTime']) &&
        typeof value.keepTime === 'boolean')) &&
    isProjectId(value.id) &&
    typeof value.create === 'boolean' &&
    isMeta(value.meta) &&
    isJsonObject(value.project, MAX_PROJECT_BYTES),
  'projects.rename': (value) =>
    hasExactKeys(value, ['id', 'name']) && isProjectId(value.id) && isName(value.name),
  'projects.duplicate': (value) =>
    hasExactKeys(value, ['id', 'name', 'copyId']) &&
    isProjectId(value.id) &&
    isName(value.name) &&
    isProjectId(value.copyId),
  'projects.delete': (value) => hasExactKeys(value, ['id']) && isProjectId(value.id),
  'projects.keepPictures': (value) => hasExactKeys(value, ['urls']) && isPictureUrls(value.urls),
  'projects.exportPlan': (value) => hasExactKeys(value, ['id']) && isProjectId(value.id),
  'projects.exportFile': (value) =>
    hasExactKeys(value, ['id', 'pack']) && isProjectId(value.id) && isPack(value.pack),
  'projects.pickExportFolder': isEmptyRequest,
  'projects.exportInto': (value) =>
    hasExactKeys(value, ['id', 'pack', 'folder']) &&
    isProjectId(value.id) &&
    isPack(value.pack) &&
    isOfferToken(value.folder),
  'projects.pickFile': isEmptyRequest,
  'projects.dropFile': (value) => hasExactKeys(value, ['path']) && isLocalPath(value.path),
  'projects.previewImport': (value) => hasExactKeys(value, ['token']) && isOfferToken(value.token),
  'projects.import': (value) =>
    hasExactKeys(value, ['token', 'sha256']) && isOfferToken(value.token) && isSha256(value.sha256),
};
