// The public API of @ord/core: what the server, the renderer and the desktop
// shell use. Modules inside the package (and the package's own tests) import
// each other directly.
export * from './types.ts';
export * from './beatmap/types.ts';
export { BeatmapParseError, parseBeatmap } from './beatmap/parser.ts';
export * from './skin/skin-files.ts';
export * from './skin/skin-ini.ts';
export { fileIndexKey, foldName, lookupFile } from './file-names.ts';
export {
  hasControlCharacters,
  isReservedDeviceName,
  isSafeSegment,
  removeForbiddenCharacters,
  stripControlCharacters,
} from './safe-names.ts';
export type * from './api.ts';
export type * from './api-library.ts';
export type * from './api-installs.ts';
export type * from './api-bridge.ts';
export { DROP_CHANNELS } from './api-bridge.ts';
export type * from './api-operations.ts';
export type * from './api-performance.ts';
export type * from './api-export.ts';
export type * from './api-osu.ts';
export type * from './api-window.ts';
export type * from './api-layout-presets.ts';
export type * from './api-assets.ts';
export type * from './api-projects.ts';
export { MAX_PROJECT_BYTES, PROJECT_FORMAT } from './api-projects.ts';
export { isProjectId, newProjectId, playKeyOf, projectIdOfFile } from './project/ids.ts';
export { checkProjectMeta, projectNameProblem } from './project/meta.ts';
export {
  freeVersionName,
  latestVersion,
  namesOf,
  nextVersionName,
  versionNameProblem,
  versionNames,
  versionsOf,
} from './project/versions.ts';
export type * from './api-settings.ts';
export { MAX_SETTINGS_BYTES, SETTINGS_FORMAT } from './api-settings.ts';
export type * from './api-thumbnail.ts';
export { MAX_THUMBNAIL_BYTES, MAX_THUMBNAIL_NAME, THUMBNAIL_SIZES } from './api-thumbnail.ts';
export type * from './api-updates.ts';
export { UPDATE_CHECK_SETTING } from './api-updates.ts';
export { MAX_LAYOUT_PRESETS, LAYOUT_PRESET_ID } from './api-layout-presets.ts';
export { MAX_EXPORT_WARNINGS } from './api-export.ts';
export { isFinishedItem } from './export/queue-item.ts';
export { rawFrameBytes } from './export/raw-frame.ts';
export {
  BT709_LUMA,
  CB_SCALE,
  CHROMA_LEVELS,
  CHROMA_OFFSET,
  CHROMA_TAPS,
  CR_SCALE,
  LUMA_LEVELS,
  LUMA_OFFSET,
  canPackYuv,
  encoderYuvLayout,
} from './export/yuv.ts';
export type { YuvLayout } from './export/yuv.ts';
export {
  MAX_PROFILE_ENTRIES,
  MAX_PROFILE_FRAMES,
  profileCsv,
  profileSummaryText,
} from './export/profile.ts';
export type { ProfileSide } from './export/profile.ts';
export {
  LEADERBOARD_SIZE,
  MAX_BADGE_LIST,
  MAX_PICTURES_PER_REQUEST,
  TOP_PLAYS_SIZE,
  OSU_API_DOWNLOAD_INTERVAL_MS,
  OSU_API_REQUESTS_PER_MINUTE,
} from './api-osu.ts';
export {
  isWebsitePictureUrl,
  websitePictureKind,
  websitePictureMaxBytes,
} from './osu-api/picture-url.ts';
export type { WebsitePictureKind } from './osu-api/picture-url.ts';
export { parseScoreLink } from './osu-api/score-link.ts';
export * from './export/job.ts';
export { readExportLoudness } from './export/loudness.ts';
export type { ExportLoudness } from './export/loudness.ts';
export { PLAY_TAIL_MS } from './edit/play-facts.ts';
export type { FailureStyle, PlayExtent } from './edit/play-facts.ts';
export { fillGains, gainAt, minCurve, rampDown, rampUp } from './edit/gain-curve.ts';
export type { GainCurve } from './edit/gain-curve.ts';
export * from './scene-kinds.ts';
export * from './export/frame-clock.ts';
export * from './export/frame-steps.ts';
export * from './export/file-name.ts';
export { clampUnit } from './math.ts';
export { formatClockTime, localDateToken } from './text.ts';
export { formatTemplate, hasTokens, tokensFor } from './text-template.ts';
export type { TextPurpose, TextToken, TextValues } from './text-template.ts';
export { localUtcOffset, modsToken, playFileNameValues } from './export/play-file-name.ts';
export { jobDifficulty, jobReplay } from './export/job-library.ts';
export { MAX_TEMPLATE_LENGTH } from './export/check-job-parts.ts';
export { checkExportJob } from './export/validate.ts';
export type { ExportOnline } from './export/online.ts';
export { parseExportJob } from './export/parse-job.ts';
export { findOfflineMedia, offlineWarning } from './export/offline-media.ts';
export type { OfflineMedia } from './export/offline-media.ts';
export { jobElements } from './export/job-elements.ts';
export { isIpcChannel, isIpcEventName, isPlainObject } from './api.ts';
export {
  DEFAULT_SKIN_ID,
  builtinSkinId,
  findListed,
  formatLibraryId,
  isLocalSource,
  parseLibraryId,
} from './library/ids.ts';
export { ordUrl, replayUrl } from './library/ord-url.ts';
export { isMd5Hex } from './field-checks.ts';
export { LOCAL_SOURCES, OPENABLE_FOLDERS } from './api-installs.ts';

