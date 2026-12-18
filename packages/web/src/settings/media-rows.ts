/**
 * The rows of the Media category: from what size a file is linked instead of copied, which sound
 * tracks of a video come with it, the quality of a conversion (what the import panel starts
 * from; the panel can change them for one file), and how long a picture lasts on the timeline.
 */

import type { ConvertQuality } from '@ord/core';
import {
  LINK_CHOICES,
  linkModeKey,
  linkModeOfKey,
  PICTURE_SECONDS_LIMITS,
} from '../prefs/media-prefs.ts';
import type { MediaPrefs, MediaSoundChoice } from '../prefs/media-prefs.ts';
import { numberField } from '../ui/options-form.ts';
import { createSwitch } from '../ui/switch.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import type { SettingsContext } from './settings-context.ts';

function setMedia(ctx: SettingsContext, change: Partial<MediaPrefs>): void {
  ctx.update({ media: { ...ctx.prefs().media, ...change } });
}

export function mediaLinkControl(ctx: SettingsContext): HTMLElement {
  const current = linkModeKey(ctx.prefs().media.linkMode);
  // A size the list does not have is shown as the first choice, All files, until the user picks one.
  const known =
    LINK_CHOICES.find((entry) => linkModeKey(entry.mode) === current) ?? LINK_CHOICES[0]!;
  return new Select<string>({
    label: 'Link files larger than',
    name: 'media-link-above',
    options: LINK_CHOICES.map((entry) => ({ value: linkModeKey(entry.mode), label: entry.label })),
    value: linkModeKey(known.mode),
    onChange: (value) => {
      const linkMode = linkModeOfKey(value);
      if (linkMode !== null) setMedia(ctx, { linkMode });
    },
  }).element;
}

export function mediaAskOnDropControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Ask when files are dropped',
    name: 'media-ask-on-drop',
    checked: ctx.prefs().media.askOnDrop,
    onChange: (askOnDrop) => setMedia(ctx, { askOnDrop }),
  });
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

export function mediaPictureControl(ctx: SettingsContext): HTMLElement {
  return numberField({
    value: ctx.prefs().media.pictureSeconds,
    name: 'media-picture-seconds',
    unit: 's',
    step: 0.5,
    onCommit: (entered) => {
      // A length out of range is taken at the nearest end of it, to a tenth of a second.
      const { min, max } = PICTURE_SECONDS_LIMITS;
      const pictureSeconds = Math.round(Math.min(max, Math.max(min, entered)) * 10) / 10;
      setMedia(ctx, { pictureSeconds });
      // Drawn once the focus has gone where Tab sends it: the row then gives it back there.
      // The commit runs in the field's change event, before the browser puts the focus on the
      // control Tab or Shift+Tab goes to (the row's “?”). A row drawn then replaces that control,
      // and the focus falls to the page. The press hold sees no pointer press here, and the row's
      // own focus keeping reads the field being left. One task later the focus is on the “?”.
      setTimeout(() => ctx.refreshRow('media-picture-length'));
    },
  });
}
