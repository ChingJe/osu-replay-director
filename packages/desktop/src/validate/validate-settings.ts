/**
 * Request checks of the settings channels (`SettingsChannels` in `@ord/core`): the settings a
 * request carries are plain JSON within the size a settings file may have.
 */
import { MAX_SETTINGS_BYTES } from '@ord/core';
import type { SettingsChannels } from '@ord/core';
import { hasExactKeys, isEmptyRequest, isJsonObject } from './request-shapes.ts';

function isSettingsRequest(value: unknown): boolean {
  return hasExactKeys(value, ['settings']) && isJsonObject(value.settings, MAX_SETTINGS_BYTES);
}

export const SETTINGS_VALIDATORS: {
  readonly [C in keyof SettingsChannels]: (request: unknown) => boolean;
} = {
  'settings.read': (value) =>
    isEmptyRequest(value) || (hasExactKeys(value, ['peek']) && typeof value.peek === 'boolean'),
  'settings.writePortable': isSettingsRequest,
  'settings.writeMachine': isSettingsRequest,
  'settings.exportFile': isSettingsRequest,
  'settings.importFile': isEmptyRequest,
};
