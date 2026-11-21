/** Request checks of the update channels (`UpdateChannels` in `@ord/core`). */
import type { UpdateChannels } from '@ord/core';
import { hasExactKeys, isEmptyRequest, isText } from './request-shapes.ts';

/** The longest version text accepted (a tag is far shorter). */
const MAX_VERSION_LENGTH = 64;

export const UPDATE_VALIDATORS: {
  readonly [C in keyof UpdateChannels]: (request: unknown) => boolean;
} = {
  'updates.status': isEmptyRequest,
  'updates.check': (value) => hasExactKeys(value, ['manual']) && typeof value.manual === 'boolean',
  'updates.configure': (value) =>
    hasExactKeys(value, ['enabled']) && typeof value.enabled === 'boolean',
  'updates.dismiss': (value) =>
    hasExactKeys(value, ['version']) && isText(value.version, MAX_VERSION_LENGTH),
};
