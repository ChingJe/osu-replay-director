import { describe, expect, it } from 'vitest';
import { hasEpilepsyWarning } from '../src/storyboard/epilepsy-warning.ts';

describe('hasEpilepsyWarning', () => {
  it('reads the flag of the general section', () => {
    expect(hasEpilepsyWarning('osu file format v14\n\n[General]\nEpilepsyWarning: 1\n')).toBe(true);
    expect(hasEpilepsyWarning('[General]\r\nAudioFilename: a.mp3\r\nEpilepsyWarning:1\r\n')).toBe(
      true,
    );
  });

  it('is off when it is 0, absent or in another section', () => {
    expect(hasEpilepsyWarning('[General]\nEpilepsyWarning: 0\n')).toBe(false);
    expect(hasEpilepsyWarning('[General]\nAudioFilename: a.mp3\n')).toBe(false);
    expect(hasEpilepsyWarning('[Metadata]\nEpilepsyWarning: 1\n')).toBe(false);
  });
});
