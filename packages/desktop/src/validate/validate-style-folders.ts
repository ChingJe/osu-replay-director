/**
 * Request checks of the style folder channels (`StyleFolderChannels` in `@ord/core`): the link a
 * request names, a version's number, the id of a style, the ids a page already has. No request
 * carries a path: a folder is chosen in a dialog of the main process.
 */
import {
  ELEMENT_TYPES,
  MAX_DRAFT_EXCEPT,
  SCENE_KINDS,
  STYLE_FOLDER_LINK,
  STYLE_ID,
  THUMBNAIL_TYPE,
  isProjectId,
} from '@ord/core';
import type { StyleFolderChannels } from '@ord/core';
import { hasExactKeys } from './request-shapes.ts';

const STYLED_TYPES: readonly string[] = [...ELEMENT_TYPES, ...SCENE_KINDS, THUMBNAIL_TYPE];

const isLink = (value: unknown): boolean =>
  typeof value === 'string' && STYLE_FOLDER_LINK.test(value);

const isStyleId = (value: unknown): boolean => typeof value === 'string' && STYLE_ID.test(value);

/** A version's number: 1 or more. */
const isVersionNumber = (value: unknown): boolean =>
  Number.isSafeInteger(value) && (value as number) >= 1;

const linkRequest = (value: unknown): boolean =>
  hasExactKeys(value, ['link']) && isLink(value.link);

export const STYLE_FOLDER_VALIDATORS: {
  readonly [C in keyof StyleFolderChannels]: (request: unknown) => boolean;
} = {
  'styleFolders.create': (value) => hasExactKeys(value, ['from']) && isStyleId(value.from),
  'styleFolders.open': (value) =>
    hasExactKeys(value, ['type']) &&
    typeof value.type === 'string' &&
    STYLED_TYPES.includes(value.type),
  'styleFolders.follow': (value) =>
    hasExactKeys(value, ['project', 'carry']) &&
    (value.project === null || isProjectId(value.project)) &&
    typeof value.carry === 'boolean',
  'styleFolders.show': (value) =>
    hasExactKeys(value, ['link', 'number']) && isLink(value.link) && isVersionNumber(value.number),
  'styleFolders.useVersion': (value) =>
    hasExactKeys(value, ['link', 'number', 'replace']) &&
    isLink(value.link) &&
    isVersionNumber(value.number) &&
    typeof value.replace === 'boolean',
  'styleFolders.stop': linkRequest,
  'styleFolders.saveAs': linkRequest,
  'styleFolders.offer': linkRequest,
  'styleFolders.drafts': (value) =>
    hasExactKeys(value, ['except']) &&
    Array.isArray(value.except) &&
    value.except.length <= MAX_DRAFT_EXCEPT &&
    value.except.every(isStyleId),
};
