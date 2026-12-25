/**
 * The rows of the Appearance and Playback categories: the theme, the library's layout and its
 * page background (what the appearance dialog held); what new projects start with (the skin, Auto's
 * cursor, the 300s, the background dim, the cursor size and the beatmap's parts left out), the
 * audio offset of the preview, and the three volumes. The rows a layout preset has its own value for
 * are greyed (`start-rows.ts`).
 */

import { AUTO_CURSOR_STYLES } from '@ord/core';
import type { AutoCursorStyle } from '@ord/core';
import type { VolumeChannel } from '../audio/volume.ts';
import { currentVolume, followVolume } from '../audio/volume-sync.ts';
import { el } from '../dom.ts';
import { skinOptions } from '../skin/skin-options.ts';
import {
  currentBackdrop,
  withBackdrop,
  withDefaultBackdrop,
  withThemeLayout,
} from '../ui/appearance.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { BACKDROP_LIMITS } from '../prefs/appearance-prefs.ts';
import type {
  AppearanceSettings,
  DetailSide,
  ListStyle,
  Mode,
  ThemeId,
} from '../prefs/appearance-prefs.ts';
import { slider } from '../ui/slider.ts';
import { actionButton, failureNote } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';
import { ownCursorReason, ownSkinReason } from './start-rows.ts';

// ---- Appearance ---------------------------------------------------------------------------------

const THEME_OPTIONS: readonly { value: ThemeId; label: string }[] = [
  { value: 'a', label: 'Lazer' },
  { value: 'b', label: 'Tool' },
  { value: 'c', label: 'Monitor' },
];

function setAppearance(ctx: SettingsContext, appearance: AppearanceSettings): void {
  ctx.update({ appearance });
}

export function themeControl(ctx: SettingsContext): HTMLElement {
  const theme = new Segmented<ThemeId>({
    label: 'Theme',
    name: 'theme',
    options: THEME_OPTIONS,
    value: ctx.prefs().appearance.theme,
    onChange: (value) => {
      setAppearance(ctx, { ...ctx.prefs().appearance, theme: value });
      // The page background's values are the theme's own.
      ctx.refreshRow('backdrop');
    },
  });
  const pairing = actionButton(
    'Use the theme’s layout',
    'theme-layout',
    () => {
      setAppearance(ctx, withThemeLayout(ctx.prefs().appearance));
      ctx.refresh();
    },
    'btn--ghost',
  );
  return el('div', { class: 'setting-inline' }, [theme.element, pairing]);
}

export function modeControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<Mode>({
    label: 'Mode',
    name: 'mode',
    options: [
      { value: 'dark', label: 'Dark' },
      { value: 'light', label: 'Light' },
      { value: 'system', label: 'System' },
    ],
    value: ctx.prefs().appearance.mode,
    onChange: (value) => setAppearance(ctx, { ...ctx.prefs().appearance, mode: value }),
  }).element;
}

export function listStyleControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<ListStyle>({
    label: 'List style',
    name: 'list-style',
    options: [
      { value: 'rows', label: 'Rows' },
      { value: 'banners', label: 'Banners' },
      { value: 'grid', label: 'Grid' },
    ],
    value: ctx.prefs().appearance.listStyle,
    onChange: (value) => setAppearance(ctx, { ...ctx.prefs().appearance, listStyle: value }),
  }).element;
}

export function detailSideControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<DetailSide>({
    label: 'Detail panel',
    name: 'detail-side',
    options: [
      { value: 'left', label: 'Left' },
      { value: 'right', label: 'Right' },
    ],
    value: ctx.prefs().appearance.detailSide,
    onChange: (value) => setAppearance(ctx, { ...ctx.prefs().appearance, detailSide: value }),
  }).element;
}

export function arcControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Curved',
    checked: ctx.prefs().appearance.arc,
    name: 'arc',
    onChange: (value) => setAppearance(ctx, { ...ctx.prefs().appearance, arc: value }),
  });
}

