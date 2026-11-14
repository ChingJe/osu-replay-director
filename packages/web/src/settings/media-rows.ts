/**
 * The rows of the Media category: from what size a file is linked instead of copied, which sound
 * tracks of a video come with it, the quality of a conversion (what the import panel starts
 * from; the panel can change them for one file), and whether the results card follows a longer
 * video.
 */

import type { ConvertQuality } from '@ord/core';
import { LINK_THRESHOLDS } from '../prefs/media-prefs.ts';
import type { MediaPrefs, MediaSoundChoice } from '../prefs/media-prefs.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import type { SettingsContext } from './settings-context.ts';

function setMedia(ctx: SettingsContext, change: Partial<MediaPrefs>): void {
  ctx.update({ media: { ...ctx.prefs().media, ...change } });
}

export function mediaLinkControl(ctx: SettingsContext): HTMLElement {
  const current = ctx.prefs().media.linkAboveBytes;
  // A value the list does not have is shown as the default, 1 GB, until the user picks one.
  const known = LINK_THRESHOLDS.find((entry) => entry.bytes === current) ?? LINK_THRESHOLDS[2]!;
  return new Select<string>({
    label: 'Link files larger than',
    name: 'media-link-above',
    options: LINK_THRESHOLDS.map((entry) => ({ value: String(entry.bytes), label: entry.label })),
    value: String(known.bytes),
    onChange: (value) => setMedia(ctx, { linkAboveBytes: Number(value) }),
  }).element;
}

const SOUND_OPTIONS: readonly { value: MediaSoundChoice; label: string }[] = [
  { value: 'each', label: 'Each track' },
  { value: 'first', label: 'First only' },
  { value: 'mixed', label: 'Mixed' },
  { value: 'none', label: 'None' },
];

export function mediaSoundsControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<MediaSoundChoice>({
    label: 'Sound tracks of a video',
    name: 'media-sounds',
    options: SOUND_OPTIONS,
    value: ctx.prefs().media.sounds,
    onChange: (sounds) => setMedia(ctx, { sounds }),
  }).element;
}

const QUALITY_OPTIONS: readonly { value: ConvertQuality; label: string }[] = [
  { value: 'efficient', label: 'Efficient' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'high', label: 'High' },
];

export function mediaQualityControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<ConvertQuality>({
    label: 'Conversion quality',
    name: 'media-quality',
    options: QUALITY_OPTIONS,
    value: ctx.prefs().media.quality,
    onChange: (quality) => setMedia(ctx, { quality }),
  }).element;
}

export function mediaEndCardControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Results card follows the end',
    stateText: { on: 'On', off: 'Off' },
    checked: ctx.prefs().media.extendEndCard,
    name: 'media-end-card',
    onChange: (extendEndCard) => setMedia(ctx, { extendEndCard }),
  });
}
