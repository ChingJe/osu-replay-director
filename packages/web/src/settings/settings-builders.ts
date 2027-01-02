/**
 * The builders of the settings' rows: which module builds the controls of each row, when a row is
 * left out, and the icons of the categories.
 */

import { mediaLibraryControl } from './asset-rows.ts';
import { askBeforeDeletingControl } from './delete-rows.ts';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import { apiAdds } from './api-adds.ts';
import { apiControl } from './api-wizard.ts';
import {
  arcControl,
  audioOffsetControl,
  autoCursorControl,
  automaticCursorSizeControl,
  backdropControl,
  backgroundDimControl,
  beatmapStoryboardControl,
  beatmapVideoControl,
  cursorSizeControl,
  ignoreBeatmapControl,
  detailSideControl,
  hit300Control,
  listStyleControl,
  modeControl,
  skinControl,
  skipIntroControl,
  themeControl,
  volumeControl,
  volumeKeysControl,
} from './look-rows.ts';
import type { SettingsContext } from './settings-context.ts';
import { SETTING_ROWS } from './setting-rows.ts';
import type { SettingRow, SettingsCategory } from './setting-rows.ts';
import { shortcutSearchText, shortcutsControl } from './shortcut-rows.ts';
import { tutorialsControl, tutorialsSearchText } from './tutorial-rows.ts';
import {
  cacheFolderControl,
  logsFolderControl,
  dataFolderControl,
  locationControl,
  privacyControl,
  sourceControl,
  usageControl,
  versionControl,
} from './system-rows.ts';
import {
  apiRefreshControl,
  autoLoadLeaderboardControl,
  sayWebsiteMissingControl,
} from './online-rows.ts';
import { isApiUsable } from '../playback/api-usable.ts';
import { updateCheckControl } from './update-rows.ts';
import {
  ffmpegThreadsControl,
  libraryPicturesControl,
  previewRateControl,
  previewRateNote,
  studioMemoryControl,
} from './performance-rows.ts';
import { importVideosControl, importVideosNote } from './import-rows.ts';
import { libraryUseControl, settingsFileControl } from './portability-rows.ts';
import {
  followAppliedControl,
  ownCursorReason,
  ownRulesReason,
  ownSkinReason,
  startControlOf,
} from './start-rows.ts';
import {
  audioCodecControl,
  codecControl,
  hardwareControl,
  encoderControl,
  exportNoticeControl,
  fileNameControl,
  ffmpegControl,
  fpsControl,
  introMusicControl,
  loudnessControl,
  motionBlurControl,
  outputFolderControl,
  qualityControl,
  resolutionControl,
  usesFfmpeg,
  youtubeFilesControl,
} from './video-rows.ts';
import {
  mediaLinkControl,
  mediaAskOnDropControl,
  mediaPictureControl,
  mediaQualityControl,
  mediaSoundsControl,
} from './media-rows.ts';

export const CATEGORY_ICONS: Readonly<Record<SettingsCategory, IconName>> = {
  general: 'settings',
  folders: 'folder',
  library: 'folder-open',
  media: 'image',
  api: 'key-round',
  appearance: 'sliders-horizontal',
  playback: 'play',
  video: 'film',
  performance: 'gauge',
  tutorials: 'book-open',
  shortcuts: 'keyboard',
  privacy: 'lock',
};

type Builder = (ctx: SettingsContext) => HTMLElement;

/** Each row's controls; a row whose `shown` says no is left out (the codec with ffmpeg, say). */
export const BUILDERS: Readonly<
  Record<
    string,
    {
      build: Builder;
      shown?: (ctx: SettingsContext) => boolean;
      /** The line under the row's name, when it depends on the settings. */
      describe?: (ctx: SettingsContext) => (Node | string)[];
      /** Why the row's controls are off now (shown as the tip of its name); null when they are not. */
      off?: (ctx: SettingsContext) => string | null;
    }
  >
