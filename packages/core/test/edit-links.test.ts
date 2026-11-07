import { describe, expect, it } from 'vitest';
import type { EditTimeline, GameplayClip } from '../src/edit/edit-timeline.ts';
import {
  clipOrigin,
  fadeLinkOf,
  gameplayAudioPair,
  isNaturalPair,
  linkOffset,
} from '../src/edit/links.ts';
import {
  audioTrack,
  element,
  fail,
  gameplay,
  media,
  playAudio,
  scene,
  song,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

const FRAME = 1000 / 60;

describe('clipOrigin', () => {
  it('is where the source’s time 0 falls, for every kind', () => {
    expect(clipOrigin(gameplay('g', 5000, 3000, 9000), 1.5)).toBe(5000 - 2000);
    expect(clipOrigin(playAudio('a', 5000, 3000, 9000), 1.5)).toBe(3000);
    expect(clipOrigin(scene('s', 5000, 2000, { inPoint: 400 }), 1.5)).toBe(4600);
    expect(clipOrigin(media('m', 5000, 2000, { inPoint: 700 }), 1.5)).toBe(4300);
    expect(clipOrigin(element('e', 'x', 5000, 2000, { media: { inPoint: 250 } }), 1.5)).toBe(4750);
    expect(clipOrigin(song('n', 5000, 3000, 1000), 1.5)).toBe(2000);
    expect(clipOrigin(song('n', 5000, 3000, 1000, 'play'), 1.5)).toBe(3000);
    const failSound = { ...playAudio('f', 5000, 0, 1000), part: 'fail', duration: 1500 } as never;
    expect(clipOrigin(failSound, 1.5)).toBe(5000);
    expect(clipOrigin(fail('x', 5000), 1.5)).toBe(5000);
  });

  it('does not move when a clip is trimmed on the left', () => {
    const clip = gameplay('g', 5000, 3000, 9000);
    const trimmed = { ...clip, start: 6000, inPoint: 3000 + 1000 * 1.5 };
    expect(clipOrigin(trimmed, 1.5)).toBe(clipOrigin(clip, 1.5));
  });
});

describe('linkOffset', () => {
  function linked(): EditTimeline {
    return timeline({
      video: [
        videoTrack('v', [gameplay('g', 2000, 1000, 5000), scene('c', 6000, 3000)]),
        videoTrack('w', [element('e', 'custom-video', 0, 4000)]),
      ],
      audio: [
        audioTrack('a', [playAudio('ga', 2000, 1000, 5000), song('s', 6000, 30_000, 3000)]),
        audioTrack('b', [media('m', 0, 4000)]),
      ],
      links: [
        { id: 'l1', video: 'g', audio: 'ga', sync: 0, fadesLinked: true },
        { id: 'l2', video: 'c', audio: 's', sync: 30_000, fadesLinked: true },
        { id: 'l3', video: 'e', audio: 'm', sync: 0, fadesLinked: true },
      ],
    });
  }

  it('is 0 for natural pairs lined up, and for a card and its song at the sync they were linked at', () => {
    const value = linked();
    expect(linkOffset(value, 'l1')).toBe(0);
    expect(linkOffset(value, 'l2')).toBe(0);
    expect(linkOffset(value, 'l3')).toBe(0);
  });

  it('shows how far one side moved alone, with the video’s sign', () => {
    const value = linked();
    value.audio[0]!.clips[0]!.start += 350;
    expect(linkOffset(value, 'l1')).toBe(-350);
    value.video[1]!.clips[0]!.start += 100;
    expect(linkOffset(value, 'l3')).toBe(100);
    // A slip of the sound alone: its content moves, so the pair is out of sync.
    (value.audio[0]!.clips[1] as { inPoint: number }).inPoint += 200;
    expect(linkOffset(value, 'l2')).toBe(200);
  });

  it('follows the rate for a gameplay pair: both sides change together', () => {
    const value = linked();
    value.clockRate = 1.5;
    expect(linkOffset(value, 'l1')).toBe(0);
  });

  it('refuses an unknown link and a link of a missing clip', () => {
    const value = linked();
    expect(() => linkOffset(value, 'nothing')).toThrow(RangeError);
    value.links[0] = { id: 'l1', video: 'gone', audio: 'ga', sync: 0, fadesLinked: true };
    expect(() => linkOffset(value, 'l1')).toThrow(RangeError);
  });

  it('knows the natural pairs', () => {
    const value = linked();
    const [g, c] = value.video[0]!.clips as [GameplayClip, never];
    const [ga, s] = value.audio[0]!.clips;
    expect(isNaturalPair(g, ga!)).toBe(true);
    expect(isNaturalPair(c, s!)).toBe(false);
    expect(isNaturalPair(g, s!)).toBe(false);
    const e = value.video[1]!.clips[0]!;
    expect(isNaturalPair(e, value.audio[1]!.clips[0]!)).toBe(true);
    expect(
      isNaturalPair(e, media('m', 0, 4000, { source: { kind: 'element', elementId: 'other' } })),
    ).toBe(false);
  });
});

describe('gameplayAudioPair', () => {
  function paired(): EditTimeline {
    return timeline({
      video: [videoTrack('v', [gameplay('g', 2000, 1000, 5000)])],
      audio: [audioTrack('a', [playAudio('ga', 2000, 1000, 5000), song('s', 9000, 0, 1000)])],
      links: [{ id: 'l1', video: 'g', audio: 'ga', sync: 0, fadesLinked: true }],
    });
  }

  it('pairs linked gameplay audio in sync with the same range', () => {
    expect(gameplayAudioPair(paired(), 'ga', FRAME)).toBe('g');
  });

  it('does not pair audio unlinked, out of sync, or of another range', () => {
    const unlinked = paired();
    unlinked.links = [];
    expect(gameplayAudioPair(unlinked, 'ga', FRAME)).toBe(null);
    const late = paired();
    late.links[0]!.sync = FRAME;
    expect(gameplayAudioPair(late, 'ga', FRAME)).toBe(null);
    // Under half a frame is in sync.
    const nearly = paired();
    nearly.links[0]!.sync = FRAME / 4;
    expect(gameplayAudioPair(nearly, 'ga', FRAME)).toBe('g');
    const shorter = paired();
    (shorter.audio[0]!.clips[0] as { outPoint: number }).outPoint = 4000;
    expect(gameplayAudioPair(shorter, 'ga', FRAME)).toBe(null);
    expect(gameplayAudioPair(paired(), 's', FRAME)).toBe(null);
    expect(gameplayAudioPair(paired(), 'missing', FRAME)).toBe(null);
  });
});

describe('fadeLinkOf', () => {
  function paired(): EditTimeline {
    return timeline({
      video: [videoTrack('v', [gameplay('g', 2000, 1000, 5000)])],
      audio: [audioTrack('a', [playAudio('ga', 2000, 1000, 5000), song('s', 9000, 0, 1000)])],
      links: [{ id: 'l1', video: 'g', audio: 'ga', sync: 0, fadesLinked: true }],
    });
  }

  it('names the partner from either side of a link whose fades are linked', () => {
    expect(fadeLinkOf(paired(), 'g', FRAME)).toEqual({ kind: 'partner', clip: 'ga', link: 'l1' });
    expect(fadeLinkOf(paired(), 'ga', FRAME)).toEqual({ kind: 'partner', clip: 'g', link: 'l1' });
  });

  it('is null for a clip with no link, an unknown clip and a link whose fades are not linked', () => {
    expect(fadeLinkOf(paired(), 's', FRAME)).toBe(null);
    expect(fadeLinkOf(paired(), 'missing', FRAME)).toBe(null);
    const apart = paired();
    apart.links[0]!.fadesLinked = false;
    expect(fadeLinkOf(apart, 'g', FRAME)).toBe(null);
  });

  it('is apart when the pair is out of sync, or starts or ends apart (half a frame is level)', () => {
    const late = paired();
    late.links[0]!.sync = FRAME;
    expect(fadeLinkOf(late, 'g', FRAME)?.kind).toBe('apart');
    const nearly = paired();
    nearly.links[0]!.sync = FRAME / 4;
    expect(fadeLinkOf(nearly, 'g', FRAME)?.kind).toBe('partner');
    const shorter = paired();
    (shorter.audio[0]!.clips[0] as { outPoint: number }).outPoint = 4000;
    expect(fadeLinkOf(shorter, 'g', FRAME)?.kind).toBe('apart');
    const moved = paired();
    moved.audio[0]!.clips[0]!.start = 2000 + FRAME;
    expect(fadeLinkOf(moved, 'g', FRAME)?.kind).toBe('apart');
    const trimmed = paired();
    (trimmed.video[0]!.clips[0] as { outPoint: number }).outPoint = 5000 - FRAME / 4;
    expect(fadeLinkOf(trimmed, 'g', FRAME)?.kind).toBe('partner');
  });
});
