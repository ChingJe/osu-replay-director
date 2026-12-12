// Clips lengthened past the end of their content: the end of a trim is open (a picture holds its
// last state, a sound is silent), a clip can always be dragged back to the length it started with,
// and a time line that has such a clip is still valid.
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, ElementClip, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { videoFrameAt } from '../src/media/video-info.ts';
import {
  audioTrack,
  element,
  facts,
  fail,
  FACTS,
  media,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { failAudio, levelAt, link, playTimeline, schedule } from './edit-audio-fixtures.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';
import { input, layersAt, ofKind } from './edit-plan-fixtures.ts';

const trim = (clip: string, edge: 'start' | 'end', to: number): TimelineEdit => ({
  op: 'trim',
  clips: [clip],
  edge,
  to,
  alone: false,
});

describe('a HUD clip shortened and dragged back', () => {
  // A replay that ends between two frames of the 20 ms grid, as a real one does.
  const real = facts({ start: 1000, end: 61_013 });
  const built = (): EditTimeline =>
    buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: structuredClone(DEFAULT_TIMELINE_RULES),
      tracks: DEFAULT_PRESET_TRACKS,
      facts: real,
    });
  const hud = (timeline: EditTimeline): ElementClip =>
    timeline.video
      .flatMap((track) => track.clips)
      .find((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'hitError')!;

  it('reaches its original length, and the frame after it', () => {
    let current = built();
    const first = hud(current);
    const end = first.start + first.duration;
    // The end is not on a frame: dragging it back lands on the next frame, past the replay.
    expect(end % 20).not.toBe(0);
    current = ok(current, trim(first.id, 'end', first.start + 30_000), {
      ...CTX,
      facts: real,
    }).timeline;
    expect(hud(current).duration).toBe(30_000);
    const frame = Math.ceil(end / 20) * 20;
    for (const to of [end, frame]) {
      const result = applyEdit(current, trim(first.id, 'end', to), CTX);
      expect(result.ok ? 'ok' : result.reason).toBe('ok');
    }
  });
});

describe('a play lengthened past the replay’s end', () => {
  // Beatmap 1000–61000 at rate 1; the clip reads 50000–65000.
  const extended = (): EditTimeline => playTimeline([[50_000, 65_000]]);

  it('is a valid time line', () => {
    expect(editTimelineProblem(extended(), { looks: 'stored', assets: [] })).toBeNull();
  });

  it('holds the replay’s last moment in the picture', () => {
    const value = input(extended(), { facts: FACTS });
    const play = (t: number) => ofKind(layersAt(value, t), 'play')[0]!;
    expect(play(5000).time).toBe(55_000);
    expect(play(11_000).time).toBe(61_000);
    expect(play(14_900).time).toBe(61_000);
  });

  it('is silent after the replay’s end in the sound', () => {
    const [sound] = schedule(extended()).gameplay;
    // 11 s of sound, then nothing: the clip's other 4 s are silent.
    expect(sound!.at).toBe(0);
    expect(sound!.duration).toBe(11_000);
    expect(levelAt(sound!.level, 10_000)).toBe(1);
  });

  it('lets a freeze failure carry the sound on from the replay’s end, as for an unextended play', () => {
    const failed = (outPoint: number): ReturnType<typeof schedule> => {
      const value = playTimeline([[0, outPoint]], 1, { playExtent: { start: 0, end: 5000 } });
      value.video[0]!.clips.push({ ...fail('f', 5000), style: 'freeze' });
      value.audio[0]!.clips.push(failAudio('fs', 5000, 1500));
      value.links.push(link('f', 'fs'));
      return schedule(value, {}, facts({ start: 0, end: 100_000, failTime: 5000 }));
    };
    for (const outPoint of [5000, 6000]) {
      const planned = failed(outPoint);
      const effect = planned.gameplay.find((entry) => entry.kind === 'fail')!;
      // No fade in: the failure sound is the play's sound going on.
      expect(levelAt(effect.level, 5000)).toBe(1);
      expect(planned.gameplay.find((entry) => entry.kind !== 'fail')!.duration).toBe(5000);
    }
  });

  it('keeps the part past the end when the play is fitted to another extent', () => {
    const value = extended();
    const fitted = fitTimelineToPlay(value, facts({ start: 1000, end: 41_000 }));
    const clip = fitted.video[0]!.clips[0] as PlayfieldClip;
    // It ran 4 s over the old end: it runs 4 s over the new one.
    expect(clip.outPoint).toBe(41_000 + 4000);
  });

  it('can be trimmed longer, and cannot start before the replay', () => {
    const result = ok(playTimeline([[50_000, 61_000]]), trim('c0', 'end', 15_000));
    expect((result.timeline.video[0]!.clips[0] as PlayfieldClip).outPoint).toBe(65_000);
    const early = applyEdit(extended(), trim('c0', 'start', -1000), CTX);
    expect(early.ok).toBe(false);
  });
});

describe('a video lengthened past the end of its file', () => {
  // The file has four frames, 40 ms apart (160 ms long); the clip shows it for 10 s.
  const presented = [0, 40_000, 80_000, 120_000];
  const long = (loop: boolean) =>
    input(
      timeline({
        video: [
          videoTrack('v', [
            element('v1', 'video', 1000, 10_000, {
              options: { loop },
              media: { inPoint: 0, speed: 1 },
            }),
          ]),
        ],
      }),
    );
  const frameAt = (value: ReturnType<typeof long>, at: number, loop: boolean): number => {
    const clock = ofKind(layersAt(value, at), 'element')[0]!.clock!;
    return videoFrameAt(presented, 160_000, loop, clock);
  };

  it('holds the last frame of the file, or starts over when it loops', () => {
    const once = long(false);
    // The clock runs on past the file's end; the frame it names is the last one, to the clip's end.
    expect(ofKind(layersAt(once, 5000), 'element')[0]!.clock).toBe(4000);
    expect(frameAt(once, 1100, false)).toBe(2);
    expect([
      frameAt(once, 1200, false),
      frameAt(once, 5000, false),
      frameAt(once, 10_900, false),
    ]).toEqual([3, 3, 3]);
    const looped = long(true);
    expect([frameAt(looped, 1200, true), frameAt(looped, 1000 + 321, true)]).toEqual([1, 0]);
  });
});

describe('a sound lengthened past the end of its file', () => {
  it('is scheduled for the whole clip, with its Loop deciding what is past the file', () => {
    const sound = (loop: boolean) =>
      timeline({
        audio: [
          audioTrack('a', [
            media('m', 0, 30_000, {
              loop,
              source: {
                kind: 'asset',
                asset: { sha256: 'a'.repeat(64), type: 'wav', name: 'x.wav' },
              },
            }),
          ]),
        ],
      });
    for (const loop of [false, true]) {
      const [item] = schedule(sound(loop)).media;
      // The clip's own length: where the file ends is the mix's to know (silence, or a repeat).
      expect([item!.at, item!.duration, item!.loop]).toEqual([0, 30_000, loop]);
    }
  });
});
