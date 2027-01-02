import { builtinLayoutPresetById, CLASSIC_THEME, defaultPresetTracks } from '@ord/core';
import type { FrameShape, LookId } from '@ord/core';
import {
  buildEditTimeline,
  buildTwoPlaysTimeline,
  dropUnreadBeatmapValues,
  editTimelineProblem,
  firstLooksOf,
  fitTimelineToPlayWithMap,
  lookOfTwoPlaysTracks,
  settleTimelineRounding,
  settleTimelineTransitions,
  storedShapeOf,
  timelineAssets,
  timelineEnd,
  withClipSkins,
  withStoryboardSkins,
} from '@ord/core/edit';
import type {
  BackgroundDefaults,
  EditTimeline,
  LayoutPresetTracks,
  PlayFacts,
  PlaysFacts,
  TimelineRules,
} from '@ord/core/edit';
import { logToApp } from '../page-log.ts';
import { PlayLoadError } from '../playback/load.ts';
import type { ProjectScenes } from '../playback/video-look.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { layingNotes } from './laying-notes.ts';
import { cardBackgroundLooks, layoutPresetLook, marksThrough, withoutOthers } from './project.ts';
import type { Beside, OpenedProject, ProjectLook, StudioProject } from './project.ts';

/**
 * How a project's time line came to be: `kept` as stored, `fitted` to a play that changed, `new`
 * for a project with none, `rebuilt` made again because the stored one could not be used.
 */
export type TimelineOrigin = 'kept' | 'fitted' | 'new' | 'rebuilt';

/**
 * Why a stored time line does not pass; null when it does. What the check needs of it (the
 * assets its audio clips name) is read first, so that a badly shaped value is a problem like any
 * other and not an error.
 */
function storedTimelineProblem(stored: EditTimeline): string | null {
  let assets: ReturnType<typeof timelineAssets>;
  try {
    assets = timelineAssets(stored);
  } catch (error) {
    if (error instanceof TypeError) return 'the stored time line is not shaped like one';
    throw error;
  }
  return editTimelineProblem(stored, { looks: 'stored', assets, severalPlays: true });
}

/**
 * Files of earlier versions hold rounding errors, and transitions of clips that were removed; a
 * file of another version or edited by hand, beatmap values this one does not read.
 */
function usableTimeline(stored: EditTimeline): EditTimeline {
  const problem = storedTimelineProblem(stored);
  if (problem === null) return stored;
  const settled = structuredClone(stored);
  let unread: string[];
  try {
    unread = dropUnreadBeatmapValues(settled);
    settleTimelineRounding(settled);
    settleTimelineTransitions(settled);
  } catch (error) {
    if (error instanceof TypeError) throw new RangeError(problem);
    throw error;
  }
  if (storedTimelineProblem(settled) !== null) throw new RangeError(problem);
  if (unread.length > 0) {
    logToApp(
      'warn',
      'Beatmap values of a stored project that could not be read were left out.',
      unread.join('\n'),
    );
  }
  const kept = new Set(settled.video.flatMap((track) => track.transitions.map(({ id }) => id)));
  const dropped = stored.video.flatMap((t) => t.transitions).filter(({ id }) => !kept.has(id));
  if (dropped.length > 0) {
    logToApp(
      'warn',
      'Transitions with no place on the time line of a stored project were left out.',
      JSON.stringify(dropped),
    );
  }
  return settled;
}

/** The background clips of a new time line start as the cards' styles and the player's dimming say. */
function backgroundsOf(
  scenes: ProjectScenes,
  gameplayDim: number,
  shape: FrameShape,
): BackgroundDefaults {
  return {
    gameplay: { dim: gameplayDim, blur: 0, colour: null },
    cards: cardBackgroundLooks(scenes, shape),
  };
}

/** The name of the built-in layout preset of two plays in `look` and `shape`. */
function twoPlaysPresetName(look: LookId, shape: FrameShape): string {
  const ending = shape === 'vertical' ? '-vertical' : '';
  return builtinLayoutPresetById(`builtin:${look}-of-two${ending}`)!.name;
}

/**
 * The tracks of a video made without a layout preset: the default look's elements, drawn with the
 * theme of the project's look for new player cards (the classic theme in the settings' accent in
 * a new project), so that they look like its cards.
 */
function defaultTracksOf(look: Pick<ProjectLook, 'scenes'>): LayoutPresetTracks {
  return defaultPresetTracks(look.scenes.playerCard[0]?.theme ?? CLASSIC_THEME);
}

/**
 * The stored project fitted to the play, or a new one laid out by its layout preset's rules and
 * tracks; a stored time line that does not pass is made again (`rebuilt`) with the project's own
 * look and shape. `gameplayDim` is 0–1. Throws a `PlayLoadError` when no time line can be made.
 */
