/** Where a project uses a file, in words. */
import { describe, expect, it } from 'vitest';
import { usesOf } from '../src/projects/uses.ts';

const HASH = 'a'.repeat(64);

describe('where a project uses a file', () => {
  it('names an element of a part by its name, or its id when it has none', () => {
    const project = {
      thumbnail: {
        elements: [
          { id: 'custom-1', name: 'My logo', options: { file: HASH } },
          { id: 'custom-2', name: null, options: { file: HASH } },
          { id: 'custom-3', name: 'Other', options: { file: 'b'.repeat(64) } },
        ],
      },
    };
    expect(usesOf(project, HASH)).toEqual(['My logo', 'custom-2']);
  });

  it('names a clip of the time line by its track and its start, not by the file’s own name', () => {
    const project = {
      timeline: {
        audio: [
          {
            id: 'a2',
            name: 'A2 Music',
            clips: [
              {
                id: 'long-1',
                start: 10_000,
                source: { kind: 'asset', asset: { sha256: HASH, type: 'wav', name: 'voice.wav' } },
              },
              { id: 'long-2', start: 75_000, source: { kind: 'asset', asset: { sha256: HASH } } },
            ],
          },
        ],
      },
    };
    expect(usesOf(project, HASH)).toEqual(['A2 Music · 0:10', 'A2 Music · 1:15']);
  });

  it('names the thumbnail by its part, and a place it cannot name by the project', () => {
    expect(
      usesOf({ thumbnail: { elements: [{ source: { sha256: HASH, name: 'face.png' } }] } }, HASH),
    ).toEqual(['Thumbnail']);
    expect(usesOf({ other: HASH }, HASH)).toEqual(['The project']);
    expect(usesOf({ other: 'nothing' }, HASH)).toEqual([]);
  });

  it('tells at most a few places, and survives data nested too deep', () => {
    const many = {
      thumbnail: { elements: Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, f: HASH })) },
    };
    expect(usesOf(many, HASH)).toHaveLength(5);
    let deep: unknown = HASH;
    for (let i = 0; i < 200; i++) deep = { child: deep };
    expect(usesOf(deep, HASH)).toEqual([]);
  });
});
