/**
 * What the settings ask of the main process, and what it tells: each category asks for what its
 * rows show, and the rows are built again when the answer arrives, fails or changes.
 */

import type { IpcEventName, IpcEvents } from '@ord/core';
import { call, onEvent } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { readMediaLibrary } from './asset-rows.ts';
import { askForSkins } from '../skin/absent-skins.ts';
import type { SettingsCategory } from './setting-rows.ts';
import type { SettingsContext, SettingsRequest } from './settings-context.ts';
import { GREYED_ROWS } from './start-rows.ts';
import { findFfmpeg, usesFfmpeg } from './video-rows.ts';

const LAYOUT_PRESET_ROWS = [
  'start-layout-preset',
  'start-vertical-layout-preset',
  'start-comparison-layout-preset',
  ...GREYED_ROWS,
];

/**
 * Returns what asks for the data of a category (with `again`, also for what failed before);
 * starts listening to what the main process tells.
 */
export function startSettingsLoader(
  ctx: SettingsContext,
): (next: SettingsCategory, again?: boolean) => void {
  const { data, signal, refreshRow } = ctx;
  const loaded = new Set<SettingsRequest>();
  /** Reads the user's layout presets, for the list of the layout preset new projects start from. */
  const readLayoutPresets = (): void => {
    call('layoutPresets.list', {})
      .then((layoutPresets) => {
        if (signal.aborted) return;
        data.layoutPresets = layoutPresets;
        for (const id of LAYOUT_PRESET_ROWS) refreshRow(id);
      })
      .catch((error: unknown) => {
        data.failures.set('layout-presets', describeError(error));
        ctx.report(error);
      });
  };
  /** Asks once for what `next`'s rows show (everything when searching would be too much). */
  function load(next: SettingsCategory, again = false): void {
    const once = (key: SettingsRequest, run: () => void): void => {
      if (loaded.has(key) && !(again && data.failures.has(key))) return;
      loaded.add(key);
      data.failures.delete(key);
      run();
    };
    const fetch = <T>(
      key: SettingsRequest,
      request: Promise<T>,
      apply: (value: T) => void,
      rows: readonly string[],
    ): void => {
      request
        .then((value) => {
          if (signal.aborted) return;
          apply(value);
          for (const id of rows) refreshRow(id);
        })
        .catch((error: unknown) => {
          if (signal.aborted) return;
          data.failures.set(key, describeError(error));
          for (const id of rows) refreshRow(id);
          ctx.report(error);
        });
    };
    // Video export only takes the platform for its FFmpeg hint, and no row there says that it failed.
    if (next === 'general' || (next === 'video' && !loaded.has('app')))
      once('app', () =>
        fetch('app', call('app.info', {}), (app) => (data.app = app), [
          'version',
          'data-folder',
          'cache-folder',
          'ffmpeg',
        ]),
      );
    if (next === 'library' || next === 'general') {
      once('location', () =>
        call('library.location', {})
          .then((location) => {
            data.location = location;
          })
          .catch((error: unknown) => {
            data.failures.set('location', describeError(error));
          })
          .finally(() => {
            refreshRow('library-location');
            refreshRow('library-use');
            refreshRow('data-folder');
          }),
      );
    }
    if (next === 'general' || next === 'privacy') {
      once('updates', () =>
        fetch('updates', call('updates.status', {}), (updates) => (data.updates = updates), [
          'update-check',
          'privacy',
        ]),
      );
    }
    if (next === 'library') {
      once('usage', () =>
        fetch('usage', call('storage.usage', {}), (usage) => (data.usage = usage), ['disk-usage']),
      );
      once('media-library', () =>
        fetch('media-library', readMediaLibrary(), (totals) => (data.mediaLibrary = totals), [
          'media-library',
        ]),
      );
    }
    if (next === 'folders')
      once('sources', () =>
        fetch('sources', call('sources.status', {}), (statuses) => (data.statuses = statuses), [
          'stable',
          'lazer',
        ]),
      );
    if (next === 'api' || next === 'privacy')
      once('api', () =>
        fetch('api', call('osuApi.status', {}), (api) => (data.api = api), ['api', 'privacy']),
      );
    if (next === 'playback')
      once('skins', () =>
        fetch(
          'skins',
          Promise.all([call('library.listSkins', {}), askForSkins([ctx.prefs().skinId])]),
          ([skins, found]) => {
            data.skins = skins;
            data.skinsFound = found;
          },
          ['skin'],
        ),
      );
    // The layout preset new projects start from is chosen in Playback, and has its say in two
    // rows of Video export.
    if (next === 'playback' || next === 'video') once('layout-presets', readLayoutPresets);
    if (next === 'video' && usesFfmpeg(ctx))
      once('ffmpeg', () => findFfmpeg(ctx, () => call('ffmpeg.status', {})));
  }

  const listen = <K extends IpcEventName>(
    name: K,
    apply: (payload: IpcEvents[K]) => void,
    rows: readonly string[],
  ): void => {
    const stop = onEvent(window.ord, name, (payload) => {
      apply(payload);
      for (const id of rows) refreshRow(id);
    });
    signal.addEventListener('abort', stop);
  };
  listen('sources.changed', ({ statuses }) => (data.statuses = statuses), ['stable', 'lazer']);
  listen('layoutPresets.changed', () => readLayoutPresets(), []);
  listen('osuApi.changed', (status) => (data.api = status), ['api', 'privacy']);

  return load;
}