export * from './beatmap/difficulty.ts';
export { beatmapTempo, mainBpm } from './beatmap/bpm.ts';
export type { BeatLengthPoint } from './beatmap/bpm.ts';
export type * from './objects/types.ts';
export { PLAYFIELD_CENTRE, PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from './objects/playfield.ts';
export { processBeatmap } from './objects/process.ts';
export { lastObjectEndTime } from './objects/end-time.ts';
export { pathAngleAt } from './objects/slider-path.ts';
export {
  sliderProgressAt,
  sliderReverseArrowAngle,
  sliderStackedPositionAtProgress,
} from './objects/slider.ts';
export { comboColourOf, resolveComboColours } from './objects/combo.ts';

export * from './mods.ts';
export type * from './rules/types.ts';
export * from './rules/results.ts';
export { approximateMods, createRules, unsupportedMods, unverifiedMods } from './rules/create.ts';
export { computeGrade } from './rules/stable/scoring.ts';
export {
  REPLAY_RANKS,
  formatAccuracy,
  formatStars,
  gradeLetter,
  isReplayRank,
  rankOfGrade,
  replayAccuracy,
  replayHitCounts,
  shownStars,
} from './grades.ts';
export { gradeColour } from './grade-colors.ts';
export { starColor, starTextColor } from './star-colors.ts';
export type * from './game/types.ts';
export { Game, createGame, skipTargetTime } from './game/game.ts';
export { countdownSections } from './game/countdown-sections.ts';
export type { CountdownSection } from './game/countdown-sections.ts';
export { framesFromInputs } from './game/frames.ts';
export { beatmapEndTime, lastObjectEnd, playableLength } from './game/playback.ts';
export { framesWithUpdates } from './game/updates.ts';
export type { FrameIterator, FrameSequence } from './game/updates.ts';
export { generateAutoInputs } from './auto/auto.ts';
export { AUTO_CURSOR_STYLES, AUTO_KEY_STYLES, normalizeAutoCursor } from './auto/auto-cursor.ts';
export type { AutoCursorStyle, AutoKeyStyle, NormalizedAutoCursor } from './auto/auto-cursor.ts';
export {
  NATURAL_PRESETS,
  NATURAL_PRESET_IDS,
  naturalAnticipation,
  sameNaturalTuning,
  withNaturalAnticipation,
} from './auto/natural/presets.ts';
export type { NaturalPresetId } from './auto/natural/presets.ts';
export {
  NATURAL_LIMITS,
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_PLAYERS,
  NATURAL_TUNING_RANGES,
  NATURAL_WAIT_KINDS_PLAYERS,
} from './auto/natural/tuning.ts';
export type { NaturalTuning, NaturalTuningScalar } from './auto/natural/tuning.ts';
export type * from './replay/types.ts';
export { parseOsr } from './replay/osr.ts';
export { ReplayParseError } from './replay/reader.ts';
export { replayFrames } from './replay/frames.ts';
export { replayContinuesAfterFail, replayRulesOptions } from './replay/rules-options.ts';
export { assistedFrames } from './assist/assist.ts';
export type * from './hud/play-record.ts';
export type { ValueEntry } from './hud/value-record.ts';
export { recordPlay } from './hud/play-record.ts';
export type * from './hud/key-record.ts';
export { autoKeyFrames, keyOverlayFrames, recordKeys } from './hud/key-record.ts';
export { comboBreaksOf, failTime } from './game/combo-breaks.ts';
export type { KeyState } from './hud/hud-values.ts';
export {
  NO_KEYS,
  countsAt,
  hitErrorAverageAt,
  keyStateAt,
  recentHits,
  unstableRate,
} from './hud/hud-values.ts';
export * from './widgets/widget-data.ts';
export { keyBpmAt } from './widgets/key-bpm.ts';
export { leaderboardMoments } from './widgets/leaderboard-moments.ts';
export * from './widgets/leaderboard-filter.ts';
export { mergeLeaderboards, rankingOrder } from './widgets/leaderboard-merge.ts';
export { isLeaderboardFilterKey } from './style-pack/leaderboard-filter-options.ts';
export * from './scenes/scene-data.ts';
export {
  MIN_STRAIN_SECTIONS,
  agoText,
  scoreRow,
  strainCurve,
  strainPoints,
  thisPlayRow,
  topPlaysNow,
} from './scenes/scene-charts.ts';
export type { TopPlayRow } from './scenes/scene-charts.ts';
export { scenePictureUrls } from './scenes/scene-pictures.ts';
export { countUpText } from './style-pack/run/text-functions.ts';
export {
  BUILTIN_ELEMENTS,
  LAYOUT_RECT_LIMITS,
  MAX_ADDED_ELEMENTS,
  MAX_ELEMENT_NAME,
  defaultLayout,
  placedBuiltin,
} from './layout/layout.ts';
export type { PlacedElement, VideoLayout } from './layout/layout.ts';
export { checkVideoLayout } from './layout/check-layout.ts';
export { resolveLayout } from './layout/resolve-layout.ts';
export { ANCHORS, REFERENCE_FRAME, referenceScale, toFrameRect } from './layout/resolution.ts';
export type { Anchor, LayoutRect } from './layout/resolution.ts';
export { ELEMENT_TYPES, ELEMENT_TYPE_INFO, VIDEO_SCENES } from './styles/element-types.ts';
export type { ElementType, StyledType, VideoScene } from './styles/element-types.ts';
export { defaultOptions, resolveOptions } from './styles/option-schema.ts';
export type { OptionSpec, OptionValue, OptionValues } from './styles/option-schema.ts';
export { BUILTIN_STYLES } from './style-pack/builtin-styles.ts';
export {
  STYLE_ID,
  createStyleRegistry,
  registryWithPacks,
  resolveStyle,
} from './styles/registry.ts';
export type { StyleDefinition, StyleRegistry, StyleWarning } from './styles/registry.ts';
export {
  STYLE_ENTRY_LIMITS,
  STYLE_PACK_FILE_EXTENSION,
  STYLE_PACK_JSON_NAME,
  fontBytesMatch,
  styleArchiveProblem,
  styleEntryKind,
} from './style-pack/archive.ts';
export { isEnabled } from './style-pack/evaluate.ts';
export { PackBeatmap } from './style-pack/run/beatmap-facts.ts';
export { buildPackPlayData, LazyPackPlay, PackPlayData } from './style-pack/run/play-data.ts';
export type { ListHistory, ListHistorySource } from './style-pack/run/play-data.ts';
export { performanceTrackSources } from './style-pack/run/performance-tracks.ts';
export { FrameScope } from './style-pack/run/frame-scope.ts';
export { evaluateFrame } from './style-pack/run/frame.ts';
export { ALIGN_SHARE, lineShift } from './style-pack/run/text-lines.ts';
export type { TextMeasurer, TextMetrics, TextRun } from './style-pack/run/text-measure.ts';
export type {
  FrameNode,
  FrameGlow,
  FrameOutline,
  FrameShadow,
  FrameStroke,
  ImageFrame,
  Paint,
  PolygonFrame,
  Radii,
  RectFrame,
  EllipseFrame,
  TextFrame,
  TextPlate,
} from './style-pack/run/frame-types.ts';
export { compilePack } from './style-pack/run/program.ts';
export type { PackProgram } from './style-pack/run/program.ts';
export { scenePlayData } from './style-pack/run/scene-play.ts';
export { sceneValues } from './style-pack/run/scene-values.ts';
export { radialLayout, radialRadius, stopPositions } from './style-pack/run/gradient-geometry.ts';
export type { RadialLayout } from './style-pack/run/gradient-geometry.ts';
export { STATUS_FACTS, thumbnailValues } from './style-pack/run/thumbnail-values.ts';
export { sceneClock, sceneTimingOf } from './style-pack/scene-timing.ts';
export type { ResolvedSceneTiming, SceneClock } from './style-pack/scene-timing.ts';
export { themeColour, themeTones, themeValues } from './style-pack/run/theme-values.ts';
export { colourNumber, colourOfHex, mixRgb } from './style-pack/run/values.ts';
export type {
  Colour,
  Gradient,
  ImageRef,
  Item,
  LinearGradient,
  RadialGradient,
  Value,
} from './style-pack/run/values.ts';
export { STYLE_PACK_LIMITS } from './style-pack/limits.ts';
export { packStyleDefinition } from './style-pack/pack-style.ts';
export { BUILTIN_PACKS } from './style-pack/builtin/index.ts';
export type { StylePackError } from './style-pack/pack-context.ts';
export type { SceneTiming, StylePackManifest } from './style-pack/types.ts';
export { formatStylePackError, validateStylePack } from './style-pack/validate.ts';
export type { ValidatedStylePack } from './style-pack/validate.ts';
export type {
  InstalledStylePack,
  StylePackChannels,
  StylePackInstallPreview,
  StylePackRelation,
} from './api-style-packs.ts';
export type { FontRole } from './theme/theme.ts';
export {
  CLASSIC_THEME,
  FONT_IDS,
  FONT_ROLES,
  checkComponentTheme,
  classicThemeWithAccent,
} from './theme/theme.ts';
export { applyBuiltinLayoutPreset } from './layout-preset/builtin-layout-preset.ts';
export { BUILTIN_LAYOUT_PRESETS } from './layout-preset/builtin-layout-presets.ts';
export {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_LIMITS,
  LAYOUT_PRESET_PARTS,
} from './layout-preset/layout-preset.ts';
export type {
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetPart,
  LayoutPresetParts,
  LayoutPresetStylePack,
} from './layout-preset/layout-preset.ts';
export { checkLayoutPreset } from './layout-preset/check-layout-preset.ts';
export { packingBlock, packingBlockText, planPacking } from './layout-preset/packing.ts';
export { readLayoutPresetJson } from './layout-preset/read-layout-preset.ts';
export {
  LAYOUT_PRESET_FILE_EXTENSION,
  LAYOUT_PRESET_JSON_NAME,
  MAX_COMPRESSION_RATIO,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryHash,
  assetEntryName,
  shownName,
  stylePackEntryName,
} from './layout-preset/archive.ts';
export type { ArchiveEntry } from './layout-preset/archive.ts';
export {
  applyLayoutPresetToJob,
  packStyleIds,
  partsAssetHashes,
  layoutPresetWithParts,
  skinByName,
} from './layout-preset/layout-preset-parts.ts';
export { layoutPresetChanges, sameData } from './layout-preset/layout-preset-changes.ts';
export type { LayoutPresetChange } from './layout-preset/layout-preset-changes.ts';
export { assetTypeOfBytes } from './asset-magic.ts';
export { jobAssetHashes, jobAssetTypes } from './layout/layout-assets.ts';
export type { AssetUsers } from './layout/layout-assets.ts';
export { MAX_ASSETS } from './asset-refs.ts';
export {
  ASSET_KEY,
  ASSET_TYPES,
  LINK_KEY,
  SHA256_HEX,
  assetKeysIn,
  checkAssetRefs,
  isLinkKey,
} from './asset-refs.ts';
export type { AssetRef, AssetType, AvatarRef, PictureRef } from './asset-refs.ts';
export {
  IMAGE_LIMITS,
  IMAGE_TYPES,
  ImageProblem,
  animationFrameAt,
  checkImageLimits,
} from './images/image-info.ts';
export type { ImageInfo, ImageType } from './images/image-info.ts';
export { imageSizeProblem, probeImage, readImage } from './images/probe.ts';
export { pngScanlines, readPng } from './images/png.ts';
export { VIDEO_TYPES, VideoProblem } from './media/video-info.ts';
export { inspectMedia } from './media/inspect.ts';
export { groupD8Of, orientationMatrix, swapsSides } from './media/orientation.ts';
export type {
  ImportDone,
  ImportProgress,
  ImportStage,
  LinkState,
  MediaChannels,
  MediaImportItem,
  MediaJudgePrefs,
  MediaStatus,
  RelinkCandidate,
} from './api-media.ts';
export {
  MAX_PEAK_WINDOWS,
  PEAKS_PER_WINDOW,
  PEAK_FRAMES,
  emptyPeaksFile,
  flagAt,
  parsePeaksFile,
  peaksAt,
  peaksBytes,
  windowPeaks,
} from './media/index-file/peaks-file.ts';
export type { PeaksFile } from './media/index-file/peaks-file.ts';
export { buildMediaIndex } from './media/index-file/build.ts';
export { MEDIA_LIMITS, spaceMargin } from './media/limits.ts';
export {
  SOUND_WINDOW_FRAMES,
  soundEndFrame,
  soundFirstFrame,
  soundWindowCount,
} from './media/index-file/window-size.ts';
export { frameInPage, frameLocation, headerLength, parseHeader } from './media/index-file/file.ts';
export { FLAG_START, RECORD_BYTES } from './media/index-file/format.ts';
export type {
  MediaIndexHeader,
  PageEntry,
  SoundIndexTrack,
  VideoIndexTrack,
} from './media/index-file/format.ts';
export { parseRecords, videoPageOf } from './media/index-file/pages.ts';
export type { RecordPage, VideoPage } from './media/index-file/pages.ts';
export { fromBase64, toBase64 } from './media/index-file/base64.ts';
export { isHdrVideo, judgeMedia } from './media/judge.ts';
export type { JudgeEnv } from './media/judge.ts';
export { BITS_PER_PIXEL } from './media/estimate.ts';
export { NO_FFMPEG_MEDIA } from './media/capabilities.ts';
export type { FfmpegMediaSupport } from './media/capabilities.ts';
export type { MediaFacts, Orientation, SoundFacts, VideoFacts } from './media/facts.ts';
export type {
  ConvertQuality,
  LinkMode,
  MediaFact,
  MediaInspection,
  MediaJudgement,
  SoundChoice,
  Verdict,
} from './media/inspection.ts';
export { AUDIO_LIMITS, AUDIO_TYPES, AudioProblem, SOUND_TYPES } from './sound/audio-info.ts';
export type { AudioInfo } from './sound/audio-info.ts';
export { readAudio } from './sound/probe.ts';
export { declareReorderFor } from './media/h264-reorder.ts';
export type { DeclaredReorder } from './media/h264-reorder.ts';
export type { PngPixels } from './images/png.ts';
export type { ComponentTheme, FontId } from './theme/theme.ts';
export type * from './thumbnail/design.ts';
export { keptThumbnailDesign, thumbnailAssetHashes } from './thumbnail/check-design.ts';
export { fitElement } from './thumbnail/ranges.ts';
export { checkThumbnailSource } from './thumbnail/check-source.ts';
export { THUMBNAIL_TEMPLATES, templateDesign } from './thumbnail/templates.ts';
export { THUMBNAIL_FRAME, THUMBNAIL_LIMITS } from './thumbnail/design.ts';
export {
  THUMBNAIL_TYPE_NAMES,
  applyTemplate,
  isUserElement,
  newElement,
  newElementId,
  resetElement,
} from './thumbnail/edit.ts';
export type { AddableThumbnailType } from './thumbnail/edit.ts';
export {
  badgeText,
  beatmapFacts,
  fixedPlayTokens,
  replayFacts,
  sceneFacts,
  statusKind,
  statusToken,
  thumbnailData,
} from './thumbnail/thumbnail-data.ts';
export type {
  BeatmapIds,
  StatusKind,
  ThumbnailData,
  ThumbnailFacts,
} from './thumbnail/thumbnail-data.ts';
export {
  DEFAULT_YOUTUBE_TEMPLATES,
  checkYoutubeTemplates,
  youtubeText,
} from './thumbnail/youtube-text.ts';
export type { YoutubeTemplates, YoutubeText } from './thumbnail/youtube-text.ts';
export {
  DEFAULT_SCENE_STYLE,
  builtinSceneChoices,
  resolveSceneLooks,
  sceneStyleTemplate,
} from './scenes/scene-styles.ts';
export type { SceneStyle } from './scenes/scene-styles.ts';
export type { SceneChoice } from './scenes/scene-styles.ts';
export { sceneSettleAt, sceneStyleTiming } from './scenes/scene-style-timing.ts';
export { SAMPLE_SCENE_DATA } from './scenes/sample-scene-data.ts';
export {
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_LIMITS,
  PROJECT_ARCHIVE_VERSION,
  PROJECT_BEATMAP_SET_NAME,
  PROJECT_FILE_EXTENSION,
  PROJECT_JSON_NAME,
  PROJECT_REPLAY_NAME,
  checkProjectArchive,
  projectArchiveFilesProblem,
  projectArchiveProblem,
} from './project/archive.ts';
export type { ProjectArchive } from './project/archive.ts';
