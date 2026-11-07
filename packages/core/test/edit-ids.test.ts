import { describe, expect, it } from 'vitest';
import { TRACK_ID } from '../src/edit/edit-timeline.ts';
import { takenIds, uniqueId } from '../src/edit/ids.ts';
import { audioTrack, element, timeline, videoGroup, videoTrack } from './edit-fixtures.ts';

describe('uniqueId', () => {
  it('adds a number to an id that is taken, and takes the id', () => {
    const taken = new Set(['logo', 'logo-2']);
    expect(uniqueId(taken, 'logo')).toBe('logo-3');
    expect(uniqueId(taken, 'logo')).toBe('logo-4');
    expect(uniqueId(taken, 'fresh')).toBe('fresh');
    expect(taken.has('fresh')).toBe(true);
  });

  it('cuts the id short to make room for the number, so that it stays an id', () => {
    const long = 'a'.repeat(32);
    const taken = new Set([long]);
    const next = uniqueId(taken, long);
    expect(next).toBe(`${'a'.repeat(30)}-2`);
    expect(TRACK_ID.test(next)).toBe(true);
    const third = uniqueId(taken, long);
    expect(third).toBe(`${'a'.repeat(30)}-3`);
    // Ten and more: the number takes more room.
    for (let n = 4; n < 10; n++) uniqueId(taken, long);
    const tenth = uniqueId(taken, long);
    expect(tenth).toBe(`${'a'.repeat(29)}-10`);
    expect(TRACK_ID.test(tenth)).toBe(true);
  });
});

describe('takenIds', () => {
  it('holds the ids of groups, tracks, clips and links', () => {
    const one = timeline({
      video: [videoTrack('v1', [element('e1', 'custom-text', 0, 1000)])],
      audio: [audioTrack('a1', [])],
      groups: [videoGroup('g1')],
      links: [{ id: 'l1', video: 'e1', audio: 'x', sync: 0, fadesLinked: true }],
    });
    expect([...takenIds(one)].sort()).toEqual(['a1', 'e1', 'g1', 'l1', 'v1']);
  });
});