> = {
  version: { build: versionControl },
  'data-folder': { build: dataFolderControl },
  'cache-folder': { build: cacheFolderControl },
  'logs-folder': { build: logsFolderControl },
  'update-check': { build: updateCheckControl },
  'api-refresh': { build: apiRefreshControl },
  stable: { build: (ctx) => sourceControl(ctx, 'stable') },
  lazer: { build: (ctx) => sourceControl(ctx, 'lazer') },
  'read-only': {
    build: () => el('span', { class: 'setting-lock faint' }, [icon('lock'), 'Always']),
  },
  'library-location': { build: locationControl },
  'library-use': { build: libraryUseControl },
  'import-beatmap-videos': { build: importVideosControl, describe: importVideosNote },
  'ask-before-deleting': { build: askBeforeDeletingControl },
  'settings-file': { build: settingsFileControl },
  'disk-usage': { build: usageControl },
  'media-library': { build: mediaLibraryControl },
  'media-link-above': { build: mediaLinkControl },
  'media-ask-on-drop': { build: mediaAskOnDropControl },
  'media-sounds': { build: mediaSoundsControl },
  'media-quality': { build: mediaQualityControl },
  'media-picture-length': { build: mediaPictureControl },
  api: { build: apiControl },
  'say-website-missing': {
    build: sayWebsiteMissingControl,
    shown: ({ data: { api } }) => api !== null && !isApiUsable(api.state),
  },
  'auto-load-leaderboard': { build: autoLoadLeaderboardControl },
  theme: { build: themeControl },
  mode: { build: modeControl },
  'list-style': { build: listStyleControl },
  'detail-side': { build: detailSideControl },
  arc: { build: arcControl },
  backdrop: { build: backdropControl },
  'start-layout-preset': { build: (ctx) => startControlOf(ctx, 'horizontal') },
  'start-vertical-layout-preset': { build: (ctx) => startControlOf(ctx, 'vertical') },
  'start-comparison-layout-preset': { build: (ctx) => startControlOf(ctx, 'comparison') },
  'follow-applied-layout-preset': { build: followAppliedControl },
  skin: { build: skinControl, off: ownSkinReason },
  'auto-cursor': { build: autoCursorControl, off: ownCursorReason },
  'show-hit300': { build: hit300Control, off: ownSkinReason },
  'background-dim': { build: backgroundDimControl },
  'cursor-size': { build: cursorSizeControl, off: ownSkinReason },
  'automatic-cursor-size': { build: automaticCursorSizeControl, off: ownSkinReason },
  'beatmap-video': { build: beatmapVideoControl },
  'beatmap-storyboard': { build: beatmapStoryboardControl },
  'skip-intro': { build: skipIntroControl, off: ownSkinReason },
  'ignore-beatmap-skin': {
    build: (ctx) => ignoreBeatmapControl(ctx, 'ignoreBeatmapSkin'),
    off: ownSkinReason,
  },
  'ignore-beatmap-colours': {
    build: (ctx) => ignoreBeatmapControl(ctx, 'ignoreBeatmapColours'),
    off: ownSkinReason,
  },
  'audio-offset': { build: audioOffsetControl },
  'ignore-beatmap-hitsounds': {
    build: (ctx) => ignoreBeatmapControl(ctx, 'ignoreBeatmapHitsounds'),
    off: ownSkinReason,
  },
  'volume-master': { build: (ctx) => volumeControl(ctx, 'master') },
  'volume-music': { build: (ctx) => volumeControl(ctx, 'music') },
  'volume-effects': { build: (ctx) => volumeControl(ctx, 'effects') },
  'volume-keys': { build: volumeKeysControl },
  encoder: { build: encoderControl },
  codec: { build: codecControl, shown: (ctx) => !usesFfmpeg(ctx) },
  hardware: { build: hardwareControl, shown: (ctx) => !usesFfmpeg(ctx) },
  ffmpeg: { build: ffmpegControl, shown: usesFfmpeg },
  resolution: { build: resolutionControl },
  fps: { build: fpsControl },
  quality: { build: qualityControl },
  'motion-blur': { build: motionBlurControl },
  'intro-music': { build: introMusicControl, off: ownRulesReason },
  'audio-codec': { build: audioCodecControl },
  loudness: { build: loudnessControl, off: ownRulesReason },
  'output-folder': { build: outputFolderControl },
  'file-name': { build: fileNameControl },
  'youtube-files': { build: youtubeFilesControl },
  'taskbar-progress': {
    build: (ctx) => exportNoticeControl(ctx, 'taskbarProgress', 'Taskbar progress'),
  },
  'flash-when-finished': {
    build: (ctx) => exportNoticeControl(ctx, 'flashWhenFinished', 'Flash when finished'),
  },
  'keep-awake': {
    build: (ctx) => exportNoticeControl(ctx, 'keepAwake', 'Keep the computer awake'),
  },
  'studio-memory': { build: studioMemoryControl },
  'library-pictures': { build: libraryPicturesControl },
  'preview-rate': { build: previewRateControl, describe: previewRateNote },
  'ffmpeg-threads': { build: ffmpegThreadsControl },
  tutorials: { build: tutorialsControl },
  shortcuts: { build: shortcutsControl },
  privacy: { build: privacyControl },
};

/** What stands under the lead of a category while `shown` says so. */
export const CATEGORY_INTROS: Partial<
  Record<SettingsCategory, { shown: (ctx: SettingsContext) => boolean; build: () => HTMLElement }>
> = {
  api: { shown: (ctx) => ctx.data.api?.state === 'notConfigured', build: apiAdds },
};

/** Text a row shows beyond its label and description, that the search also finds. */
export function searchExtra(row: SettingRow, ctx: SettingsContext): string {
  if (row.id === 'tutorials') return tutorialsSearchText(ctx);
  return row.id === 'shortcuts' ? shortcutSearchText() : '';
}

/** The rows that are shown now: those whose `shown` does not say no. */
export function visibleRows(ctx: SettingsContext): SettingRow[] {
  return SETTING_ROWS.filter((row) => BUILDERS[row.id]?.shown?.(ctx) ?? true);
}
