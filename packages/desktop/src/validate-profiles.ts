/**
 * Request checks of the style profile channels (`ProfileChannels` in `@ord/core`): ids of the
 * profile form, tokens of files offered for import, local paths of dropped files, names within a profile's limits, lists of distinct parts, and a profile
 * to save that passes the same strict check as one read from a file.
 */
import path from 'node:path';
import {
  PROFILE_FILE_TOKEN,
  PROFILE_ID,
  PROFILE_LIMITS,
  PROFILE_PARTS,
  checkProfile,
} from '@ord/core';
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

/**
 * An absolute path to a file on this computer: not relative, and not on a network share
 * (`\\host\share` or `//host/share`, which Windows would reach over the network).
 */
function isLocalFile(value: unknown): boolean {
  return isPath(value) && path.isAbsolute(value) && !/^[\\/]{2}/.test(value);
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point.
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

/** An author's name for an exported file: at most 80 characters, none of them control ones. */
function isAuthor(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.length <= PROFILE_LIMITS.author &&
    !CONTROL_CHARACTER.test(value)
  );
}

function isToken(value: unknown): boolean {
  return typeof value === 'string' && PROFILE_FILE_TOKEN.test(value);
}

function isSha256(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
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
    isAuthor(value.author),
  'profiles.pickFile': isEmptyRequest,
  'profiles.dropFile': (value) => hasExactKeys(value, ['path']) && isLocalFile(value.path),
  'profiles.previewImport': (value) => hasExactKeys(value, ['token']) && isToken(value.token),
  'profiles.import': (value) =>
    hasExactKeys(value, ['token', 'sha256', 'parts', 'name']) &&
    isToken(value.token) &&
    isSha256(value.sha256) &&
    isParts(value.parts) &&
    (value.name === null || isName(value.name)),
};
