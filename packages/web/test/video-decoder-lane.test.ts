// One decoder on which the views of a video take turns: whose frames are whose, and when it closes.
import { describe, expect, it } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { DecoderLane } from '../src/render/media/decoder-lane.ts';
import type { LaneVideo } from '../src/render/media/decoder-lane.ts';
import type { DecodedFrame, TrackDecoder } from '../src/render/media/track-decoder.ts';
import type { VideoView } from '../src/render/media/video-view.ts';

/** A lane whose decoder gives the frames, and ends its decodes, when the test says so. */
function openLane() {
  const names = new Map<VideoView, string>();
  const view = (name: string): VideoView => {
    const made = {} as VideoView;
    names.set(made, name);
    return made;
  };
  const frames: string[] = [];
  const log: string[] = [];
  let give: (index: number) => void = () => {};
  let end: () => void = () => {};
  const video: LaneVideo = {
    open: (_inWorker, onFrame) => {
      give = (index) => onFrame(index, { timestamp: index, close: () => {} } as DecodedFrame);
      return {
        decode: () => new Promise<void>((resolve) => (end = resolve)),
        close: () => void log.push('decoder closed'),
      } as unknown as TrackDecoder;
    },
    opened: () => {},
    workerBroke: () => {},
    held: () => false,
    frame: (index, _frame, of) => void frames.push(`${index} for ${names.get(of)}`),
    closed: () => void log.push('lane closed'),
  };
  const lane = new DecoderLane(video, 100, false);
  return {
    lane,
    view,
    frames,
    log,
    decode: (of: VideoView, index: number, keep: number) =>
      lane.run(() => lane.decode(of, index, keep)),
    give: (index: number) => give(index),
    end: () => end(),
  };
}

describe('a decoder the views of a video take turns on', () => {
  it('gives a frame that comes out late to the view it was decoded for', async () => {
    const { view, frames, decode, give, end } = openLane();
    const [a, b] = [view('a'), view('b')];
    const first = decode(a, 100, 8);
    await nextTurn();
    give(100);
    end();
    await first;
    const second = decode(b, 300, 8);
    await nextTurn();
    give(101);
    give(300);
    end();
    await second;
    expect(frames).toEqual(['100 for a', '101 for a', '300 for b']);
  });

  it('stands where the view of its latest decode left it, and no other', async () => {
    const { lane, view, decode, end } = openLane();
    const [a, b] = [view('a'), view('b')];
    expect(lane.isWhereLeft(a)).toBe(false);
    for (const of of [a, b]) {
      const decoded = decode(of, 100, 1);
      await nextTurn();
      end();
      await decoded;
    }
    expect([lane.isWhereLeft(a), lane.isWhereLeft(b)]).toEqual([false, true]);
  });

  it('closes, no longer needed, once the decode under way has ended, and counts until then', async () => {
    const { lane, view, log, decode, end } = openLane();
    const decoded = decode(view('a'), 100, 1);
    await nextTurn();
    lane.retire();
    await nextTurn();
    expect(log).toEqual([]);
    end();
    await decoded;
    await nextTurn();
    expect(log).toEqual(['decoder closed', 'lane closed']);
  });
});
