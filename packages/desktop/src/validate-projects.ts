/**
 * Request checks of the project channels (`ProjectChannels` in `@ord/core`): keys of the
 * project form, ids of project files, the few facts a project is listed by, and a project that
 * is plain JSON within the size a project may have.
 */
import { MAX_PROJECT_BYTES, isMd5Hex, isProjectKey } from '@ord/core';
import type { ProjectChannels } from '@ord/core';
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

export const PROJECT_VALIDATORS: {
  readonly [C in keyof ProjectChannels]: (request: unknown) => boolean;
} = {
  'projects.list': isEmptyRequest,
  'projects.get': (value) => hasExactKeys(value, ['key']) && isProjectKey(value.key),
  'projects.save': (value) =>
    hasExactKeys(value, ['key', 'meta', 'project']) &&
    isProjectKey(value.key) &&
    isMeta(value.meta) &&
    isJsonObject(value.project, MAX_PROJECT_BYTES),
  'projects.delete': (value) => hasExactKeys(value, ['id']) && isProjectId(value.id),
};
