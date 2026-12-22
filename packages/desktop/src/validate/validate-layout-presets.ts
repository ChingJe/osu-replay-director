/**
 * Request checks of the layout preset channels (`LayoutPresetChannels` in `@ord/core`): ids of the
 * layout preset form, tokens of files offered for import, local paths of dropped files, names within a
 * layout preset's limits, lists of distinct parts, and a layout preset to save that passes the same strict
 * check as one read from a file.
 */
import {
  LAYOUT_PRESET_ID,
  LAYOUT_PRESET_LIMITS,
  LAYOUT_PRESET_PARTS,
  STYLE_ID,
  checkLayoutPreset,
  hasControlCharacters,
  isPlainObject,
} from '@ord/core';
import type { LayoutPresetChannels } from '@ord/core';
import { isLocalPath, isOfferToken } from './offered-paths.ts';
import { hasExactKeys, idRequest, isEmptyRequest, isSha256, isText } from './request-shapes.ts';

function isLayoutPresetId(value: unknown): value is string {
  return typeof value === 'string' && LAYOUT_PRESET_ID.test(value);
}

/** A layout preset's name: 1–80 characters, not only spaces. */
function isName(value: unknown): value is string {
  return isText(value, LAYOUT_PRESET_LIMITS.name) && value.trim() !== '';
}

/**
 * Distinct parts of `LAYOUT_PRESET_PARTS`. None is allowed: a file of version 1 may hold only the
 * theme, which is no part, and the service refuses a choice that leaves nothing.
 */
function isParts(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((part) => (LAYOUT_PRESET_PARTS as readonly unknown[]).includes(part)) &&
    new Set(value).size === value.length
  );
}

/** An author's name for an exported file: at most 80 characters, none of them control ones. */
function isAuthor(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.length <= LAYOUT_PRESET_LIMITS.author &&
    !hasControlCharacters(value)
  );
}

/** The choices for style packs installed in another version: ids of the style id form. */
function isPackChoices(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const keys = Reflect.ownKeys(value);
  return (
    keys.length <= LAYOUT_PRESET_LIMITS.stylePacks &&
    keys.every(
      (key) =>
        typeof key === 'string' &&
        STYLE_ID.test(key) &&
        (value[key] === 'preset' || value[key] === 'mine'),
    )
  );
}

export const LAYOUT_PRESET_VALIDATORS: {
  readonly [C in keyof LayoutPresetChannels]: (request: unknown) => boolean;
} = {
  'layoutPresets.list': isEmptyRequest,
  'layoutPresets.listNewer': isEmptyRequest,
  'layoutPresets.get': idRequest(isLayoutPresetId),
  'layoutPresets.save': (value) =>
    hasExactKeys(value, ['id', 'layoutPreset']) &&
    (value.id === null || isLayoutPresetId(value.id)) &&
    checkLayoutPreset(value.layoutPreset) === null,
  'layoutPresets.pendingUpgrades': isEmptyRequest,
  'layoutPresets.writeUpgraded': (value) =>
    hasExactKeys(value, ['id', 'layoutPreset']) &&
    isLayoutPresetId(value.id) &&
    checkLayoutPreset(value.layoutPreset) === null,
  'layoutPresets.rename': (value) =>
    hasExactKeys(value, ['id', 'name']) && isLayoutPresetId(value.id) && isName(value.name),
  'layoutPresets.duplicate': idRequest(isLayoutPresetId),
  'layoutPresets.delete': idRequest(isLayoutPresetId),
  'layoutPresets.exportFile': (value) =>
    hasExactKeys(value, ['id', 'parts', 'author']) &&
    isLayoutPresetId(value.id) &&
    isParts(value.parts) &&
    isAuthor(value.author),
  'layoutPresets.pickFile': isEmptyRequest,
  'layoutPresets.dropFile': (value) => hasExactKeys(value, ['path']) && isLocalPath(value.path),
  'layoutPresets.previewImport': (value) =>
    hasExactKeys(value, ['token']) && isOfferToken(value.token),
  'layoutPresets.import': (value) =>
    hasExactKeys(value, ['token', 'sha256', 'parts', 'name', 'stylePacks']) &&
    isOfferToken(value.token) &&
    isSha256(value.sha256) &&
    isParts(value.parts) &&
    (value.name === null || isName(value.name)) &&
    isPackChoices(value.stylePacks),
};
