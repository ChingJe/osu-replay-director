import { TRACKS_CONTEXT } from './tracks-context.ts';
import { describe, expect, it } from 'vitest';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { Invalid } from '../src/field-checks.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { LAYOUT_PRESET_LIMITS } from '../src/layout-presets/layout-preset.ts';
import type { TextValues } from '../src/text-template.ts';
import {
  DEFAULT_YOUTUBE_TEMPLATES,
  checkYoutubeTemplates,
  upgradedYoutubeTemplates,
  youtubeText,
} from '../src/thumbnail/youtube-text.ts';

const values: TextValues = {
  player: 'Sample Player',
  artist: 'Lumen Drift',
  title: 'Velvet Horizon',
  diff: 'Insane',
  mapper: 'Some Mapper',
  stars: '6.84',
  mods: 'HDDT',
  acc: '98.71',
  pp: '412',
  combo: '1203',
  maxcombo: '1210',
  misses: '0',
  rank: '12',
  status: 'FC',
  skin: 'Clean',
  beatmap_url: 'https://osu.ppy.sh/beatmapsets/1#osu/2',
};

describe('the default templates', () => {
  it('fill in a title and a description with every value', () => {
    const filled = youtubeText(DEFAULT_YOUTUBE_TEMPLATES, values);
    expect(filled.title.text).toBe(
      'Sample Player | Lumen Drift - Velvet Horizon [Insane] +HDDT 98.71% 412pp FC',
    );
    expect(filled.description.text.split('\n')).toEqual([
      'Sample Player plays Lumen Drift - Velvet Horizon [Insane] (6.84★) +HDDT',
      '98.71% · 412pp · 1203/1210x · FC',
      '',
      'Beatmap: https://osu.ppy.sh/beatmapsets/1#osu/2',
      'Mapped by Some Mapper',
      'Skin: Clean',
      '',
      'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
    ]);
    expect(filled.title.unknownTokens).toEqual([]);
    expect(filled.description.unknownTokens).toEqual([]);
    expect(filled.angleBrackets).toBe(false);
    expect(filled.title).toMatchObject({ limit: 100, over: false });
    expect(filled.description).toMatchObject({ limit: 5000, over: false });
  });

  it('write four-digit numbers as they are, with no separator between thousands', () => {
    const big = youtubeText(DEFAULT_YOUTUBE_TEMPLATES, { ...values, pp: '1229', combo: '9288' });
    expect(big.title.text).toContain('1229pp');
    expect(big.description.text).toContain('1229pp · 9288/1210x');
  });

  it('pass the check, and write nothing for values a source does not have', () => {
    expect(checkYoutubeTemplates(DEFAULT_YOUTUBE_TEMPLATES, 'youtube')).toEqual(
      DEFAULT_YOUTUBE_TEMPLATES,
    );
    expect(DEFAULT_YOUTUBE_TEMPLATES.description.split('\n').at(-1)).toBe(
      'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
    );
    expect(youtubeText(DEFAULT_YOUTUBE_TEMPLATES, {}).title.text).toBe('');
    // Nothing of the default needs the osu! API (the leaderboard place would print "#" alone).
    expect(
      `${DEFAULT_YOUTUBE_TEMPLATES.title}${DEFAULT_YOUTUBE_TEMPLATES.description}`,
    ).not.toMatch(/\{rank\}/);
  });
});

describe('the templates of earlier versions', () => {
  const lines = [
    '{player} plays {artist} - {title} [{diff}] ({stars}★) +{mods}',
    '{acc}% · {pp}pp · {combo}/{maxcombo}x · {misses} miss',
    '',
    'Beatmap: {beatmap_url}',
    'Mapped by {mapper}',
    'Skin: {skin}',
    '',
  ];
  const title = '{player} | {artist} - {title} [{diff}] +{mods} {acc}% {pp}pp {status}';
  const credits = [
    'Rendered locally with osu-replay-director.',
    'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
  ];

  it('become today’s default when they are word for word an earlier default', () => {
    for (const credit of credits) {
      const description = [...lines, credit].join('\n');
      expect(upgradedYoutubeTemplates({ title, description })).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
    }
    expect(upgradedYoutubeTemplates(DEFAULT_YOUTUBE_TEMPLATES)).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
  });

  it('stay as typed when they are edited in any way', () => {
    const description = [...lines, credits[0]!].join('\n');
    for (const edited of [`${description} `, description.replace('Skin', 'Used skin'), '']) {
      expect(upgradedYoutubeTemplates({ title: 'x', description: edited })).toEqual({
        title: 'x',
        description: edited,
      });
    }
    expect(upgradedYoutubeTemplates({ title: `${title} `, description: 'd' }).title).toBe(
      `${title} `,
    );
  });
});

