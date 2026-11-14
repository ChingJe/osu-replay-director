/**
 * `applyEdit`: the one entry to the edits of a time line. It works on a copy, runs the edit,
 * keeps the tracks sorted, and checks the result, so what it returns is
 * always a valid time line.
 */

import { Invalid } from '../../field-checks.ts';
import type { AssetRef } from '../../asset-refs.ts';
import type { VideoLayout } from '../../layout/layout.ts';
import { editTimelineProblem } from '../check-edit-timeline.ts';
import type { EditTimeline } from '../edit-timeline.ts';
import { settleTimelineTransitions } from '../settle-transitions.ts';
import { addClip, deleteClips, moveClips, setEnabled } from './clips.ts';
import { newDraft, refuse, Refusal, verifyTracks } from './draft.ts';
import type { Draft } from './draft.ts';
import { setGroupPivot } from './group-pivot.ts';
import { groupTracks, removeGroup, ungroup } from './groups.ts';
import { groupKeyframe, keyframe, setGroupProperty, setProperty, volumePoint } from './keys.ts';
import { linkClips, unlinkClips } from './links.ts';
import { placeMedia } from './place-media.ts';
import { monitorDrag } from './monitor-drag.ts';
import { setLinkFades, setMaster, setStems } from './mix.ts';
import type { Outcome } from './outcome.ts';
import { closeGap, rippleDelete } from './ripple.ts';
import { setClip } from './set-clip.ts';
import { splitAll, splitClips } from './split.ts';
import type { EditContext, EditResult, TimelineEdit } from './timeline-edit.ts';
import { addTrack, moveTracks, removeTrack, setGroup, setTrack } from './tracks.ts';
import { addTransition, removeTransition, setTransition } from './transitions.ts';
import { trimClips } from './trim.ts';

/** The files a time line's sound clips name: what the check needs to accept them. */
function assetsOf(timeline: Readonly<EditTimeline>): AssetRef[] {
  const assets = new Map<string, AssetRef>();
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.kind === 'asset')
        assets.set(clip.source.asset.sha256, clip.source.asset);
    }
  }
  return [...assets.values()];
}

/** Runs one edit on the draft. */
function run(draft: Draft, edit: Readonly<TimelineEdit>): Outcome {
  switch (edit.op) {
    case 'move':
    case 'nudge':
      return moveClips(draft, edit);
    case 'trim':
      return trimClips(draft, edit);
    case 'split':
      return splitClips(draft, edit);
    case 'splitAll':
      return splitAll(draft, edit.at);
    case 'delete':
      return deleteClips(draft, edit.clips, edit.alone);
    case 'rippleDelete':
      return rippleDelete(draft, edit.clips, edit.alone);
    case 'closeGap':
      return closeGap(draft, edit.track, edit.at);
    case 'setEnabled':
      return setEnabled(draft, edit.clips, edit.enabled, edit.alone);
    case 'link':
      return linkClips(draft, edit.clips);
    case 'unlink':
      return unlinkClips(draft, edit.clips);
    case 'addTrack':
      return addTrack(draft, edit);
    case 'removeTrack':
      return removeTrack(draft, edit.track);
    case 'moveTracks':
      return moveTracks(draft, edit);
    case 'group':
      return groupTracks(draft, edit.tracks, edit.name);
    case 'ungroup':
      return ungroup(draft, edit.group);
    case 'removeGroup':
      return removeGroup(draft, edit.group);
    case 'setTrack':
      return setTrack(draft, edit);
    case 'setGroup':
      return setGroup(draft, edit);
    case 'setGroupProperty':
      return setGroupProperty(draft, edit);
    case 'groupKeyframe':
      return groupKeyframe(draft, edit);
    case 'groupPivot':
      return setGroupPivot(draft, edit);
    case 'addClip':
      return addClip(draft, edit.track, edit.clip);
    case 'placeMedia':
      return placeMedia(draft, edit);
    case 'setClip':
      return setClip(draft, edit);
    case 'addTransition':
      return addTransition(draft, edit);
    case 'setTransition':
      return setTransition(draft, edit);
    case 'removeTransition':
      return removeTransition(draft, edit.transition);
    case 'setStems':
      return setStems(draft, edit);
    case 'setMaster':
      return setMaster(draft, edit.patch);
    case 'setLinkFades':
      return setLinkFades(draft, edit);
    case 'setProperty':
      return setProperty(draft, edit);
    case 'keyframe':
      return keyframe(draft, edit);
    case 'volumePoint':
      return volumePoint(draft, edit);
    case 'monitorDrag':
      return monitorDrag(draft, edit);
  }
}

/**
 * Applies `edit` to `timeline`; never changes its arguments. The new time line passes
 * `checkEditTimeline`; an edit that would break it (overlaps, a locked track, a limit, a source's
 * bounds) is refused with the reason, naming the clip in the way.
 */
export function applyEdit(
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
  edit: Readonly<TimelineEdit>,
  context: Readonly<EditContext>,
): EditResult {
  const draft = newDraft(timeline, layout, context);
  try {
    const outcome = run(draft, edit);
    verifyTracks(draft);
    settleTimelineTransitions(draft.tl);
    const problem = editTimelineProblem(draft.tl, { layout, assets: assetsOf(draft.tl) });
    if (problem !== null) refuse(`That would make the time line invalid: ${problem}`);
    return {
      ok: true,
      timeline: draft.tl,
      label: outcome.label,
      ...(outcome.select === undefined ? {} : { select: outcome.select }),
      history: outcome.history ?? true,
    };
  } catch (error) {
    // A value rejected by a field check is a refusal as well.
    if (error instanceof Refusal || error instanceof Invalid) {
      return { ok: false, reason: error.message };
    }
    throw error;
  }
}
