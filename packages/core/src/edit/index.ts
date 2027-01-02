// The public API of the edit time line, imported as `@ord/core/edit`. It has its own entry point
// because its names (`Vec2`, `Anchor`, `VideoTrack`…) would clash with those of the
// root entry. Names are exported when a consumer outside core needs them.
export type * from './edit-timeline.ts';
export type * from './play-facts.ts';
export type * from './preset-tracks.ts';
export type * from './frame-plan.ts';
export type * from './audio-schedule.ts';
export type * from './rules.ts';
export type * from './ops/timeline-edit.ts';
export { applyEdit } from './ops/apply-edit.ts';
export { clipsPushedByTrim } from './ops/trim-plan.ts';
export { lockedPastEnd, videoEndsRefusal } from './ops/video-ends.ts';
export type { VideoEnd } from './ops/video-ends.ts';
export { holdsPlay, openedOnPlay, resultsOverPlay } from './ops/vertical-ends.ts';
export { handedOver } from './ops/vertical-handover.ts';
export { buildEditTimeline, DEFAULT_BACKGROUNDS } from './build-timeline.ts';
export type { BackgroundDefaults, BackgroundLook } from './build-timeline.ts';
export { resolveClipLooks } from './resolve-clip-looks.ts';
export { cursorPathOf } from './cursor-path.ts';
export { clipCursorAt } from './cursor-reading.ts';
export { cursorShiftAt, pictureShiftOf } from './plan/follow.ts';
export { cardTimedLength } from './plan/card-timing.ts';
export {
  elementClipFile,
  elementClipsOf,
  elementFileOption,
  linkedSoundsOf,
  linkedVideoOf,
} from './element-look.ts';
export type { ElementLook } from './element-look.ts';
export { lookKey, ownValuesOf } from './clip-look.ts';
export type { OwnValues } from './clip-look.ts';
export type { StyledLook } from './clip-look.ts';
export { applyLayoutPresetTracks } from './preset-tracks-apply.ts';
export type { AppliedTracks } from './preset-tracks-apply.ts';
export { timelineStructure } from './preset-tracks.ts';
export { layoutPresetTracksOf } from './preset-tracks-save.ts';
export { withSkinIds, withoutSkin } from './preset-tracks-skins.ts';
export type { SkinFallback } from './preset-tracks-skins.ts';
export {
  clipHasSkin,
  clipSkinOf,
  clipSkinOrFallback,
  gameSoundSkinIds,
  skinClipsOf,
  skinEnvironmentsOf,
  usedSkinEnvironments,
  withClipSkins,
  withStoryboardSkins,
} from './clip-skins.ts';
export type { SkinClip } from './clip-skins.ts';
export { withSceneSkinIds, withSceneSkinNames } from './preset-scenes-skins.ts';
export { timelineRulesOf, withCardsWithinRules, withRulesMix } from './apply-rules.ts';
export { withPlaySideOnTracks } from './play-side.ts';
export { applyLayoutPresetScenes } from './preset-scenes-apply.ts';
export {
  cardClipsOf,
  cardLookKey,
  cardLooksOf,
  firstLooksOf,
  newCardLooksOf,
  orderedCardsOf,
  styledClipsOf,
  styledLookKey,
} from './card-look.ts';
export { backgroundsOfCards } from './card-backgrounds.ts';
export { behindField } from '../scenes/card-behind.ts';
export type { CardBehind } from '../scenes/card-behind.ts';
export { clipsShowingPlayer } from './player-clips.ts';
export { newClipTheme, themeItemsUsedByAny, withClipTheme } from './clip-theme.ts';
export { NO_LETTER_FACTS } from '../style-packs/letter-reads.ts';
export type { LetterFacts } from '../style-packs/letter-reads.ts';
export type { ThemedClip } from './clip-theme.ts';
export { letterFactsOfClip } from './clip-letters.ts';
export {
  DEFAULT_PLAYFIELD_LOOK,
  DEFAULT_PLAYFIELD_SEED,
  MAX_SKIN_ENVIRONMENTS,
  failureClip,
  newPlayfieldSeed,
  storedPlayfieldSeed,
  playfieldClipsOf,
  drawnPlayfieldLook,
  primaryPlayfieldLook,
  skinEnvironmentKey,
  skinEnvironmentOf,
  withPlayfieldSeed,
} from './playfield-look.ts';
export type { PlayfieldSeed, SkinEnvironment } from './playfield-look.ts';
export { editTimelineProblem } from './check-edit-timeline.ts';
export { buttonsInFree, freeArea } from './covered-sides.ts';
export type { CoveredArea, CoveredSides } from './covered-sides.ts';
export { COVERED_BY_ANY, COVERED_BY_PLATFORM } from './platform-areas.ts';
export { edgesPlan, edgesRefusal } from './edges-plan.ts';
export type { EdgesPlan, TooTall } from './edges-plan.ts';
export { frameOfTimeline, shapeOf, storedShapeOf, videoKindOf } from './frame-shape.ts';
export { styledOwnerOf } from './styled-owner.ts';
export { kindOf, sameKind } from './video-kind.ts';
export type { VideoKind } from './video-kind.ts';
export { SKIN_LIMIT, TOO_MANY_SKINS, timelineRefusal } from './timeline-refusal.ts';
export { DEFAULT_TIMELINE_RULES } from './rules.ts';
export { BACKGROUND_LIMITS } from '../styles/background-limits.ts';
export {
  CARD_RULE_LIMITS,
  CLIP_SPEED_LIMITS,
  EDIT_LIMITS,
  MAX_VIDEO_MS,
  MEASURED_MIXES_KEPT,
  MIN_CLIP_MS,
  TARGET_LUFS_LIMITS,
  TRANSFORM_LIMITS,
  TRANSITION_DEFAULT_MS,
  TRANSITION_LIMITS,
  VOLUME_LIMITS,
} from './limits.ts';
export { CURVE_PRESETS, OTHER_PLAYS } from './edit-timeline.ts';
export { playAppearances, unseenSpans } from './appearance.ts';
export { audioSchedule } from './audio-schedule.ts';
export { gameSoundIndex } from './audio-game-sound.ts';
export type { GameSoundIndex } from './audio-game-sound.ts';
export { masterGain } from './audio-levels.ts';
export { clipLayers, framePlanAt } from './frame-plan.ts';
export { placementOf } from './plan/placement.ts';
export { clipAt } from './plan/presence.ts';
export { FramePlanner } from './plan/planner.ts';
export type { FrameAdvance } from './plan/advance.ts';
export { cropAt, numberAt, vec2At } from './keyframes.ts';
export { MEDIA_ELEMENT_TYPES, timelineEnd } from './clips.ts';
export {
  followPlayOnResults,
  readsReplay,
  replayClipOrigin,
  replayInPoint,
  stepOfClip,
} from './replay.ts';
export { canReadReplay, heldInReplay } from './ops/set-replay.ts';
export { clipName } from './ops/draft.ts';
export { playEnd, playIsDecided } from './play-facts.ts';
export {
  PerPlay,
  clipOfPlay,
  clipsOfPlay,
  factsOfPlays,
  knownFactsOf,
  onePlay,
  playField,
  playOf,
  canNameAPlay,
  comparesPlays,
  playsOf,
  playsRead,
  sidesOf,
  soundExtentOf,
} from './plays.ts';
export type { PlayNumber, PlayPart, PlaysFacts } from './plays.ts';
/** @internal Not used by another package yet. */
export { arrangeTwoPlays } from './two-plays-arrangement.ts';
export { showsSpinRate } from './two-plays-arrangement.ts';
export { startsBeforePlayIsOver } from './final-tag.ts';
export { timelineAssets } from './media-assets.ts';
export {
  clickedClips,
  fadeFollowers,
  isWholeLink,
  levelPartners,
  linkOf,
  linkedPartners,
  withLinkMembers,
} from './links.ts';
export { clipDuration, clipEnd, clipPlaces } from './clips.ts';
export type { ClipPlace } from './clips.ts';
export { failureProgress, slowedTime } from './fail-clock.ts';
export { fitTimelineToPlay, fitTimelineToPlayWithMap } from './fit-play.ts';
export { trackTransitions } from './transition-windows.ts';
export type { TransitionWindow } from './transition-windows.ts';
export { dropUnreadBeatmapValues } from './stored-beatmap-values.ts';
export { settleTimelineRounding } from './settle-rounding.ts';
export { settleTimelineTransitions, transitionSlots } from './settle-transitions.ts';
export { assetUses, removeAssetUses } from './remove-asset.ts';
export type { AssetClipUse, AssetUses } from './remove-asset.ts';
export {
  PROJECT_MEDIA,
  PROJECT_MEDIA_NAMES,
  playsLength,
  projectMediaAvailable,
  projectMediaLane,
  projectMediaUses,
} from './project-media.ts';
export type { ProjectMedia, ProjectMediaParams } from './project-media.ts';
export { previewPoint } from './media-clips.ts';
export { BEATMAP_VIDEO_TRACK, beatmapVideoSpan, isBeatmapVideoTrack } from './beatmap-video.ts';
export { hasSpeed, noSpeedReason, speedOf } from './clip-speed.ts';
export type { SpeedClip } from './clip-speed.ts';
export { soundPicks } from './file-media.ts';
export type { FileItem, MediaItem, PlaceNotes, SoundPick } from './file-media.ts';
export {
  /** @internal The clip-independence tests are its only users. */
  clipProperties,
  /** @internal The clip-independence tests are its only users. */
  ownerOf,
  /** @internal The clip-independence tests are its only users. */
  PROPERTY_OWNERS,
} from './clip-properties.ts';
/** @internal The clip-independence tests are its only users. */
export { PROJECT_EDITS } from './project-edits.ts';
/** @internal The clip-independence tests are its only users. */
export { thumbnailProperties } from './thumbnail-properties.ts';
export type {
  /** @internal The clip-independence tests are its only users. */
  AnyClip,
  /** @internal The clip-independence tests are its only users. */
  PropertyOwner,
} from './clip-properties.ts';
export {
  familyTarget,
  swapSceneStyles,
  swapThumbnailStyle,
  swapTimelineStyles,
} from './style-versions.ts';
export type { StylePick, StyleVersionContext, StyleVersionSwap } from './style-versions.ts';
export { PLAYFIELD_PLACE, followLook, holdsLook, placesOfTracks } from './look-follow.ts';
export type { LookFollowInput, PlaceVersions, PlacedClip } from './look-follow.ts';
export { HORIZONTAL_PLAYFIELD } from './vertical-frame.ts';
export type { VerticalContext } from './vertical-transform.ts';
export { verticalTimeline } from './vertical-timeline.ts';
export { verticalTwoPlays } from './vertical-two-plays.ts';
export { buildTwoPlaysTimeline } from './build-two-plays.ts';
export { drawnBoxes } from './other-side.ts';
export { onSidesAsApplied } from './preset-tracks-sides.ts';
export { ofPlayer, withoutPlayerNames } from './two-plays-names.ts';
export type { PlayNames } from './two-plays-names.ts';
export { hasOptionsToReset } from './ops/set-look.ts';
export {
  isOfOnePlay,
  leftPlayOf,
  lookOfTwoPlays,
  lookOfTwoPlaysTracks,
} from './two-plays-sides.ts';
export { withoutUncarried } from './vertical-carried.ts';
