// The job of two plays (`withSecondPlay`) laid out as the application arranges them: its element
// clips are taken out and those of the arrangement put in, each from where the play it reads begins
// to where the plays have both ended.
import { checkExportJob } from '../packages/core/src/index.ts';
import type { ComponentTheme, ExportJob } from '../packages/core/src/index.ts';
import { clipEnd } from '../packages/core/src/edit/clips.ts';
import type { ElementClip, VideoClip } from '../packages/core/src/edit/edit-timeline.ts';
import {
  CLIP_DEFAULTS,
  restingTransform,
  videoTrack,
} from '../packages/core/src/edit/element-tracks.ts';
import { playField, playOf } from '../packages/core/src/edit/plays.ts';
import type { TwoPlaysArrangement } from '../packages/core/src/edit/two-plays-arrangement.ts';

export function arrangedJob(
  job: Readonly<ExportJob>,
  { playfields, elements }: TwoPlaysArrangement,
  theme: Readonly<ComponentTheme>,
): ExportJob {
  const copy = structuredClone(job) as ExportJob;
  const { timeline } = copy;
  const rate = timeline.clockRate;
  timeline.video = timeline.video
    .map((track) => ({
      ...track,
      clips: (track.clips as VideoClip[]).filter(({ kind }) => kind !== 'element'),
    }))
    .filter(({ clips }) => clips.length > 0) as typeof timeline.video;
  const clips = timeline.video.flatMap((track): VideoClip[] => track.clips);
  for (const clip of clips) {
    if (clip.kind !== 'playfield' && clip.kind !== 'fail') continue;
    const place = playfields.find(({ play }) => play === playOf(clip))!;
    clip.transform = restingTransform(place.rect);
    clip.transform.crop.value = [...place.crop];
  }
  const shown = clips.filter((clip) => clip.kind === 'playfield');
  const playsEnd = Math.max(...shown.map((one) => clipEnd(one, rate)));
  for (const [index, element] of elements.entries()) {
    const read = shown.filter((clip) => element.play === null || playOf(clip) === element.play);
    const first = read.reduce((a, b) => (b.start < a.start ? b : a));
    const clip: ElementClip = {
      id: `arranged-${index}`,
      kind: 'element',
      ...(element.play === null ? {} : playField(element.play)),
      start: first.start,
      ...CLIP_DEFAULTS,
      type: element.type,
      styleId: element.styleId,
      options: { ...element.options },
      theme: structuredClone(theme) as ComponentTheme,
      anchor: 'auto',
      duration: playsEnd - first.start,
      replay: { inPoint: first.inPoint },
      media: { inPoint: 0, speed: 1 },
      transform: restingTransform(element.rect),
    };
    timeline.video.push(videoTrack(`arranged-track-${index}`, element.type, [clip]));
  }
  // None of the elements shows a leaderboard, and a job has the boards its elements show alone.
  for (const { online } of [copy, ...(copy.others ?? [])]) online.boards = [];
  const used = new Set([...timeline.video, ...timeline.audio].map(({ group }) => group));
  timeline.groups = timeline.groups.filter(({ id }) => used.has(id));
  const problem = checkExportJob(copy);
  if (problem !== null) throw new Error(problem);
  return copy;
}
