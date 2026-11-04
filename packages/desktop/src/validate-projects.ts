/**
 * Request checks of the project channels (`ProjectChannels` in `@ord/core`): keys of the
 * project form, ids of project files, the few facts a project is listed by, and a project that
 * is plain JSON within the size a project may have, tokens of files offered for import, and local
 * paths of dropped files.
 */
import { MAX_ASSETS, MAX_PROJECT_BYTES, SHA256_HEX, isMd5Hex, isProjectKey } from '@ord/core';
import type { ProjectChannels } from '@ord/core';
import { isLocalPath, isOfferToken } from './offered-paths.ts';
import { hasExactKeys, isEmptyRequest, isJsonObject } from './request-shapes.ts';

/** Longest title or subtitle accepted (the main process keeps fewer characters). */
const MAX_TEXT = 2000;

function isText(value: unknown): boolean {
  return typeof value === 'string' && value.length <= MAX_TEXT;
}

function isMeta(value: unknown): boolean {
  return (
    hasExactKeys(value, ['title', 'subtitle', 'beatmapMd5']) &&
    isText(value.title) &&
    isText(value.subtitle) &&
    (value.beatmapMd5 === null || isMd5Hex(value.beatmapMd5))
  );
}

function isProjectId(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}

/** What to pack: distinct SHA-256s of asset files (at most `MAX_ASSETS`), and two flags. */
function isPack(value: unknown): boolean {
  if (!hasExactKeys(value, ['assets', 'replay', 'beatmapSet'])) return false;
  const { assets } = value;
  return (
    Array.isArray(assets) &&
    assets.length <= MAX_ASSETS &&
    assets.every((hash) => typeof hash === 'string' && SHA256_HEX.test(hash)) &&
    new Set(assets).size === assets.length &&
    typeof value.replay === 'boolean' &&
    typeof value.beatmapSet === 'boolean'
  );
}

export const PROJECT_VALIDATORS: {
  readonly [C in keyof ProjectChannels]: (request: unknown) => boolean;
} = {
  'projects.list': isEmptyRequest,
  'projects.get': (value) =>
    (hasExactKeys(value, ['key']) ||
      (hasExactKeys(value, ['key', 'peek']) && typeof value.peek === 'boolean')) &&
    isProjectKey(value.key),
  'projects.setAside': (value) => hasExactKeys(value, ['key']) && isProjectKey(value.key),
  'projects.save': (value) =>
    hasExactKeys(value, ['key', 'meta', 'project']) &&
    isProjectKey(value.key) &&
    isMeta(value.meta) &&
    isJsonObject(value.project, MAX_PROJECT_BYTES),
  'projects.delete': (value) => hasExactKeys(value, ['id']) && isProjectId(value.id),
  'projects.exportPlan': (value) => hasExactKeys(value, ['id']) && isProjectId(value.id),
  'projects.exportFile': (value) =>
    hasExactKeys(value, ['id', 'pack']) && isProjectId(value.id) && isPack(value.pack),
  'projects.pickFile': isEmptyRequest,
  'projects.dropFile': (value) => hasExactKeys(value, ['path']) && isLocalPath(value.path),
  'projects.previewImport': (value) => hasExactKeys(value, ['token']) && isOfferToken(value.token),
  'projects.import': (value) =>
    hasExactKeys(value, ['token', 'sha256', 'onExisting']) &&
    isOfferToken(value.token) &&
    typeof value.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(value.sha256) &&
    (value.onExisting === 'replace' || value.onExisting === 'copy'),
};
