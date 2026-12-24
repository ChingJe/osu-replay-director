/**
 * What of an item is remembered: not what equals its default, so that a field a later version adds,
 * and fills in at reading, changes no digest.
 */

import type { NormalizedAutoCursor } from '../auto/auto-cursor.ts';
import type { EncoderSettings, MotionBlurSettings } from '../export/job.ts';
import { isPlainObject } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import { addedValues } from '../stored-looks/added-options.ts';
import { unsetOptions } from '../styles/option-schema.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import { baseThemeOf } from '../theme/theme-items.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';

// The defaults of the release that first stored digests, written out: a default the product changes
// later must not reach them. A field added later goes in with the value reading fills in.
const CURSOR: Readonly<NormalizedAutoCursor> = {
  style: 'lazer',
  keys: 'hybrid',
  seed: 1,
  tuning: {
    progressCap: 0.6,
    nearAway: 0,
    jumpArc: 0,
    departureSpread: 1,
    waitActivity: 1,
    followSlack: 1,
    kindBias: [1, 1, 1, 1],
    restMotion: 1,
    restlessRange: 1,
    arriveSpeed: 1,
    departSpeed: 1,
    scatter: 1,
    streamJitter: 1,
    streamScatter: 1,
    leanTime: 40,
  },
};
const ENCODER: Readonly<EncoderSettings> = { kind: 'webcodecs', codec: 'h264' };
const MOTION_BLUR: Readonly<MotionBlurSettings> = { enabled: false, frames: 8, shutter: 1 };

/** `value` without the fields, at any depth, that are as in `usual`. */
function beyondDefaults(value: object, usual: object): Record<string, unknown> {
  const defaults = usual as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, field]: [string, unknown]) => {
      const was = defaults[key];
      if (sameData(field, was)) return [];
      if (!isPlainObject(field) || !isPlainObject(was)) return [[key, field]];
      const own = beyondDefaults(field, was);
      return Object.keys(own).length === 0 ? [] : [[key, own]];
    }),
  );
}

/** The options of a look at their defaults, those nobody chose included. */
export function usualOptions(
  style: Pick<StyleDefinition, 'id' | 'type' | 'options'>,
): Record<string, unknown> {
  return {
    ...unsetOptions(style.options),
    ...resolveStoredOptions(style, addedValues(style)).values,
  };
}

/** An option's default is what reading gives a stored look that lacks it. */
export function ownOptions(
  options: Readonly<Record<string, unknown>>,
  styleId: string,
  styles: StyleRegistry,
): Record<string, unknown> {
  const style = styles.get(styleId);
  return beyondDefaults(options, style === undefined ? {} : usualOptions(style));
}

export const ownCursor = (auto: Readonly<NormalizedAutoCursor>) => beyondDefaults(auto, CURSOR);
export const ownEncoder = (encoder: Readonly<EncoderSettings>) => beyondDefaults(encoder, ENCODER);
export const ownMotionBlur = (blur: Readonly<MotionBlurSettings>) =>
  beyondDefaults(blur, MOTION_BLUR);

/** A theme field's default is that of the built-in theme it started from. */
export function ownTheme(theme: Readonly<ComponentTheme>): Record<string, unknown> {
  const usual = baseThemeOf(theme) ?? CLASSIC_THEME;
  return { ...beyondDefaults(theme, usual), baseId: theme.baseId };
}
