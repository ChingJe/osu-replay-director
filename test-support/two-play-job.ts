// Export jobs of two plays for tests: a replay's job with a copy of every clip that can be of a
// play for the second one, on tracks of its own.
import { NEWEST_EXPORT_JOB_VERSION, parseLibraryId } from '../packages/core/src/index.ts';
import type { ExportJob, ExportOnline } from '../packages/core/src/index.ts';
import { canNameAPlay } from '../packages/core/src/edit/plays.ts';
import type { AudioClip, EditTimeline, VideoClip } from '../packages/core/src/edit/index.ts';
import type { VideoTrack, VideoTransition } from '../packages/core/src/edit/edit-timeline.ts';
import { sampleReplayJob } from './export-job.ts';
import { EMPTY_ONLINE } from './scene-data.ts';

export interface SecondPlay {
  /** `<source>:<hash of the file>`, as the library has it. */
  replayId: string;
  playExtent: { start: number; end: number };
  online?: ExportOnline;
}

function copies<C extends VideoClip | AudioClip>(clips: readonly C[]): C[] {
  return clips
    .filter((clip) => canNameAPlay(clip.kind))
    .map((clip) => ({ ...structuredClone(clip), id: `${clip.id}-2`, play: 2 }));
}

/** The transitions of `track` between clips `copies` copies, of the copies. */
function copiedTransitions({ clips, transitions }: VideoTrack): VideoTransition[] {
  const copied = new Set(clips.filter(({ kind }) => canNameAPlay(kind)).map(({ id }) => id));
  return transitions.flatMap((transition): VideoTransition[] => {
    const { at } = transition;
    if (at.edge === 'join') {
      if (!copied.has(at.left) || !copied.has(at.right)) return [];
      const joined = { ...at, left: `${at.left}-2`, right: `${at.right}-2` };
      return [{ ...transition, id: `${transition.id}-2`, at: joined }];
    }
    if (!copied.has(at.clip)) return [];
    return [{ ...transition, id: `${transition.id}-2`, at: { ...at, clip: `${at.clip}-2` } }];
  });
}

/** `timeline` with the clips of a second play, copies of those of `from`, on tracks above. */
function withSecondClips(
  timeline: EditTimeline,
  { replayId, playExtent }: Pick<SecondPlay, 'replayId' | 'playExtent'>,
  from: EditTimeline = timeline,
): EditTimeline {
  const beside = <T extends EditTimeline['video'][number] | EditTimeline['audio'][number]>(
    tracks: readonly T[],
    more: (track: T) => object,
  ): T[] =>
    tracks.flatMap((track) => {
      const clips = copies(track.clips as (VideoClip | AudioClip)[]);
      if (clips.length === 0) return [];
      return [
        { ...track, id: `${track.id}-2`, group: null, clips, ...more(track) } as unknown as T,
      ];
    });
  return {
    ...timeline,
    others: [
      {
        play: 2,
        replay: { kind: 'replay', hash: parseLibraryId(replayId)!.id },
        playExtent: { ...playExtent },
      },
    ],
    video: [
      ...timeline.video,
      ...beside(from.video, (track) => ({ transitions: copiedTransitions(track) })),
    ],
    audio: [...timeline.audio, ...beside(from.audio, () => ({}))],
  };
}

/** `job`, of a replay, with a second play: with copies of the clips of `from`. */
export function withSecondPlay(
  job: ExportJob,
  second: SecondPlay,
  from: EditTimeline = job.timeline,
): ExportJob {
  if (job.source.kind !== 'replay') throw new Error('Only the job of a replay takes a second play');
  return {
    ...job,
    version: NEWEST_EXPORT_JOB_VERSION,
    timeline: withSecondClips(job.timeline, second, from),
    others: [
      {
        play: 2,
        source: { ...structuredClone(job.source), replayId: second.replayId },
        online: structuredClone(second.online ?? EMPTY_ONLINE) as ExportOnline,
      },
    ],
  };
}

export function sampleTwoPlayJob(): ExportJob {
  const job = sampleReplayJob();
  return withSecondPlay(job, {
    replayId: `stable:${'b'.repeat(32)}`,
    playExtent: { start: 1000, end: 50_000 },
  });
}
