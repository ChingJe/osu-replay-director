import { describe, expect, it } from 'vitest';
import { sampleProfile } from '../../../test-support/profiles.ts';
import { Invalid } from '../src/field-checks.ts';
import { checkProfile } from '../src/profile/check-profile.ts';
import { profileChanges } from '../src/profile/profile-changes.ts';
import { PROFILE_LIMITS } from '../src/profile/profile.ts';
import { DEFAULT_YOUTUBE_TEMPLATES, checkYoutubeTemplates } from '../src/thumbnail/youtube-text.ts';

describe('the default templates', () => {
  it('pass the check, and end by telling how the video was made', () => {
    expect(checkYoutubeTemplates(DEFAULT_YOUTUBE_TEMPLATES, 'youtube')).toEqual(
      DEFAULT_YOUTUBE_TEMPLATES,
    );
    expect(DEFAULT_YOUTUBE_TEMPLATES.description.split('\n').at(-1)).toBe(
      'Rendered locally with osu-replay-director.',
    );
    // Nothing of the default needs the osu! API (the leaderboard place would print "#" alone).
    expect(
      `${DEFAULT_YOUTUBE_TEMPLATES.title}${DEFAULT_YOUTUBE_TEMPLATES.description}`,
    ).not.toMatch(/\{rank\}/);
  });
});

describe('the templates as data', () => {
  const check = (value: unknown): string | null => {
    try {
      checkYoutubeTemplates(value, 'youtube');
      return null;
    } catch (error) {
      if (error instanceof Invalid) return error.message;
      throw error;
    }
  };

  it('takes empty texts, and refuses what is not the templates within their limits', () => {
    expect(check({ title: '', description: '' })).toBeNull();
    expect(check({ title: 'x'.repeat(PROFILE_LIMITS.youtubeTitle), description: '' })).toBeNull();
    expect(check({ title: 'x'.repeat(501), description: '' })).toMatch(/^youtube\.title /);
    expect(check({ title: '', description: 'x'.repeat(10_001) })).toMatch(/^youtube\.description /);
    expect(check({ title: '' })).not.toBeNull();
    expect(check({ title: '', description: '', extra: 1 })).not.toBeNull();
    expect(check({ title: 1, description: '' })).not.toBeNull();
    expect(check({ title: 'a\0b', description: '' })).not.toBeNull();
    // A title is one line; a description may have many.
    expect(check({ title: 'a\nb', description: '' })).toBe(
      'youtube.title must be a text of one line',
    );
    expect(check({ title: 'a\rb', description: '' })).toBe(
      'youtube.title must be a text of one line',
    );
    expect(check({ title: 'a', description: 'b\r\nc\nd' })).toBeNull();
    expect(check(null)).not.toBeNull();
  });

  it('is a part of a profile, and its changes are told by text', () => {
    const profile = sampleProfile();
    profile.parts.youtube = { ...DEFAULT_YOUTUBE_TEMPLATES };
    expect(checkProfile(profile)).toBeNull();
    const saved = profile.parts;
    expect(profileChanges(saved, { youtube: { ...DEFAULT_YOUTUBE_TEMPLATES } })).toEqual([]);
    expect(
      profileChanges(saved, {
        youtube: { title: '{player}', description: DEFAULT_YOUTUBE_TEMPLATES.description },
      }),
    ).toEqual([{ part: 'youtube', label: 'YouTube title', from: '', to: 'changed' }]);
    expect(profileChanges(saved, { youtube: { title: '', description: '' } })).toEqual([
      { part: 'youtube', label: 'YouTube title', from: '', to: 'changed' },
      { part: 'youtube', label: 'YouTube description', from: '', to: 'changed' },
    ]);
  });
});
