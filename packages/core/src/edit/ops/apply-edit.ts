/**
 * `applyEdit`: the one entry to the edits of a time line. It works on a copy, runs the edit,
 * keeps the tracks sorted, and checks the result, so what it returns is
 * always a valid time line.
 */

import { Invalid } from '../../field-checks.ts';
import { usedSkinEnvironments } from '../clip-skins.ts';
import { MAX_SKIN_ENVIRONMENTS } from '../playfield-look.ts';
import type { AssetRef } from '../../asset-refs.ts';
import { editTimelineProblem } from '../check-edit-timeline.ts';
import type { EditTimeline } from '../edit-timeline.ts';
import { settleTimelineTransitions } from '../settle-transitions.ts';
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
import type { Outcome } from './outcome.ts';
import { closeGap, rippleDelete } from './ripple.ts';
import { setClip } from './set-clip.ts';
import { setLook } from './set-look.ts';
import { resetThemeItems, setThemeBase, setThemeItem } from './set-theme.ts';
import { setClipSkin, setHitsounds, setPlayfieldLook } from './set-skin.ts';
import { setHiddenMods } from './set-hidden-mods.ts';
import { setModIcons } from './set-mod-icons.ts';
import { resetPlayer, setPlayer, setPlayerPictures } from './set-player.ts';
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

/** The files a time line's sound clips name: what the check needs to accept them. */
function assetsOf(timeline: Readonly<EditTimeline>): AssetRef[] {
  const assets = new Map<string, AssetRef>();
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media') assets.set(clip.source.asset.sha256, clip.source.asset);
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
    case 'addClip':
      return addClip(draft, edit.track, edit.clip);
    case 'placeMedia':
      return placeMedia(draft, edit);
    case 'addVideoSound':
      return addVideoSound(draft, edit);
    case 'setClip':
      return setClip(draft, edit);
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
    case 'setPlayer':
      return setPlayer(draft, edit);
    case 'setPlayerPictures':
      return setPlayerPictures(draft, edit);
    case 'resetPlayer':
      return resetPlayer(draft, edit);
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
  const draft = newDraft(timeline, context);
  try {
    const outcome = run(draft, edit);
    verifyTracks(draft);
    settleTimelineTransitions(draft.tl);
    // The one refusal a user meets in an ordinary edit gets a plain sentence.
    if (usedSkinEnvironments(draft.tl, draft.ctx.styles).length > MAX_SKIN_ENVIRONMENTS) {
      refuse(
        `A time line can use at most ${MAX_SKIN_ENVIRONMENTS} different skins (counting the ignore-beatmap switches). Use the Skin menu, or select the clips that still use the old skin too.`,
      );
    }
    const problem = editTimelineProblem(draft.tl, { looks: 'stored', assets: assetsOf(draft.tl) });
    if (problem !== null) refuse(`That would make the time line invalid: ${problem}`);
    return {
      ok: true,
      timeline: draft.tl,
      label: outcome.label,
      ...(outcome.select === undefined ? {} : { select: outcome.select }),
      history: outcome.history ?? true,
      ...(outcome.notes === undefined ? {} : { notes: outcome.notes }),
      ...(outcome.cutShort === undefined ? {} : { cutShort: outcome.cutShort }),
    };
  } catch (error) {
    // A value rejected by a field check is a refusal as well.
    if (error instanceof Refusal || error instanceof Invalid) {
      return { ok: false, reason: error.message };
    }
    throw error;
  }
}
