/**
 * Request checks of the style profile channels (`ProfileChannels` in `@ord/core`): ids of the
 * profile form, paths, names within a profile's limits, lists of distinct parts, and a profile
 * to save that passes the same strict check as one read from a file.
 */
import path from 'node:path';
import { PROFILE_ID, PROFILE_LIMITS, PROFILE_PARTS, checkProfile } from '@ord/core';
import type { ProfileChannels } from '@ord/core';
import { hasExactKeys, isEmptyRequest, isPath, isText } from './request-shapes.ts';

function isProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_ID.test(value);
}

function isIdRequest(value: unknown): boolean {
  return hasExactKeys(value, ['id']) && isProfileId(value.id);
}

/** A profile's name: 1–80 characters, not only spaces. */
function isName(value: unknown): value is string {
  return isText(value, PROFILE_LIMITS.name) && value.trim() !== '';
}

/** Distinct parts of `PROFILE_PARTS`, at least one. */
function isParts(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((part) => (PROFILE_PARTS as readonly unknown[]).includes(part)) &&
    new Set(value).size === value.length
  );
}

/** An absolute path to a file. */
function isFile(value: unknown): boolean {
  return isPath(value) && path.isAbsolute(value);
}

export const PROFILE_VALIDATORS: {
  readonly [C in keyof ProfileChannels]: (request: unknown) => boolean;
} = {
  'profiles.list': isEmptyRequest,
  'profiles.get': isIdRequest,
  'profiles.save': (value) =>
    hasExactKeys(value, ['id', 'profile']) &&
    (value.id === null || isProfileId(value.id)) &&
    checkProfile(value.profile) === null,
  'profiles.rename': (value) =>
    hasExactKeys(value, ['id', 'name']) && isProfileId(value.id) && isName(value.name),
  'profiles.duplicate': isIdRequest,
  'profiles.delete': isIdRequest,
  'profiles.exportFile': (value) =>
    hasExactKeys(value, ['id', 'parts', 'author']) &&
    isProfileId(value.id) &&
    isParts(value.parts) &&
    typeof value.author === 'string' &&
    value.author.length <= PROFILE_LIMITS.author,
  'profiles.pickFile': isEmptyRequest,
  'profiles.previewImport': (value) => hasExactKeys(value, ['path']) && isFile(value.path),
  'profiles.import': (value) =>
    hasExactKeys(value, ['path', 'parts', 'name']) &&
    isFile(value.path) &&
    isParts(value.parts) &&
    (value.name === null || isName(value.name)),
};