export function backdropControl(ctx: SettingsContext): HTMLElement {
  const appearance = ctx.prefs().appearance;
  const backdrop = currentBackdrop(appearance);
  const theme = THEME_OPTIONS.find((option) => option.value === appearance.theme)!.label;
  const row = (key: 'blur' | 'dim', label: string, unit: string): HTMLElement =>
    el('div', { class: 'setting-labelled' }, [
      el('span', { class: 'setting-labelled__label', text: label }),
      slider({
        name: `backdrop-${key}`,
        label: `Background ${label.toLowerCase()}`,
        min: BACKDROP_LIMITS[key].min,
        max: BACKDROP_LIMITS[key].max,
        step: 1,
        value: backdrop[key],
        format: (value) => `${value}${unit}`,
        onInput: (value) =>
          setAppearance(ctx, withBackdrop(ctx.prefs().appearance, { [key]: value })),
      }),
    ]);
  const reset = actionButton(
    'Reset',
    'reset-backdrop',
    () => {
      setAppearance(ctx, withDefaultBackdrop(ctx.prefs().appearance));
      ctx.refreshRow('backdrop');
    },
    'btn--ghost',
  );
  return el('div', { class: 'setting-stack' }, [
    el('div', { class: 'setting-inline' }, [
      el('span', { class: 'faint', text: `For theme ${theme}` }),
      el('span', { class: 'setting-card__spacer' }),
      reset,
    ]),
    row('blur', 'Blur', ' px'),
    row('dim', 'Dim', '%'),
  ]);
}

// ---- Playback -----------------------------------------------------------------------------------

const CURSOR_LABELS: Readonly<Record<AutoCursorStyle, string>> = {
  natural: 'Natural',
  lazer: 'lazer',
  dancer: 'Dancer',
};

export function skinControl(ctx: SettingsContext): HTMLElement {
  const selected = ctx.prefs().skinId;
  const select = new Select<string>({
    label: 'Default skin',
    name: 'skin',
    options: skinOptions(ctx.data.skins ?? [], selected, ctx.data.skinsFound?.get(selected)),
    value: selected,
    onChange: (skinId) => ctx.update({ skinId }),
  });
  // The layout preset new projects start from has its own skin: this one is not used.
  select.disable(ownSkinReason(ctx));
  const failure = ctx.data.failures.get('skins');
  return failure === undefined
    ? select.element
    : el('div', { class: 'setting-stack' }, [select.element, failureNote(failure)]);
}

export function autoCursorControl(ctx: SettingsContext): HTMLElement {
  const control = new Segmented<AutoCursorStyle>({
    label: 'Default Auto cursor',
    name: 'auto-cursor',
    options: (['natural', 'lazer', 'dancer'] as const)
      .filter((style) => AUTO_CURSOR_STYLES.includes(style))
      .map((value) => ({ value, label: CURSOR_LABELS[value] })),
    value: ctx.prefs().auto.cursor.style,
    onChange: (style) => {
      const { auto } = ctx.prefs();
      ctx.update({ auto: { ...auto, cursor: { ...auto.cursor, style } } });
    },
  });
  // The layout preset new projects start from has its own cursor: this one is not used.
  control.disable(ownCursorReason(ctx));
  return control.element;
}

/** What a control of a row the layout preset's skin part has its own value for is given: off, and why. */
function offBySkinPart(ctx: SettingsContext): { disabled: boolean; tip?: string } {
  const reason = ownSkinReason(ctx);
  return reason === null ? { disabled: false } : { disabled: true, tip: reason };
}

/** A switch for one of the Playback settings that ignore a part of the beatmap. */
export function ignoreBeatmapControl(
  ctx: SettingsContext,
  key: 'ignoreBeatmapHitsounds' | 'ignoreBeatmapColours' | 'ignoreBeatmapSkin',
): HTMLElement {
  return createSwitch({
    label: 'Ignore',
    ...offBySkinPart(ctx),
    checked: ctx.prefs().playback[key],
    name: key,
    onChange: (checked) => ctx.update({ playback: { ...ctx.prefs().playback, [key]: checked } }),
  });
}

