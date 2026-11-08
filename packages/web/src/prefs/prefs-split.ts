/**
 * Which of the prefs go with the user and which stay on this computer. The portable ones are
 * kept in the library folder (and can be exported); the others in the application's settings
 * folder:
 *
 * - portable: the skin, Auto's setup, the 300 judgements, the interface's theme and layout, the
 *   player's look, the export defaults (the resolution, rules, scenes and file name template),
 *   the shortcut keys, and the layout preset new projects start from;
 * - this computer's: the volume, whether the library plays a preview of the selected song and
 *   loads leaderboards by itself, the library screen's tab, filter, sorts and selection, the
 *   studio's panel sizes, the preview's audio offset, the encoder (what the computer can
 *   encode) and the output folder.
 *
 * The two halves have the shape of the prefs, each with only its fields; reading puts them
 * together again.
 */

import type { SettingsObject } from '@ord/core';
import type { Prefs } from './prefs.ts';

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
      timeline: exported.timeline,
      scenes: exported.scenes,
      rangeFade: exported.rangeFade,
    },
    shortcuts: prefs.shortcuts,
    keymap: prefs.keymap,
  };
  const machine: SettingsObject = {
    volume: prefs.volume,
    library: prefs.library,
    songSelect: prefs.songSelect,
    studio: prefs.studio,
    playback: { audioOffsetMs: playback.audioOffsetMs },
    export: {
      video: { encoder: exported.video.encoder },
      output: { folder: exported.output.folder },
    },
  };
  return { portable: plain(portable), machine: plain(machine) };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `base` with the objects of `over` laid over its own, level by level; other values replace. */
function overlay(base: unknown, over: unknown): unknown {
  if (!isObject(base) || !isObject(over)) return over === undefined ? base : over;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) merged[key] = overlay(base[key], value);
  return merged;
}

/** The prefs' stored form, put together from its two halves (either may be missing). */
export function joinPrefs(portable: unknown, machine: unknown): unknown {
  return overlay(portable ?? {}, machine ?? {});
}
