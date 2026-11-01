// The public API of the edit time line, imported as `@ord/core/edit`. It has its own entry point
// because its names (`Transition`, `Vec2`, `Anchor`, `VideoTrack`…) would clash with those of the
// root entry. Names are exported when a consumer outside core needs them.
export type * from './edit-timeline.ts';
export type * from './play-facts.ts';
export type * from './profile-tracks.ts';
export type * from './frame-plan.ts';
export type * from './audio-schedule.ts';
export type * from './rules.ts';
export type * from './ops/timeline-edit.ts';
/** @internal Not used by the application yet (only a test imports it). */
export { applyEdit } from './ops/apply-edit.ts';
/** @internal Not used by the application yet (only a test imports it). */
export { buildEditTimeline } from './build-timeline.ts';
/** @internal Not used by the application yet (only a test imports it). */
export type { BuildInput } from './build-timeline.ts';
/** @internal Not used by the application yet (only a test imports it). */
export { editTimelineProblem } from './check-edit-timeline.ts';
/** @internal Not used by the application yet (only a test imports it). */
export type { EditCheckContext } from './check-refs.ts';
/** @internal Not used by the application yet (only a test imports it). */
export { DEFAULT_TIMELINE_RULES } from './rules.ts';
/** @internal Not used by the application yet (only the edit time line and its tests call it). */
export { audioSchedule } from './audio-schedule.ts';
/** @internal Not used by the application yet (only the edit time line and its tests call it). */
export { framePlanAt } from './frame-plan.ts';
/** @internal Not used by the application yet (only the edit time line and its tests call it). */
export { timelineEnd } from './clips.ts';
/** @internal Not used by the application yet (only the compositor, which is not wired in, calls it). */
export { playEnd } from './play-facts.ts';