export function hit300Control(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Show',
    ...offBySkinPart(ctx),
    checked: ctx.prefs().showHit300,
    name: 'showHit300',
    onChange: (showHit300) => ctx.update({ showHit300 }),
  });
}

export function backgroundDimControl(ctx: SettingsContext): HTMLElement {
  return slider({
    name: 'background-dim',
    label: 'Background dim',
    min: 0,
    max: 100,
    step: 1,
    value: ctx.prefs().playback.backgroundDim,
    format: (value) => `${value}%`,
    onInput: (backgroundDim) =>
      ctx.update({ playback: { ...ctx.prefs().playback, backgroundDim } }),
  });
}

export function cursorSizeControl(ctx: SettingsContext): HTMLElement {
  return slider({
    name: 'cursor-size',
    label: 'Cursor size',
    min: 0.5,
    max: 2,
    step: 0.05,
    disabled: ownSkinReason(ctx) !== null,
    value: ctx.prefs().playback.cursorSize,
    format: (value) => `${value.toFixed(2)}×`,
    onInput: (cursorSize) => ctx.update({ playback: { ...ctx.prefs().playback, cursorSize } }),
  });
}

export function automaticCursorSizeControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Follow circle size',
    ...offBySkinPart(ctx),
    checked: ctx.prefs().playback.automaticCursorSize,
    name: 'automaticCursorSize',
    onChange: (automaticCursorSize) =>
      ctx.update({ playback: { ...ctx.prefs().playback, automaticCursorSize } }),
  });
}

export function beatmapVideoControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Use',
    checked: ctx.prefs().playback.beatmapVideo,
    name: 'beatmapVideo',
    onChange: (beatmapVideo) => ctx.update({ playback: { ...ctx.prefs().playback, beatmapVideo } }),
  });
}

export function beatmapStoryboardControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Use',
    checked: ctx.prefs().playback.beatmapStoryboard,
    name: 'beatmapStoryboard',
    onChange: (beatmapStoryboard) =>
      ctx.update({ playback: { ...ctx.prefs().playback, beatmapStoryboard } }),
  });
}

export function skipIntroControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Skip',
    ...offBySkinPart(ctx),
    checked: ctx.prefs().playback.skipIntro,
    name: 'skipIntro',
    onChange: (skipIntro) => ctx.update({ playback: { ...ctx.prefs().playback, skipIntro } }),
  });
}

export function audioOffsetControl(ctx: SettingsContext): HTMLElement {
  return slider({
    name: 'audio-offset',
    label: 'Audio offset',
    min: -100,
    max: 100,
    step: 1,
    value: ctx.prefs().playback.audioOffsetMs,
    format: (value) => `${value > 0 ? '+' : ''}${value} ms`,
    onInput: (audioOffsetMs) =>
      ctx.update({ playback: { ...ctx.prefs().playback, audioOffsetMs } }),
  });
}

export function volumeControl(ctx: SettingsContext, channel: VolumeChannel): HTMLElement {
  return slider({
    name: `volume-${channel}`,
    label: `${channel[0]!.toUpperCase()}${channel.slice(1)} volume`,
    min: 0,
    max: 100,
    step: 1,
    value: ctx.prefs().volume[channel],
    format: (value) => `${value}%`,
    onInput: (value) => ctx.update({ volume: { ...ctx.prefs().volume, [channel]: value } }),
    // The volume display and the player's popover change these too.
    follow: (show) => followVolume(() => show(currentVolume()[channel]), ctx.signal),
  });
}

/** The keys that change the volume anywhere in the program, as a line of keys. */
export function volumeKeysControl(): HTMLElement {
  const key = (text: string): HTMLElement => el('kbd', { class: 'kbd', text });
  return el('span', { class: 'setting-volume-keys faint' }, [
    key('Alt'),
    '+scroll · ',
    key('Alt'),
    '+',
    key('↑'),
    key('↓'),
    ' adjust · ',
    key('Alt'),
    '+',
    key('←'),
    key('→'),
    ' switch · ',
    key('Ctrl'),
    '+',
    key('F4'),
    ' mute · ',
    key('F3'),
    ' music preview (library)',
  ]);
}
