import { describe, expect, it } from 'vitest';
import { contentTypeFor, parseRange } from '../src/index.ts';

describe('contentTypeFor', () => {
  it('maps common extensions case-insensitively', () => {
    expect(contentTypeFor('Audio.MP3')).toBe('audio/mpeg');
    expect(contentTypeFor('hit300.PNG')).toBe('image/png');
    expect(contentTypeFor('index.html')).toBe('text/html; charset=utf-8');
    expect(contentTypeFor('map.osu')).toBe('text/plain; charset=utf-8');
  });

  it('falls back to octet-stream', () => {
    expect(contentTypeFor('file.unknown')).toBe('application/octet-stream');
    expect(contentTypeFor('noextension')).toBe('application/octet-stream');
  });
});

describe('parseRange', () => {
  it('returns null when there is no usable header', () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange('', 100)).toBeNull();
    expect(parseRange('items=0-1', 100)).toBeNull();
    expect(parseRange('bytes=0-1,5-6', 100)).toBeNull();
    expect(parseRange('bytes=-', 100)).toBeNull();
  });

  it('parses closed, open-ended and suffix ranges', () => {
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-1000', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=50-1000', 100)).toEqual({ start: 50, end: 99 });
  });

  it('reports unsatisfiable ranges', () => {
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=10-5', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=-0', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=0-0', 0)).toBe('unsatisfiable');
  });
});

describe('parseRange with a very long header', () => {
  it('ignores a header too long to be a range, in linear time', () => {
    const started = performance.now();
    expect(parseRange(`bytes=${' '.repeat(100_000)}x`, 1000)).toBeNull();
    expect(parseRange(`bytes=0-${' '.repeat(300)}`, 1000)).toBeNull();
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(parseRange('bytes=0-9', 1000)).toEqual({ start: 0, end: 9 });
  });
});
