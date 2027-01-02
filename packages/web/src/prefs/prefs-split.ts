/**
 * Which of the prefs go with the user and which stay on this computer. The portable ones are
 * kept in the library folder (and can be exported); the others in the application's settings
 * folder:
 *
 * - portable: the skin, Auto's setup, the 300 judgements, the interface's theme and layout, the
 *   player's look, the export defaults (the resolution, the start music and the loudness
 *   normalization of new projects, the file name template, the files beside a video),
 *   the shortcut keys, how media files are brought in, and the layout preset new projects start from;
 * - this computer's: the volume, whether the library plays a preview of the selected song and
 *   loads leaderboards by itself, the library screen's tab, filter, sorts and selection, the
 *   studio's panel sizes and which sections of its library panel are folded, the memory the
 *   studio and the ffmpeg export may spend for speed, whether the app
 *   looks for a newer version, what it shows of the export queue outside its window, the preview's
 *   audio offset, the encoder (what the computer can encode), the output folder and the tutorials.
 *
 * The two halves have the shape of the prefs, each with only its fields; reading puts them
 * together again.
 *
 * What is written is only what the user changed ({@link changedHalves}): a value equal to the
 * program's default is left out, so that a default changed later reaches everyone who never
 * changed that value. Reading takes the default for what is missing.
 */

import {
  API_REFRESH_SETTING,
  EXPORT_NOTICES_SETTING,
  TUTORIALS_SETTING,
  UPDATE_CHECK_SETTING,
  isPlainObject,
  sameData,
} from '@ord/core';
import type { SettingsObject } from '@ord/core';
import { DEFAULT_PREFS } from './prefs.ts';
import type { Prefs } from './prefs.ts';
import { editableTimelineRules } from './export-prefs.ts';

/** A plain copy of `value` as JSON keeps it (no `undefined`, no classes). */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** `value` without the field `key` of its object. */
function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const { [key]: _left, ...rest } = value;
  return rest;
}

/** The two halves of `prefs`. */
export function splitPrefs(prefs: Prefs): { portable: SettingsObject; machine: SettingsObject } {
  const { export: exported, playback } = prefs;
  const portable: SettingsObject = {
    skinId: prefs.skinId,
    auto: prefs.auto,
    showHit300: prefs.showHit300,
    appearance: prefs.appearance,
    playback: without(playback, 'audioOffsetMs'),
    export: {
      video: without(exported.video, 'encoder'),
      output: { fileNameTemplate: exported.output.fileNameTemplate },
      youtubeFiles: exported.youtubeFiles,
      timeline: editableTimelineRules(exported.timeline),
      accent: exported.accent,
    },
    shortcuts: prefs.shortcuts,
    keymap: prefs.keymap,
    media: prefs.media,
  };
  const machine: SettingsObject = {
    volume: prefs.volume,
    library: prefs.library,
    songSelect: prefs.songSelect,
    studio: prefs.studio,
    performance: prefs.performance,
    [UPDATE_CHECK_SETTING]: prefs.updateCheck,
    [API_REFRESH_SETTING]: prefs.apiRefreshMs,
    [EXPORT_NOTICES_SETTING]: prefs.exportNotices,
    hideWebsiteDataBadge: prefs.hideWebsiteDataBadge,
    [TUTORIALS_SETTING]: prefs.tutorials,
    playback: { audioOffsetMs: playback.audioOffsetMs },
    export: {
      video: { encoder: exported.video.encoder },
      output: { folder: exported.output.folder },
    },
  };
  return { portable: plain(portable), machine: plain(machine) };
}

/** Keys that would change an object's prototype or reach its constructor when assigned. */
const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** The own fields of `value`, in order, without the keys that must never be copied. */
function safeEntries(value: Record<string, unknown>): [string, unknown][] {
  return Object.entries(value).filter(([key]) => !UNSAFE_KEYS.has(key));
}

/** `base` with the objects of `over` laid over its own, level by level; other values replace. */
function overlay(base: unknown, over: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over;
  const merged: Record<string, unknown> = Object.fromEntries(safeEntries(base));
  for (const [key, value] of safeEntries(over)) merged[key] = overlay(merged[key], value);
  return merged;
}

/**
 * The portable half without the fields that belong to this computer only, whatever the file
 * says: a settings file that travels (exported, or synced with the library) must not choose
 * where this computer writes its videos.
 */
function withoutMachineFields(portable: unknown): unknown {
  if (!isPlainObject(portable)) return portable;
  // How much memory this computer spends on speed is its own, whatever the file says.
  const { performance: _performance, ...rest } = portable;
  if (!isPlainObject(rest.export)) return rest;
  const { output } = rest.export;
  if (!isPlainObject(output)) return rest;
  const { folder: _folder, ...keptOutput } = output;
  return { ...rest, export: { ...rest.export, output: keptOutput } };
}

/** The prefs' stored form, put together from its two halves (either may be missing). */
export function joinPrefs(portable: unknown, machine: unknown): unknown {
  return overlay(withoutMachineFields(portable) ?? {}, machine ?? {});
}

/**
 * Parts of the halves that are kept or left out whole, not value by value: Auto's settings are
 * read by a parser whose defaults are core's, not the program's, an encoder is a choice among
 * kinds whose fields mean nothing without the kind, and a sort is a key with a
 * direction that is only taken as a pair.
 */
const WHOLE: ReadonlySet<string> = new Set([
  'auto',
  'library.beatmapSort',
  'library.replaySort',
  'export.video.encoder',
]);

/**
 * Fields of one object that are read only together: a size is taken when its width and height
 * are one of the sizes offered, so when either differs from the default both are kept.
 */
const TOGETHER: Readonly<Record<string, readonly string[]>> = {
  'export.video': ['width', 'height'],
};

/**
 * `value` without what equals `base` (compared level by level, whatever the order of the keys);
 * undefined when nothing is left.
 */
function difference(value: unknown, base: unknown, path: string): unknown {
  if (sameData(value, base)) return undefined;
  if (WHOLE.has(path) || !isPlainObject(value) || !isPlainObject(base)) return value;
  const changed: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const kept = difference(entry, base[key], path === '' ? key : `${path}.${key}`);
    if (kept !== undefined) changed[key] = kept;
  }
  const together = TOGETHER[path];
  if (together?.some((key) => key in changed)) {
    for (const key of together) if (key in value) changed[key] = value[key];
  }
  return Object.keys(changed).length === 0 ? undefined : changed;
}

const DEFAULT_HALVES = splitPrefs(DEFAULT_PREFS);

/**
 * The two halves of `prefs` with only what differs from the defaults: what is written to the
 * settings files. Reading them (`joinPrefs`, then `parsePrefs`) gives `prefs` back.
 */
export function changedHalves(prefs: Prefs): { portable: SettingsObject; machine: SettingsObject } {
  const { portable, machine } = splitPrefs(prefs);
  return {
    portable: (difference(portable, DEFAULT_HALVES.portable, '') ?? {}) as SettingsObject,
    machine: (difference(machine, DEFAULT_HALVES.machine, '') ?? {}) as SettingsObject,
  };
}
