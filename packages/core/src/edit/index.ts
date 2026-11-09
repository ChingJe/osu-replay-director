// The public API of the edit time line, imported as `@ord/core/edit`. It has its own entry point
// because its names (`Transition`, `Vec2`, `Anchor`, `VideoTrack`…) would clash with those of the
// root entry. Names are exported when a consumer outside core needs them.
export type * from './edit-timeline.ts';
export type * from './play-facts.ts';
export type * from './preset-tracks.ts';
export type * from './frame-plan.ts';
export type * from './audio-schedule.ts';
export type * from './rules.ts';
export type * from './ops/timeline-edit.ts';
export { applyEdit } from './ops/apply-edit.ts';
export { buildEditTimeline } from './build-timeline.ts';
export { layoutAfterClipsLeft, placeElementClip, reconcileElementClips } from './reconcile.ts';
export {
  withCategoryFolders,
  withoutLayoutPresetTracks,
  withLayoutPresetTracks,
} from './preset-tracks-place.ts';
export { layoutPresetTracksOf, savableTree } from './preset-tracks-save.ts';
export type {
  SavableClip,
  SavableEntry,
  SavableTrack,
  TracksSelection,
} from './preset-tracks-save.ts';
export { applyTimelineRules, timelineRulesOf } from './apply-rules.ts';
/** @internal Not used by the application yet (only a test imports it). */
export type { BuildInput } from './build-timeline.ts';
export { editTimelineProblem } from './check-edit-timeline.ts';
/** @internal Not used by the application yet (only a test imports it). */
export type { EditCheckContext } from './check-refs.ts';
export { DEFAULT_MIX_RULES, DEFAULT_TIMELINE_RULES, checkTimelineRules } from './rules.ts';
export {
  EDIT_LIMITS,
  FAIL_CLIP_LIMITS,
  MIN_CLIP_MS,
  RANGE_FADE_LIMITS,
  SCENE_CLIP_LIMITS,
  TARGET_LUFS_LIMITS,
  TRANSFORM_LIMITS,
  TRANSITION_LIMITS,
  VOLUME_LIMITS,
} from './limits.ts';
export { CURVE_PRESETS } from './edit-timeline.ts';
export { FAILURE_STYLES, HUD_CONTINUITY } from './play-facts.ts';
export { ALWAYS_SEEN, playAppearances, unseenSpans } from './appearance.ts';
export { audioSchedule } from './audio-schedule.ts';
export { dbGain, masterGain } from './audio-levels.ts';
export { framePlanAt } from './frame-plan.ts';
export { cropAt, numberAt, vec2At } from './keyframes.ts';
export { MEDIA_ELEMENT_TYPES, timelineEnd } from './clips.ts';
export { playEnd } from './play-facts.ts';
export { timelineAssets } from './media-assets.ts';
export { unitsOf, unitEdgeMembers, drawOrder, groupPivot } from './groups.ts';
export type { Unit } from './groups.ts';
export { linkOffset, linkedPartners } from './links.ts';
export { effectiveTransition } from './transition.ts';
export { joinKind } from './join-kind.ts';
export type { JoinKind } from './join-kind.ts';
export type { EffectiveTransition } from './transition.ts';
export { clipDuration, clipEnd, clipPlaces } from './clips.ts';
export type { ClipPlace } from './clips.ts';
export { fitTimelineToPlay } from './fit-play.ts';
export { assetUses, removeAssetUses } from './remove-asset.ts';
export type { AssetClipUse, AssetUses } from './remove-asset.ts';
