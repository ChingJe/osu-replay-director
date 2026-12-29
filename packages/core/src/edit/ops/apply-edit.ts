/**
 * `applyEdit`: the one entry to the edits of a time line. It works on a copy, runs the edit,
 * keeps the tracks sorted, and checks the result, so what it returns is
 * always a valid time line.
 */

import { Invalid } from '../../field-checks.ts';
import type { EditTimeline } from '../edit-timeline.ts';
import { settleTimelineRounding } from '../settle-rounding.ts';
import { settleTimelineTransitions } from '../settle-transitions.ts';
import { timelineRefusal } from '../timeline-refusal.ts';
import { addElement } from './add-element.ts';
import { addClip, deleteClips, moveClips, setEnabled } from './clips.ts';
import { newDraft, refuse, Refusal, verifyTracks } from './draft.ts';
import type { Draft } from './draft.ts';
import { groupTracks, removeGroup, ungroup } from './groups.ts';
import { keyframe, setProperty, volumePoint } from './keys.ts';
import { linkClips, unlinkClips } from './links.ts';
import { addVideoSound, placeMedia } from './place-media.ts';
import { monitorDrag } from './monitor-drag.ts';
import { setLinkFades, setMaster } from './mix.ts';
import { moveToEdges } from './move-to-edges.ts';
import type { Outcome } from './outcome.ts';
import { closeGap, rippleDelete } from './ripple.ts';
import { setBehind } from './set-behind.ts';
import { setClip, setClips } from './set-clip.ts';
import { setOpponent } from './set-opponent.ts';
import { setPlay } from './set-play.ts';
import { setReplay } from './set-replay.ts';
import { swapSides } from './swap-sides.ts';
import { setLook } from './set-look.ts';
import { resetThemeItems, setThemeBase, setThemeItem } from './set-theme.ts';
import { setClipSkin, setHitsounds, setPlayfieldLook } from './set-skin.ts';
import { setHiddenMods } from './set-hidden-mods.ts';
import { setModIcons } from './set-mod-icons.ts';
import { resetBeatmap, setBeatmap } from './set-beatmap.ts';
import { fillPlayer, resetPlayer, setPlayer, setPlayerPictures } from './set-player.ts';
import { addRows, removeRows, resetRows, setRows } from './set-rows.ts';
import { addTopPlays, removeTopPlays, resetTopPlays, setTopPlays } from './set-top-plays.ts';
import { resetTransform, setAnchor, setSize } from './transform.ts';
import { setClipSpeed } from './speed-clip.ts';
import { splitAll, splitClips } from './split.ts';
import { setStems } from './stems.ts';
import type { EditContext, EditResult, TimelineEdit } from './timeline-edit.ts';
import { addTrack, moveTracks, removeTrack, setGroup, setTrack } from './tracks.ts';
import { addTransition, removeTransition, setTransition } from './transitions.ts';
import { trimClips } from './trim.ts';
import { trimTogether } from './trim-together.ts';
import { endVideoAt, startVideoAt } from './video-ends.ts';

