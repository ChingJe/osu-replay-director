/**
 * Request checks of the style folder channels (`StyleFolderChannels` in `@ord/core`): the link a
 * request names, a version's number, the id of a style, the ids a page already has. No request
 * carries a path: a folder is chosen in a dialog of the main process.
 */
import {
  ELEMENT_TYPES,
  LAYOUT_PRESET_ID,
  MAX_DRAFT_EXCEPT,
  SCENE_KINDS,
  STYLE_FOLDER_LINK,
  STYLE_ID,
  THUMBNAIL_TYPE,
  checkLayoutPreset,
  isProjectId,
} from '@ord/core';
import type { StyleFolderChannels } from '@ord/core';
import { hasExactKeys } from './request-shapes.ts';

const STYLED_TYPES: readonly string[] = [...ELEMENT_TYPES, ...SCENE_KINDS, THUMBNAIL_TYPE];

/** A built-in layout preset's id as the person names it (`arc`, `builtin:arc`). */
const BUILTIN_LOOK = /^(builtin:)?[a-z][a-z0-9-]{0,63}$/;

/** What a look folder is made from: a built-in layout preset, a saved one by id, or a layout preset that passes the strict check. */
function isLookSource(value: unknown): boolean {
  if (hasExactKeys(value, ['kind', 'id'])) {
    return (
      (value.kind === 'builtin' && typeof value.id === 'string' && BUILTIN_LOOK.test(value.id)) ||
      (value.kind === 'saved' && typeof value.id === 'string' && LAYOUT_PRESET_ID.test(value.id))
    );
  }
  if (hasExactKeys(value, ['kind', 'preset'])) {
    return value.kind === 'preset' && checkLayoutPreset(value.preset) === null;
  }
  return false;
}

const isLink = (value: unknown): boolean =>
  typeof value === 'string' && STYLE_FOLDER_LINK.test(value);

const isStyleId = (value: unknown): boolean => typeof value === 'string' && STYLE_ID.test(value);

/** A version's number: 1 or more. */
const isVersionNumber = (value: unknown): boolean =>
  Number.isSafeInteger(value) && (value as number) >= 1;

/** A list of style ids that is not longer than a request may carry. */
const isStyleIds = (value: unknown): boolean =>
  Array.isArray(value) && value.length <= MAX_DRAFT_EXCEPT && value.every(isStyleId);

const linkRequest = (value: unknown): boolean =>
  hasExactKeys(value, ['link']) && isLink(value.link);

export const STYLE_FOLDER_VALIDATORS: {
  readonly [C in keyof StyleFolderChannels]: (request: unknown) => boolean;
} = {
  'styleFolders.create': (value) => hasExactKeys(value, ['from']) && isStyleId(value.from),
  'styleFolders.open': (value) =>
    hasExactKeys(value, ['type']) &&
    typeof value.type === 'string' &&
    (value.type === 'look' || STYLED_TYPES.includes(value.type)),
  'styleFolders.previewLook': (value) => hasExactKeys(value, ['from']) && isLookSource(value.from),
  'styleFolders.createLook': (value) => hasExactKeys(value, ['from']) && isLookSource(value.from),
  'styleFolders.applied': (value) =>
    (hasExactKeys(value, ['link', 'number', 'given']) ||
      (hasExactKeys(value, ['link', 'number', 'given', 'sha256']) &&
        typeof value.sha256 === 'string' &&
        /^[0-9a-f]{64}$/.test(value.sha256))) &&
    isLink(value.link) &&
    isVersionNumber(value.number) &&
    Array.isArray(value.given) &&
    value.given.length <= 64 &&
    value.given.every(
      (place) => typeof place === 'string' && place.length > 0 && place.length <= 64,
    ),
  'styleFolders.saveLayout': (value) =>
    hasExactKeys(value, ['link', 'preset', 'replace']) &&
    isLink(value.link) &&
    typeof value.replace === 'boolean' &&
    checkLayoutPreset(value.preset) === null,
  'styleFolders.saveToMine': linkRequest,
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
    (hasExactKeys(value, ['except']) || hasExactKeys(value, ['except', 'want'])) &&
    isStyleIds(value.except) &&
    (!Object.hasOwn(value, 'want') || isStyleIds(value.want)),
};
