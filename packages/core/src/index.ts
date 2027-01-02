// The public API of @ord/core: what the server, the renderer and the desktop
// shell use. Modules inside the package (and the package's own tests) import
// each other directly.
export * from './types.ts';
export * from './beatmap/types.ts';
export { BeatmapParseError, parseBeatmap } from './beatmap/parser.ts';
export { BeatmapTooLargeError, MAX_SLIDER_POINTS } from './objects/slider-limit.ts';
export { decodeStoryboard } from './storyboard/decode.ts';
export { animationFramePath, storyboardFileName } from './storyboard/file-name.ts';
export { hasEpilepsyWarning } from './storyboard/epilepsy-warning.ts';
export { LivingIndex } from './storyboard/living.ts';
export { drawnPartOf, storyboardContents } from './storyboard/parts.ts';
export type { StoryboardContents, StoryboardPart } from './storyboard/parts.ts';
export { layerShown, passingAt, storyboardFailingSpans } from './storyboard/passing.ts';
export { storyboardReplacesBackground } from './storyboard/replaces-background.ts';
export { createSpriteState, spriteStateAt } from './storyboard/state.ts';
export { triggerScheduleOf } from './storyboard/fires.ts';
export type { PlayedSound, PlayTriggerEvents, TriggerSchedule } from './storyboard/fires.ts';
export type { PlayedSample } from './storyboard/trigger-names.ts';
export type { Storyboard, StoryboardObject } from './storyboard/types.ts';
export * from './skin/skin-files.ts';
export * from './skin/mod-icons.ts';
export * from './skin/skin-ini.ts';
export { isLaterVersion, isNewerFile, madeByNewer } from './newer-version.ts';
export { fileIndexKey, foldName, lookupFile, pathsToFileNames } from './file-names.ts';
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
export { isWindowBackground } from './api-window.ts';
export type { WindowLook } from './api-window.ts';
export type * from './api-layout-presets.ts';
export type * from './api-assets.ts';
export type * from './api-projects.ts';
export type { ReplayPlay } from './library/project-play.ts';
export { MAX_PROJECT_BYTES, PROJECT_FORMAT } from './api-projects.ts';
export { isProjectId, newProjectId, playKeyOf, projectIdOfFile } from './project/ids.ts';
export { checkProjectMeta, playsOfNewerMeta, projectNameProblem } from './project/meta.ts';
export { playsOfProject, samePlays } from './project/plays.ts';
export {
  freeVersionName,
  defaultVersion,
  latestOfShape,
  savedByNewer,
  shapeOfVersion,
  comparisonVersionName,
  opponentChangedName,
  verticalVersionName,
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
export {
  API_REFRESH_CHOICES_MS,
  API_REFRESH_SETTING,
  isAnswerCurrent,
  DEFAULT_API_REFRESH_MS,
  parseApiRefreshMs,
} from './api-refresh.ts';
export type { ApiAnswerKind } from './api-refresh.ts';
export {
  DEFAULT_EXPORT_NOTICES,
  EXPORT_NOTICES_SETTING,
  parseExportNotices,
} from './api-export-notices.ts';
export type { ExportNotices } from './api-export-notices.ts';
export { MAX_LAYOUT_PRESETS, LAYOUT_PRESET_ID } from './api-layout-presets.ts';
export {
  EXPORT_PAGE_ANSWER_MS,
  EXPORT_VIDEO_STALL_MS,
  EXPORT_WEBSITE_WAIT_MS,
  MAX_EXPORT_WARNINGS,
  cappedWarnings,
} from './api-export.ts';
export { usableEncoders } from './usable-encoders.ts';
export { hasUnnamedVideo, isFinishedItem, isUnfinishedItem } from './export/queue-item.ts';
export {
  EMPTY_RUN,
  endedSince,
  followRun,
  progressShare,
  runIsOver,
  runShare,
  withRunProgress,
} from './export/queue-run.ts';
export type { QueueRun, RunItem } from './export/queue-run.ts';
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
  MAX_READ_GROUP_LENGTH,
  MAX_READ_WITHIN_MS,
  PLAYER_COPY_PICTURES,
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
export type { PlayExtent } from './edit/play-facts.ts';
export { fillLevel } from './edit/audio-levels.ts';
export { fillGains, gainAt, minCurve, rampDown, rampUp } from './edit/gain-curve.ts';
export type { GainCurve } from './edit/gain-curve.ts';
export * from './scene-kinds.ts';
export * from './export/frame-clock.ts';
export * from './export/frame-steps.ts';
export * from './export/file-name.ts';
export { clampUnit, lastIndexAtOrBefore, partitionPoint } from './math.ts';
export { formatClockTime, formatWholeNumber, localDateToken, trimEndOf } from './text.ts';
export { countToken, placeToken, ppToken, starsToken } from './play-tokens.ts';
export { STATUS_TEXT, statusKind, statusToken } from './text-status.ts';
export type { StatusFacts, StatusKind } from './text-status.ts';
export { formatTemplate, hasTokens, tokensFor } from './text-template.ts';
export type { TextPurpose, TextToken, TextValues } from './text-template.ts';
export { localUtcOffset, playFileNameValues } from './export/play-file-name.ts';
export { jobDifficulty, jobReplay } from './export/job-library.ts';
export { jobPlays, messageNaming, messageOfPlay } from './export/job-plays.ts';
export { jobStyles } from './export/job-packs.ts';
export { MAX_TEMPLATE_LENGTH } from './export/check-job-parts.ts';
export { checkExportJob } from './export/validate.ts';
export type { ExportBoard, ExportOnline } from './export/online.ts';
export { checkUser as checkOsuUser } from './export/online.ts';
export {
  MAX_KEPT_BOARDS,
  MAX_KEPT_PICTURES,
  isKeptPlayer,
  keptBoardKey,
  readKeptWebsite,
} from './export/kept-website.ts';
export type {
  KeptBoard,
  KeptOfPlay,
  KeptOfPlayer,
  KeptPart,
  KeptPlayer,
  KeptWebsite,
} from './export/kept-website.ts';
export { parseExportJob } from './export/parse-job.ts';
export {
  MAX_YOUTUBE_TEXT,
  YOUTUBE_FILES_KEPT,
  YOUTUBE_FILE_EXTENSIONS,
  withYoutubeFiles,
  youtubeExtensions,
  youtubeFileText,
} from './export/youtube-files.ts';
export type { YoutubeFiles, YoutubeFilesKept } from './export/youtube-files.ts';
export { findOfflineMedia, offlineWarning } from './export/offline-media.ts';
export type { OfflineMedia } from './export/offline-media.ts';
export { CHOOSE_OSU_AGAIN, NO_FFMPEG, isIpcChannel, isPlainObject } from './api.ts';
export {
  DEFAULT_SKIN_ID,
  builtinSkinId,
  findByHash,
  findListed,
  formatLibraryId,
  isLocalSource,
  parseLibraryId,
  replayHashOf,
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
  REPLAY_GRADES,
  formatAccuracy,
  gradeLetter,
  isReplayGrade,
  replayGradeOf,
  replayAccuracy,
  replayHitCounts,
} from './grades.ts';
export { gradeColour } from './grade-colors.ts';
export { formatStars, shownStars, starColor, starTextColor } from './star-colors.ts';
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
export { parseOsr, readOsrHeader } from './replay/osr.ts';
export { ReplayParseError } from './replay/reader.ts';
export { replayFrames } from './replay/frames.ts';
export { replayContinuesAfterFail, replayRulesOptions } from './replay/rules-options.ts';
export { assistedFrames } from './assist/assist.ts';
export type * from './hud/play-record.ts';
export type { ValueEntry } from './hud/value-record.ts';
export { recordPlay } from './hud/play-record.ts';
export { hitBinsAt } from './hud/hit-bins.ts';
export type { HitBin } from './hud/hit-bins.ts';
export { recordValues } from './hud/value-record.ts';
export { lazyStandardisedScores } from './hud/standardised-score.ts';
export { valueAt } from './widgets/leaderboard-places.ts';
export type * from './hud/key-record.ts';
export { autoKeyFrames, keyOverlayFrames, recordKeys } from './hud/key-record.ts';
export { comboBreaksOf, failTime, sliderBreaksUntilFail } from './game/combo-breaks.ts';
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
export { rankText } from './widgets/leaderboard-rank.ts';
export { boardRows } from './widgets/leaderboard.ts';
export type { BoardRowEntry } from './widgets/board-row-entries.ts';
export { addedRowAtPlayEnd } from './widgets/board-row-of-play.ts';
export { playEndPlace } from './widgets/leaderboard-places.ts';
export {
  boardRowFieldsOf,
  rowFieldEditableInAny,
  topPlayFieldsOf,
} from './style-packs/row-fields.ts';
export { ROW_GRADES, rowIdOfScore } from './scores/score-rows.ts';
export * from './widgets/board-rows.ts';
export * from './widgets/local-rows.ts';
export { isRowOfPlayer } from './widgets/same-player.ts';
export type { PlayPlayer } from './widgets/same-player.ts';
export { isUploadedScore, uploadedValueFloor } from './widgets/uploaded-score.ts';
export type { PlayIdentity } from './widgets/uploaded-score.ts';
export { leaderboardMoments } from './widgets/leaderboard-moments.ts';
export * from './widgets/leaderboard-filter.ts';
export {
  beatmapFieldsOf,
  boardQueriesOf,
  boardQueryOf,
  keptByStandIn,
  playerFieldsOf,
  writesToken,
  readsBoard,
  resolveStoredOptions,
} from './scenes/stored-options.ts';
export type { BoardOwner } from './scenes/stored-options.ts';
export * from './widgets/board-query.ts';
export {
  exportBoardId,
  exportBoardKey,
  keptBoardId,
  drawnBoardOwners,
  needsLocalRows,
  placeCardIds,
  jobBoardQueries,
  withScoresFrom,
  websiteQueries,
} from './export/job-boards.ts';
export { NO_CARD_PLACES } from './export/job-boards.ts';
export type { CardPlaceJudge } from './export/job-boards.ts';
export { upgradeStoredProject } from './project-format/upgrade.ts';
export { projectWithAddedOptions } from './stored-looks/added-options.ts';
export { withoutFailureStyle } from './stored-looks/failure-style.ts';
export { DEFAULT_AUTO_PLAY } from './auto/auto-play.ts';
export type { AutoPlay } from './auto/auto-play.ts';
export {
  DEFAULT_LEADERBOARD_SIZE,
  LEADERBOARD_SIZES,
  LEADERBOARD_SIZE_KEY,
} from './widgets/leaderboard-size.ts';
export type { LeaderboardSize } from './widgets/leaderboard-size.ts';
export { fullBoardLimits, mergeLeaderboards, rankingOrder } from './widgets/leaderboard-merge.ts';
export * from './scenes/scene-data.ts';
export { sceneOnline, scenePlace } from './scenes/scene-online.ts';
export { HIDEABLE_MODS, hiddenModsOf } from './scenes/hidden-mods.ts';
export type { HideableMod } from './scenes/hidden-mods.ts';
export { beatmapValues } from './scenes/beatmap-values.ts';
export { MONTH_NAMES } from './scenes/scene-charts.ts';
export {
  cardChangesOf,
  countryNameOf,
  playerValues,
  sceneDataForCard,
  sceneDataForSecond,
} from './scenes/player-values.ts';
export type { CardChanges, PlayerPicture, PlayerValues } from './scenes/player-values.ts';
export { FILLED_PLAYER_FIELDS, filledPlayer, foundPlayerWithin } from './scenes/player-fill.ts';
export type { FoundPlayer } from './scenes/player-fill.ts';
export * from './scenes/top-plays.ts';
export {
  addedTopPlayOfPlay,
  shownTopPlays,
  shownTopPlaysFrom,
  topPlayEntries,
} from './scenes/top-plays-shown.ts';
export type { ShownTopPlay, TopPlayEntry } from './scenes/top-plays-shown.ts';
export * from './styles/player-lists.ts';
export { playerPictureValue } from './style-packs/run/player-picture.ts';
export {
  isPlainModAcronym,
  modIconRef,
  modItem,
  parseModIconId,
  withoutIconsFor,
} from './style-packs/run/mod-icon-items.ts';
export type { ModIcon, ModIconLookup } from './style-packs/run/mod-icon-items.ts';
export { scenePictureUrls, topPlayCoverUrls, topPlayRank } from './scenes/scene-pictures.ts';
export {
  ANCHORS,
  boxAfterStyleChange,
  LAYOUT_RECT_LIMITS,
  MIN_BOX_SIDE,
  REFERENCE_FRAMES,
  referenceFrameOf,
  referenceScale,
  shapeOfSize,
  toFrameRect,
} from './styles/reference-frame.ts';
export type {
  Anchor,
  BoxOnStyleChange,
  FrameShape,
  LayoutRect,
  StylePlace,
} from './styles/reference-frame.ts';
export { ELEMENT_TYPES, ELEMENT_TYPE_INFO, THUMBNAIL_TYPE } from './styles/element-types.ts';
export type { StyledType } from './styles/element-types.ts';
export * from './styles/beatmap-overrides.ts';
export * from './styles/player-overrides.ts';
export { COUNTRY_CODES } from './country-codes.ts';
export { flagRatio, flagValue } from './style-packs/run/flags.ts';
export * from './styles/picture-frame.ts';
export * from './styles/picture-framing.ts';
export { defaultOptions, resolveOptions } from './styles/option-schema.ts';
export type { OptionSpec, OptionValue, OptionValues } from './styles/option-schema.ts';
export { BUILTIN_STYLES } from './style-packs/builtin-styles.ts';
export {
  STYLE_ID,
  createStyleRegistry,
  defaultStyleId,
  registryWithPacks,
  registeredStyle,
  resolveStyle,
} from './styles/registry.ts';
export type { StyleDefinition, StyleRegistry, StyleWarning } from './styles/registry.ts';
export { boxInShape, isOfferedIn, shapeOfStyle, suitsPlays } from './styles/style-shape.ts';
export type { VideoKind } from './styles/style-shape.ts';
export { readsFinalTag } from './styles/final-tag-reads.ts';
export { clipReadsModIcons } from './styles/mod-icon-reads.ts';
export { clipDrawsSkin } from './styles/skin-reads.ts';
export {
  STYLE_ENTRY_LIMITS,
  STYLE_PACK_FILE_EXTENSION,
  STYLE_PACK_JSON_NAME,
  fontBytesMatch,
  styleArchiveProblem,
  styleJsonLimit,
  styleEntryKind,
} from './style-packs/archive.ts';
export { isEnabled } from './style-packs/evaluate.ts';
export { PackBeatmap } from './style-packs/run/beatmap-facts.ts';
export { buildPackPlayData, LazyPackPlay, PackPlayData } from './style-packs/run/play-data.ts';
export type { ListHistory, ListHistorySource } from './style-packs/run/play-data.ts';
export { performanceTrackSources } from './style-packs/run/performance-tracks.ts';
export { leaderboardPlaceSource } from './style-packs/run/place-source.ts';
export { PlaceCheck } from './style-packs/place-check.ts';
export { ALONE } from './style-packs/run/follow.ts';
export { FrameScope } from './style-packs/run/frame-scope.ts';
export { FrameLimitError, evaluateFrame } from './style-packs/run/frame.ts';
export { ALIGN_SHARE, lineShift } from './style-packs/run/text-lines.ts';
export type { TextMeasurer, TextMetrics, TextRun } from './style-packs/run/text-measure.ts';
export type {
  FrameNode,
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
} from './style-packs/run/frame-types.ts';
export { compilePack } from './style-packs/run/program.ts';
export type { PackProgram } from './style-packs/run/program.ts';
export type { PackCursor, ScopeSide } from './style-packs/run/scope.ts';
export type { SideName } from './style-packs/sided-names.ts';
export { scenePlayData } from './style-packs/run/scene-play.ts';
export { movePlayValues, sceneValues, setSidedValues } from './style-packs/run/scene-values.ts';
export type { ComparedPlay } from './style-packs/run/scene-values.ts';
export { thumbnailValues } from './style-packs/run/thumbnail-values.ts';
export { radialLayout, stopPositions } from './style-packs/run/gradient-geometry.ts';
export { sceneClock, sceneTimingOf } from './style-packs/scene-timing.ts';
export type { ResolvedSceneTiming, SceneClock } from './style-packs/scene-timing.ts';
export { paramValues } from './style-packs/run/param-values.ts';
export { letterItemShown } from './style-packs/letter-defaults.ts';
export { roleColour, themeValues } from './style-packs/run/theme-values.ts';
export { colourNumber, colourOfHex } from './style-packs/run/values.ts';
export type {
  Colour,
  Gradient,
  ImageRef,
  Item,
  RadialGradient,
  Value,
} from './style-packs/run/values.ts';
export { STYLE_PACK_LIMITS } from './styles/style-pack-limits.ts';
export { builtinStyleFolder } from './style-packs/builtin-folder.ts';
export { copiedStyleName } from './style-packs/copy-name.ts';
export { STYLE_PACK_FORMAT_VERSION } from './style-packs/types.ts';
export { packStyleDefinition } from './style-packs/pack-style.ts';
export { readsBackground, shownPictureReads } from './style-packs/picture-reads.ts';
export { readsPassRate } from './style-packs/beatmap-reads.ts';
export { packMatches } from './style-packs/pack-matches.ts';
export { BUILTIN_PACKS } from './style-packs/builtin/index.ts';
export { writesSpeedBeside } from './style-packs/builtin/speed-beside.ts';
export type { StylePackError } from './style-packs/pack-context.ts';
export type { SceneTiming, StylePackManifest } from './style-packs/types.ts';
export { formatStylePackError, validateStylePack } from './style-packs/validate.ts';
export type { ValidatedStylePack } from './style-packs/validate.ts';
export { draftHashOf, draftHashesIn, draftStyleId } from './style-packs/draft-id.ts';
export { MAX_DRAFT_EXCEPT, STYLE_FOLDER_LINK } from './api-style-folders.ts';
export type {
  LookSource,
  StyleFolderChannels,
  StyleFolderSaveAnswer,
  StyleFolderState,
  StyleFolderUseAnswer,
} from './api-style-folders.ts';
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
  PLATES,
  classicThemeWithAccent,
} from './theme/theme.ts';
export {
  /** @internal Not used by another package yet. */
  BUILTIN_THEMES,
  BUILTIN_THEME_IDS,
  BUILTIN_THEME_NAMES,
  OUTLINE_GROUPS,
  OUTLINE_GROUP_NAMES,
  groupOutline,
  isBuiltinThemeId,
  /** @internal Read by the tests of the stored samples. */
  themeShadow,
} from './theme/theme.ts';
export type { BuiltinThemeId, OutlineGroup } from './theme/theme.ts';
export { LEFT_PLAY_KEY } from './styles/comparison-option.ts';
export { LOOK_IDS } from './theme/looks.ts';
export type { LookId } from './theme/looks.ts';
export { themeAfterStyleChange } from './theme/style-themes.ts';
export {
  AUTO_ITEM,
  THEME_ITEMS,
  baseThemeOf,
  editedThemeItems,
  isThemeUnedited,
  themeItemOf,
  themeItemValue,
  themeResetItems,
  withBuiltinTheme,
  withThemeItemReset,
  withThemeReset,
  withThemeItem,
} from './theme/theme-items.ts';
export type {
  ThemeItem,
  ThemeItemId,
  ThemeItemValue,
  ThemeResetTarget,
} from './theme/theme-items.ts';
export {
  applyBuiltinLayoutPreset,
  builtinAsLayoutPreset,
} from './layout-presets/builtin-layout-preset.ts';
export type { BuiltinLayoutPreset } from './layout-presets/builtin-layout-preset.ts';
export {
  BUILTIN_LAYOUT_PRESETS,
  builtinLookNamesForText,
  defaultPresetTracks,
} from './layout-presets/builtin-layout-presets.ts';
export {
  BUILTIN_TWO_PLAYS_PRESETS,
  builtinLayoutPresetById,
} from './layout-presets/builtin-two-plays-presets.ts';
export {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_LIMITS,
  LAYOUT_PRESET_PARTS,
  LATEST_LAYOUT_PRESET_VERSION,
  kindOfLayoutPreset,
  layoutPresetOfKind,
  layoutPresetOfShape,
  shapeOfLayoutPreset,
} from './layout-presets/layout-preset.ts';
export type {
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetPart,
  LayoutPresetParts,
  LayoutPresetStylePack,
  SkinPart,
} from './layout-presets/layout-preset.ts';
export { checkLayoutPreset } from './layout-presets/check-layout-preset.ts';
export { packingBlock, packingBlockText, planPacking } from './layout-presets/packing.ts';
export { readLayoutPresetJson } from './layout-presets/read-layout-preset.ts';
export { upgradeLayoutPreset } from './layout-presets/upgrade.ts';
export { withFollowedAccent } from './layout-presets/followed-accent.ts';
export {
  LAYOUT_PRESET_FILE_EXTENSION,
  LAYOUT_PRESET_JSON_NAME,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryHash,
  assetEntryName,
  stylePackEntryName,
} from './layout-presets/archive.ts';
export { MAX_COMPRESSION_RATIO, shownName } from './archive-entries.ts';
export type { ArchiveEntry } from './archive-entries.ts';
export {
  applyLayoutPresetToJob,
  packStyleIds,
  partsAssetHashes,
  layoutPresetWithParts,
  legacyThemePaste,
  holdsOnlyLegacyTheme,
  missingSkinsOf,
  skinByName,
} from './layout-presets/layout-preset-parts.ts';
export { gameplayOfSeed, seedOfSkinPart } from './layout-presets/skin-part.ts';
export { savedElementClips } from './edit/preset-tracks.ts';
export { layoutPresetChanges, madeChangesOf } from './layout-presets/layout-preset-changes.ts';
export { readMadeChanges } from './layout-presets/made-changes.ts';
export type { MadeChanges } from './layout-presets/made-changes.ts';
export { sameData } from './same-data.ts';
export { songOffsetOf } from './song-offset.ts';
export type { LayoutPresetChange } from './layout-presets/layout-preset-changes.ts';
export { assetTypeOfBytes } from './asset-magic.ts';
export { jobAssetHashes, jobAssetTypes } from './style-packs/style-assets.ts';
export type { AssetUsers } from './style-packs/style-assets.ts';
export { MAX_ASSETS, MAX_PICTURES } from './asset-refs.ts';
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
  SCALED_IMAGE_SIDE,
  animationFrameAt,
  checkImageLimits,
} from './images/image-info.ts';
export type { ImageInfo, ImageType } from './images/image-info.ts';
export { imageSizeProblem, probeImage, readImage } from './images/probe.ts';
export { statedSize } from './images/header-size.ts';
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
  peaksHead,
  windowPeaks,
} from './media/index-file/peaks-file.ts';
export type { PeaksFile } from './media/index-file/peaks-file.ts';
export { buildMediaIndex } from './media/index-file/build.ts';
export { MEDIA_LIMITS, spaceMargin } from './media/limits.ts';
export {
  SOUND_WINDOW_FRAMES,
  playedMs,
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
export { longSoundOf, readAudio } from './sound/probe.ts';
export { declareReorderFor } from './media/h264-reorder.ts';
export type { DeclaredReorder } from './media/h264-reorder.ts';
export type { PngPixels } from './images/png.ts';
export type { ComponentTheme, FontId } from './theme/theme.ts';
export type * from './thumbnail/design.ts';
export { keptThumbnailDesign, thumbnailAssetHashes } from './thumbnail/check-design.ts';
export { fitElement } from './thumbnail/ranges.ts';
export { thumbnailWithSetValues } from './thumbnail/set-values.ts';
export { THUMBNAIL_FRAME, THUMBNAIL_LIMITS } from './thumbnail/design.ts';
export { keptOf, withOption } from './styles/kept-options.ts';
export {
  THUMBNAIL_TYPE_NAMES,
  applyStyle,
  keepingBoardData,
  newElement,
  newElementId,
  newThumbnailDesign,
  resetElement,
  resolveThumbnailStyle,
  switchThumbnailStyle,
  themeItemsUsedByThumbnail,
  thumbnailOwnerOf,
  withThumbnailSkin,
  withThumbnailSkinId,
  withThumbnailSkinName,
  withoutPlayValues,
} from './edit/thumbnail-edit.ts';
export type { AddableThumbnailType } from './edit/thumbnail-edit.ts';
export {
  badgeState,
  beatmapFacts,
  fixedPlayTokens,
  sceneFacts,
  thumbnailData,
} from './thumbnail/thumbnail-data.ts';
export type { BadgeState, ThumbnailData, ThumbnailFacts } from './thumbnail/thumbnail-data.ts';
export { filledThumbnail } from './thumbnail/thumbnail-fill.ts';
export {
  DEFAULT_YOUTUBE_TEMPLATES,
  checkYoutubeTemplates,
  youtubeText,
} from './thumbnail/youtube-text.ts';
export type { YoutubeTemplates, YoutubeText } from './thumbnail/youtube-text.ts';
export { checkStoredScenes } from './scenes/check-scene-choices.ts';
export {
  /** @internal Used by other packages' tests only. */
  builtinSceneChoices,
  builtinSceneLooks,
  resolveSceneChoice,
} from './style-packs/scene-styles.ts';
export type { SceneChoice, SceneLooks } from './style-packs/scene-styles.ts';
export {
  newCardBehind,
  sceneSettleAt,
  sceneStyleTiming,
} from './style-packs/scene-style-timing.ts';
export { SAMPLE_SCENE_DATA, SAMPLE_SECOND_SCENE_DATA } from './scenes/sample-scene-data.ts';
export {
  PROJECT_ARCHIVE_ENTRIES,
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_LIMITS,
  PROJECT_ARCHIVE_PAIR_VERSION,
  PROJECT_ARCHIVE_VERSION,
  PROJECT_BEATMAP_SET_NAME,
  PROJECT_FILE_EXTENSION,
  PROJECT_JSON_NAME,
  archivedReplays,
  checkProjectArchive,
  projectArchiveFilesProblem,
  projectArchiveProblem,
  websiteEntryName,
} from './project/archive.ts';
export type { ArchivedFile, ArchivedPicture, ProjectArchive } from './project/archive.ts';