/** Runs one edit on the draft. */
function run(draft: Draft, edit: Readonly<TimelineEdit>): Outcome {
  switch (edit.op) {
    case 'move':
    case 'nudge':
      return moveClips(draft, edit);
    case 'trim':
      return trimClips(draft, edit);
    case 'trimTogether':
      return trimTogether(draft, edit);
    case 'split':
      return splitClips(draft, edit);
    case 'splitAll':
      return splitAll(draft, edit.at);
    case 'delete':
      return deleteClips(draft, edit.clips, edit.alone);
    case 'rippleDelete':
      return rippleDelete(draft, edit.clips, edit.alone);
    case 'startVideoAt':
      return startVideoAt(draft, edit.at);
    case 'endVideoAt':
      return endVideoAt(draft, edit.at);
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
    case 'addClip':
      return addClip(draft, edit.track, edit.clip);
    case 'placeMedia':
      return placeMedia(draft, edit);
    case 'addVideoSound':
      return addVideoSound(draft, edit);
    case 'setClip':
      return setClip(draft, edit);
    case 'setClips':
      return setClips(draft, edit);
    case 'addElement':
      return addElement(draft, edit);
    case 'setLook':
      return setLook(draft, edit);
    case 'setThemeItem':
      return setThemeItem(draft, edit);
    case 'setThemeBase':
      return setThemeBase(draft, edit);
    case 'resetThemeItems':
      return resetThemeItems(draft, edit);
    case 'setPlayfieldLook':
      return setPlayfieldLook(draft, edit);
    case 'setClipSkin':
      return setClipSkin(draft, edit);
    case 'setHitsounds':
      return setHitsounds(draft, edit);
    case 'setModIcons':
      return setModIcons(draft, edit);
    case 'setHiddenMods':
      return setHiddenMods(draft, edit);
    case 'setBehind':
      return setBehind(draft, edit);
    case 'setReplay':
      return setReplay(draft, edit);
    case 'setPlayer':
      return setPlayer(draft, edit);
    case 'setPlayerPictures':
      return setPlayerPictures(draft, edit);
    case 'fillPlayer':
      return fillPlayer(draft, edit);
    case 'resetPlayer':
      return resetPlayer(draft, edit);
    case 'setBeatmap':
      return setBeatmap(draft, edit);
    case 'resetBeatmap':
      return resetBeatmap(draft, edit);
    case 'setRows':
      return setRows(draft, edit);
    case 'addRows':
      return addRows(draft, edit);
    case 'removeRows':
      return removeRows(draft, edit);
    case 'resetRows':
      return resetRows(draft, edit);
    case 'setTopPlays':
      return setTopPlays(draft, edit);
    case 'addTopPlays':
      return addTopPlays(draft, edit);
    case 'removeTopPlays':
      return removeTopPlays(draft, edit);
    case 'resetTopPlays':
      return resetTopPlays(draft, edit);
    case 'setStems':
      return setStems(draft, edit);
    case 'resetTransform':
      return resetTransform(draft, edit);
    case 'setSize':
      return setSize(draft, edit);
    case 'setAnchor':
      return setAnchor(draft, edit);
    case 'setClipSpeed':
      return setClipSpeed(draft, edit);
    case 'addTransition':
      return addTransition(draft, edit);
    case 'setTransition':
      return setTransition(draft, edit);
    case 'removeTransition':
      return removeTransition(draft, edit.transition);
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
    case 'moveToEdges':
      return moveToEdges(draft, edit);
    case 'setPlay':
      return setPlay(draft, edit);
    case 'swapSides':
      return swapSides(draft);
    case 'setOpponent':
      return setOpponent(draft, edit);
  }
}

/**
 * Applies `edit` to `timeline`; never changes its arguments. The new time line passes
 * `checkEditTimeline`; an edit that would break it (overlaps, a locked track, a limit, a source's
 * bounds) is refused with the reason, naming the clip in the way.
 */
export function applyEdit(
  timeline: Readonly<EditTimeline>,
  edit: Readonly<TimelineEdit>,
  context: Readonly<EditContext>,
): EditResult {
  return applyToDraft(timeline, context, (draft) => run(draft, edit));
}

/** {@link applyEdit} for a change that is no edit of the user's: `change` works on the draft. */
export function applyToDraft(
  timeline: Readonly<EditTimeline>,
  context: Readonly<EditContext>,
  change: (draft: Draft) => Outcome,
): EditResult {
  const draft = newDraft(timeline, context);
  try {
    const outcome = change(draft);
    settleTimelineRounding(draft.tl, draft.tracks);
    verifyTracks(draft);
    settleTimelineTransitions(draft.tl);
    const refusal = timelineRefusal(draft.tl, draft.ctx.styles);
    if (refusal !== null) refuse(refusal);
    return {
      ok: true,
      timeline: draft.tl,
      label: outcome.label,
      ...(outcome.select === undefined ? {} : { select: outcome.select }),
      history: outcome.history ?? true,
      ...(outcome.notes === undefined ? {} : { notes: outcome.notes }),
      ...(outcome.cutShort === undefined ? {} : { cutShort: outcome.cutShort }),
      ...(outcome.stopped === undefined ? {} : { stopped: outcome.stopped }),
    };
  } catch (error) {
    // A value rejected by a field check is a refusal as well.
    if (error instanceof Refusal || error instanceof Invalid) {
      return { ok: false, reason: error.message };
    }
    throw error;
  }
}