export function projectOf(
  opened: OpenedProject,
  rules: Readonly<TimelineRules>,
  facts: Readonly<PlayFacts>,
  gameplayDim: number,
  others: PlaysFacts['others'] = [],
  /** The second play of a time line made again, when the stored one cannot be used; absent: one play. */
  again?: Beside,
): {
  project: StudioProject;
  origin: TimelineOrigin;
  notes: string[];
  /** Where a video time of the stored time line went in the fitted one (the identity for the same rate); absent for a time line made new. */
  map?: (t: number) => number;
} {
  const { look, kept, tracks: laidTracks, auto, beside } = opened;
  const songOffsetMs = kept?.songOffsetMs ?? opened.songOffsetMs ?? facts.songOffsetMs;
  const songOffset = songOffsetMs === undefined ? {} : { songOffsetMs };
  let notes: string[] = opened.notice === null ? [] : [opened.notice];
  const fresh = (side: Beside | undefined, scenes: ProjectLook['scenes']): StudioProject => {
    const shape = storedShapeOf(kept?.timeline);
    const laid = { unplaced: 0, dropped: 0 };
    const build = (tracks: LayoutPresetTracks): EditTimeline =>
      buildEditTimeline(
        {
          rules: opened.rules ?? rules,
          cards: firstLooksOf(scenes),
          tracks,
          facts,
          seed: opened.seed,
          backgrounds: backgroundsOf(scenes, gameplayDim, shape),
          styles: currentStyles(),
          shape,
        },
        laid,
      );
    const buildBoth = ({ replay, tracks, ...sides }: Beside): EditTimeline =>
      buildTwoPlaysTimeline(
        {
          ...sides,
          ...(tracks === undefined ? {} : { tracks, styles: currentStyles() }),
          ...(opened.secondSeed === undefined ? {} : { secondSeed: opened.secondSeed }),
          rules: opened.rules ?? rules,
          facts: { first: facts, others },
          second: replay,
          shape,
          seed: opened.seed,
          cards: firstLooksOf(scenes),
          backgrounds: backgroundsOf(scenes, gameplayDim, shape),
        },
        laid,
      );
    try {
      let timeline: EditTimeline;
      try {
        timeline =
          side === undefined ? build(laidTracks ?? defaultTracksOf(look)) : buildBoth(side);
      } catch (error) {
        // Tracks that do not fit the play (a limit) are not the play's problem: its time line
        // is made with the built-in tracks of the same look.
        const saved = side === undefined ? laidTracks : (side.tracks ?? null);
        if (!(error instanceof RangeError) || saved === null) throw error;
        let used: string;
        if (side === undefined) {
          timeline = build(defaultTracksOf(look));
          used = 'this play, so the tracks of Default are used';
        } else {
          const { tracks: _saved, ...builtin } = { ...side, look: lookOfTwoPlaysTracks(saved) };
          timeline = buildBoth(builtin);
          used = `these plays, so the tracks of ${twoPlaysPresetName(builtin.look, shape)} are used`;
        }
        notes = [...notes, `The layout preset’s tracks do not fit ${used}`];
        logToApp('warn', 'The tracks of a layout preset could not be laid on a play.', error);
      }
      notes = [...notes, ...layingNotes(laid)];
      return {
        ...look,
        scenes,
        ...(side && { layoutPresetId: null }),
        auto,
        timeline,
        inOut: { in: null, out: null },
        loudness: null,
        // A time line made again keeps the media list the stored project had.
        media: kept?.media ?? [],
        ...(kept?.website === undefined
          ? {}
          : { website: side === undefined ? withoutOthers(kept.website) : kept.website }),
        ...songOffset,
      };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      const message =
        'The timeline of this play could not be made. The logs folder (Settings → General) says more.';
      throw new PlayLoadError(message, { cause: error });
    }
  };
  if (kept === null) {
    const scenes =
      beside === undefined || beside.tracks !== undefined
        ? look.scenes
        : layoutPresetLook(`builtin:${beside.look}-of-two`)!.scenes;
    const project = fresh(beside, scenes);
    return { project, origin: 'new', notes };
  }
  try {
    const stored = usableTimeline(kept.timeline as EditTimeline);
    // Skins that earlier versions did not store are read as the first playfield clip's, which is
    // how they were drawn; the file gets them at the next save, not now.
    const read = withStoryboardSkins(
      withClipSkins(stored, currentStyles()),
      facts.storyboard?.skinSprites === true,
    );
    const fit = fitTimelineToPlayWithMap(read, { first: facts, others });
    const { timeline } = fit;
    const same = JSON.stringify(timeline) === JSON.stringify(read);
    // A slower play makes a very long video longer than one may be, say.
    const unfit = storedTimelineProblem(same ? read : timeline);
    if (unfit !== null) throw new RangeError(unfit);
    return {
      project: {
        ...look,
        auto,
        timeline: same ? read : timeline,
        // A play at another rate moves the marks with the clips they lie over.
        inOut: same ? kept.inOut : marksThrough(kept.inOut, fit.map, timelineEnd(timeline)),
        // A time line fitted to the play sounds different: its measure is made again.
        loudness: same ? kept.loudness : null,
        media: kept.media,
        ...(kept.madeChanges && { madeChanges: kept.madeChanges }),
        ...(kept.website === undefined ? {} : { website: kept.website }),
        ...songOffset,
      },
      origin: same ? 'kept' : 'fitted',
      notes,
      map: fit.map,
    };
  } catch (error) {
    // Only a time line that does not pass or fit is made again (made by another version, edited
    // by hand); anything else is a bug and is not hidden.
    if (!(error instanceof RangeError)) throw error;
    logToApp('warn', 'The time line of a project could not be used; a new one is made.', error);
    const project = fresh(again, look.scenes);
    return { project, origin: 'rebuilt', notes };
  }
}