describe('the default templates without a value', () => {
  const without = (...keys: string[]): TextValues => {
    const copy: Record<string, string> = { ...values };
    for (const key of keys) delete copy[key];
    return copy;
  };
  const filled = (given: TextValues) => youtubeText(DEFAULT_YOUTUBE_TEMPLATES, given);

  it('leave out the pp, with its unit, of a play that has none', () => {
    const play = filled({ ...without('pp'), pp: '' });
    expect(play.title.text).toBe(
      'Sample Player | Lumen Drift - Velvet Horizon [Insane] +HDDT 98.71% FC',
    );
    expect(play.description.text.split('\n')[1]).toBe('98.71% · 1203/1210x · FC');
  });

  it('say that a failed play failed, with no pp and no trailing space', () => {
    const play = filled({ ...without('pp'), status: 'FAILED' });
    expect(play.title.text).toBe(
      'Sample Player | Lumen Drift - Velvet Horizon [Insane] +HDDT 98.71% FAILED',
    );
    expect(play.title.text.endsWith(' ')).toBe(false);
    expect(play.description.text.split('\n')[1]).toBe('98.71% · 1203/1210x · FAILED');
  });

  it('leave out the stars, the combo and the page of the beatmap when they are not known', () => {
    const play = filled({ ...without('stars', 'maxcombo', 'beatmap_url') });
    const lines = play.description.text.split('\n');
    expect(lines[0]).toBe('Sample Player plays Lumen Drift - Velvet Horizon [Insane] +HDDT');
    expect(lines[1]).toBe('98.71% · 412pp · FC');
    expect(lines).not.toContain('Beatmap: ');
    expect(play.description.text).not.toMatch(/Beatmap|\(★\)|\/x| {2}|\n\n\n/);
    expect(lines.at(-1)).toContain('Made with');
  });

  it('keep one blank line, not two, when the lines of the page, mapper and skin are all left out', () => {
    const play = filled(without('beatmap_url', 'mapper', 'skin'));
    const lines = play.description.text.split('\n');
    expect(lines).toEqual([
      'Sample Player plays Lumen Drift - Velvet Horizon [Insane] (6.84★) +HDDT',
      '98.71% · 412pp · 1203/1210x · FC',
      '',
      'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
    ]);
  });

  it('write nothing but what is known when the scene data failed', () => {
    const play = filled({});
    expect(play.title.text).toBe('');
    expect(play.description.text).toBe(
      'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
    );
  });
});

describe('the length of the filled-in text', () => {
  const title = (text: string) => youtubeText({ title: text, description: '' }, values).title;

  it('counts code points: an emoji and a CJK character are one each', () => {
    expect(title('🎵').length).toBe(1);
    expect('🎵'.length).toBe(2);
    expect(title('東方').length).toBe(2);
    expect(title('é').length).toBe(1);
    // A sequence joined by ZWJ is several code points, as YouTube counts it.
    expect(title('👩‍💻').length).toBe(3);
    expect(title('{player}').length).toBe(13);
  });

  it('is over YouTube’s limit past 100 characters in a title', () => {
    expect(title('🎵'.repeat(100))).toMatchObject({ length: 100, over: false });
    expect(title('🎵'.repeat(101))).toMatchObject({ length: 101, over: true });
    expect(title('東'.repeat(101)).over).toBe(true);
  });

  it('is over YouTube’s limit past 5,000 characters in a description', () => {
    const description = (text: string) =>
      youtubeText({ title: '', description: text }, values).description;
    expect(description('x'.repeat(5000))).toMatchObject({ length: 5000, over: false });
    expect(description('x'.repeat(5001))).toMatchObject({ length: 5001, over: true });
    // A token counts as its value, not as written.
    expect(description(`${'x'.repeat(4990)}{player}`).over).toBe(true);
  });
});

describe('what YouTube refuses', () => {
  it('finds < and > in the text filled in, from the template or a value', () => {
    const filled = (title: string, description: string, with_: TextValues = values) =>
      youtubeText({ title, description }, with_).angleBrackets;
    expect(filled('{player}', '')).toBe(false);
    expect(filled('I <3 this map', '')).toBe(true);
    expect(filled('', 'a -> b')).toBe(true);
    expect(filled('{title}', '', { title: 'Song <Extended>' })).toBe(true);
  });

  it('reports the groups that are not tokens, and reads {{ }} as braces', () => {
    const filled = youtubeText(
      { title: '{player} {plaeyr} {{player}}', description: '{play.accuracy} {acc}%' },
      values,
    );
    expect(filled.title.text).toBe('Sample Player {plaeyr} {player}');
    expect(filled.title.unknownTokens).toEqual(['{plaeyr}']);
    // Field tokens are for the video's scenes.
    expect(filled.description.unknownTokens).toEqual(['{play.accuracy}']);
    expect(filled.description.text).toBe('{play.accuracy} 98.71%');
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
    expect(
      check({ title: 'x'.repeat(LAYOUT_PRESET_LIMITS.youtubeTitle), description: '' }),
    ).toBeNull();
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

  it('is a part of a layout preset, and its changes are told by text', () => {
    const layoutPreset = sampleLayoutPreset();
    layoutPreset.parts.youtube = { ...DEFAULT_YOUTUBE_TEMPLATES };
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    const saved = layoutPreset.parts;
    expect(
      layoutPresetChanges(saved, { youtube: { ...DEFAULT_YOUTUBE_TEMPLATES } }, TRACKS_CONTEXT),
    ).toEqual([]);
    expect(
      layoutPresetChanges(
        saved,
        {
          youtube: { title: '{player}', description: DEFAULT_YOUTUBE_TEMPLATES.description },
        },
        TRACKS_CONTEXT,
      ),
    ).toEqual([{ part: 'youtube', label: 'YouTube title', from: '', to: 'changed' }]);
    expect(
      layoutPresetChanges(saved, { youtube: { title: '', description: '' } }, TRACKS_CONTEXT),
    ).toEqual([
      { part: 'youtube', label: 'YouTube title', from: '', to: 'changed' },
      { part: 'youtube', label: 'YouTube description', from: '', to: 'changed' },
    ]);
  });
});
