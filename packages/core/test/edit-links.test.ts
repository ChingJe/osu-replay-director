import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { clipPlaces } from '../src/edit/clips.ts';
import {
  clickedClips,
  fadeLinkOf,
  isWholeLink,
  linkedPartners,
  linkOf,
  withLinkMembers,
  withoutClips,
} from '../src/edit/links.ts';
import {
  audioTrack,
  element,
  gameplay,
  media,
  playAudio,
  song,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

const FRAME = 1000 / 60;

/**
 * Two links: `l1` joins five clips, four of them covering 2000–6000 ms (a playfield clip, a text
 * clip, the play's sound and a sound file) and a text clip at 7000 ms; `l2` joins a song and a text clip.
 */
function many(): EditTimeline {
  return timeline({
    video: [
      videoTrack('v', [gameplay('g', 2000, 1000, 5000)]),
      videoTrack('w', [element('e', 'custom-text', 2000, 4000)]),
      videoTrack('u', [
        element('q', 'custom-text', 7000, 1000),
        element('x', 'custom-text', 9000, 1000),
      ]),
    ],
    audio: [
      audioTrack('a', [playAudio('ga', 2000, 1000, 5000), song('s', 9000, 0, 1000)]),
      audioTrack('b', [media('m', 2000, 4000)]),
    ],
    links: [
      { id: 'l1', clips: ['e', 'g', 'ga', 'm', 'q'], fadesLinked: true },
      { id: 'l2', clips: ['s', 'x'], fadesLinked: false },
    ],
  });
}

describe('linkOf and linkedPartners', () => {
  it('finds the link of a clip, whichever kind it is, and none for a clip with no link', () => {
    const value = many();
    for (const id of ['e', 'g', 'ga', 'm', 'q']) expect(linkOf(value, id)?.id).toBe('l1');
    expect(linkOf(value, 'x')?.id).toBe('l2');
    expect(linkOf(value, 'unknown')).toBeUndefined();
  });

  it('lists the clips linked to the listed ones that are not listed', () => {
    const value = many();
    expect([...linkedPartners(value, ['g'])].sort()).toEqual(['e', 'ga', 'm', 'q']);
    expect([...linkedPartners(value, ['g', 'ga'])].sort()).toEqual(['e', 'm', 'q']);
    expect([...linkedPartners(value, ['e', 'g', 'ga', 'm', 'q'])]).toEqual([]);
    expect([...linkedPartners(value, ['x'])]).toEqual(['s']);
    expect([...linkedPartners(value, ['unknown'])]).toEqual([]);
  });
});

describe('selecting links', () => {
  it('selects the whole link of a clicked clip, the clicked clip last; Alt or no link: that clip', () => {
    const value = many();
    expect(clickedClips(value, 'g', false)).toEqual(['e', 'ga', 'm', 'q', 'g']);
    expect(clickedClips(value, 'ga', false).at(-1)).toBe('ga');
    expect(clickedClips(value, 'g', true)).toEqual(['g']);
    expect(clickedClips(value, 'unknown', false)).toEqual(['unknown']);
  });

  it('adds the members of the links of the clips a box touched, once each', () => {
    const value = many();
    expect(withLinkMembers(value, ['x', 'g'])).toEqual(['x', 's', 'e', 'g', 'ga', 'm', 'q']);
    expect(withLinkMembers(value, ['unknown'])).toEqual(['unknown']);
  });

  it('knows a selection that is exactly one link', () => {
    const value = many();
    expect(isWholeLink(value, clickedClips(value, 'm', false))).toBe(true);
    expect(isWholeLink(value, ['g'])).toBe(false);
    expect(isWholeLink(value, ['e', 'g', 'ga', 'm'])).toBe(false);
    expect(isWholeLink(value, ['e', 'g', 'ga', 'm', 'q', 'x'])).toBe(false);
    expect(isWholeLink(value, [])).toBe(false);
  });
});

describe('withoutClips', () => {
  it('takes clips out of a link and keeps it while two or more are left', () => {
    const { links } = many();
    const rest = withoutClips(links, new Set(['g']));
    expect(rest.find((link) => link.id === 'l1')?.clips).toEqual(['e', 'ga', 'm', 'q']);
    expect(rest.find((link) => link.id === 'l2')?.clips).toEqual(['s', 'x']);
  });

  it('dissolves a link that is left with fewer than two clips', () => {
    const { links } = many();
    expect(withoutClips(links, new Set(['x'])).map((link) => link.id)).toEqual(['l1']);
    // `l1` keeps `ga` and `q` while two are left, and goes when one is.
    expect(withoutClips(links, new Set(['e', 'g', 'm'])).map((link) => link.id)).toEqual([
      'l1',
      'l2',
    ]);
    expect(withoutClips(links, new Set(['e', 'g', 'm', 'ga'])).map((link) => link.id)).toEqual([
      'l2',
    ]);
  });

  it('keeps links that name none of the clips as they are', () => {
    const { links } = many();
    expect(withoutClips(links, new Set(['nothing']))).toEqual(links);
  });
});

describe('fadeLinkOf', () => {
  function paired(): EditTimeline {
    return timeline({
      video: [videoTrack('v', [gameplay('g', 2000, 1000, 5000)])],
      audio: [audioTrack('a', [playAudio('ga', 2000, 1000, 5000), song('s', 9000, 0, 1000)])],
      links: [{ id: 'l1', clips: ['g', 'ga'], fadesLinked: true }],
    });
  }
  const of = (value: EditTimeline, id: string) => fadeLinkOf(value, id, FRAME, clipPlaces(value));

  it('names the partner from either side of a link whose fades are linked', () => {
    expect(of(paired(), 'g')).toEqual({ kind: 'partner', clips: ['ga'], link: 'l1' });
    expect(of(paired(), 'ga')).toEqual({ kind: 'partner', clips: ['g'], link: 'l1' });
  });

  it('is null for a clip with no link, an unknown clip and a link whose fades are not linked', () => {
    expect(of(paired(), 's')).toBe(null);
    expect(of(paired(), 'missing')).toBe(null);
    const apart = paired();
    apart.links[0]!.fadesLinked = false;
    expect(of(apart, 'g')).toBe(null);
    expect(of(many(), 'x')).toBe(null);
  });

  it('names every member that starts and ends with the clip, and only those', () => {
    // g, e, ga and m cover 2000–6000 ms; q is at 7000–8000. A picture's fade reaches the sounds
    // only, so e does not name the picture g.
    expect(of(many(), 'e')).toEqual({ kind: 'partner', clips: ['ga', 'm'], link: 'l1' });
    expect(of(many(), 'm')).toEqual({ kind: 'partner', clips: ['e', 'g', 'ga'], link: 'l1' });
    // q covers other time: nothing starts and ends with it.
    expect(of(many(), 'q')).toEqual({ kind: 'apart', clips: [], link: 'l1' });
  });

  it('never names a picture for a picture, and is null for a picture whose link holds no sound', () => {
    const pictures = timeline({
      video: [
        videoTrack('v', [element('e', 'custom-text', 0, 4000)]),
        videoTrack('w', [element('f', 'custom-text', 0, 4000)]),
      ],
      links: [{ id: 'l', clips: ['e', 'f'], fadesLinked: true }],
    });
    expect(of(pictures, 'e')).toBe(null);
    expect(of(pictures, 'f')).toBe(null);
    // With a sound beside them each picture follows the sound, and the sound both pictures.
    const withSound = timeline({
      video: pictures.video,
      audio: [audioTrack('a', [media('m', 0, 4000)])],
      links: [{ id: 'l', clips: ['e', 'f', 'm'], fadesLinked: true }],
    });
    expect(of(withSound, 'e')).toEqual({ kind: 'partner', clips: ['m'], link: 'l' });
    expect(of(withSound, 'm')).toEqual({ kind: 'partner', clips: ['e', 'f'], link: 'l' });
  });

  it('is apart when no member starts or ends with the clip (half a frame is level)', () => {
    const moved = paired();
    moved.audio[0]!.clips[0]!.start = 2000 + FRAME;
    expect(of(moved, 'g')).toEqual({ kind: 'apart', clips: [], link: 'l1' });
    const shorter = paired();
    (shorter.audio[0]!.clips[0] as { outPoint: number }).outPoint = 4000;
    expect(of(shorter, 'g')?.kind).toBe('apart');
    const nearly = paired();
    nearly.audio[0]!.clips[0]!.start = 2000 + FRAME / 4;
    expect(of(nearly, 'g')?.kind).toBe('partner');
    const trimmed = paired();
    (trimmed.video[0]!.clips[0] as { outPoint: number }).outPoint = 5000 - FRAME / 4;
    expect(of(trimmed, 'g')?.kind).toBe('partner');
  });
});
