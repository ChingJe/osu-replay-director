/**
 * The settings screen's data: its rows, their "?" topics, the search over them, the file name
 * template's preview and the motion blur's render-time estimate.
 */
import {
  API_REFRESH_CHOICES_MS,
  FILE_NAME_TOKENS,
  MAX_FILE_NAME_LENGTH,
  MAX_TEMPLATE_LENGTH,
} from '@ord/core';
import { describe, expect, it } from 'vitest';
import { queryWords } from '../src/help/search.ts';
import { HELP_TOPICS, helpTopic } from '../src/help/topics.ts';
import {
  SAMPLE_FILE_NAME_VALUES,
  fileNamePreview,
  fileNameWarnings,
} from '../src/settings/file-name-preview.ts';
import {
  CATEGORY_INFO,
  SETTINGS_CATEGORIES,
  SETTING_ROWS,
  rowMatches,
} from '../src/settings/setting-rows.ts';
import { refreshLabel } from '../src/settings/online-rows.ts';
import { lastingMoveProblem } from '../src/settings/system-rows.ts';
import { renderEstimate } from '../src/settings/video-estimate.ts';
import { IpcCallError } from '../src/ipc.ts';

const search = (query: string) =>
  SETTING_ROWS.filter((row) => rowMatches(row, queryWords(query))).map((row) => row.id);

describe('the setting rows', () => {
  it('have unique ids, and every category has rows', () => {
    const ids = SETTING_ROWS.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const category of SETTINGS_CATEGORIES) {
      expect(CATEGORY_INFO[category].title).not.toBe('');
      expect(
        SETTING_ROWS.some((row) => row.category === category),
        category,
      ).toBe(true);
    }
  });

  it('are listed category by category, in the categories’ order', () => {
    const order = SETTING_ROWS.map((row) => SETTINGS_CATEGORIES.indexOf(row.category));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('show a line under the name only where a risk or a safety statement is, one line long', () => {
    const inline = SETTING_ROWS.filter((row) => row.inline !== undefined);
    expect(inline.map((row) => row.id)).toEqual(['read-only', 'library-use', 'media-link-above']);
    for (const row of inline) {
      expect(row.inline!.length, row.id).toBeLessThanOrEqual(80);
      expect(row.description, row.id).toBeDefined();
    }
    expect(search('offline')).toContain('media-link-above');
  });

  it('start Playback with where new projects start from and the switch that follows an applied layout preset', () => {
    const playback = SETTING_ROWS.filter((row) => row.category === 'playback');
    expect(playback.slice(0, 3).map((row) => [row.id, row.label])).toEqual([
      ['start-layout-preset', 'New projects start from'],
      ['start-vertical-layout-preset', 'New vertical versions start from'],
      ['follow-applied-layout-preset', 'Follow the last applied layout preset'],
    ]);
    expect(playback[0]!.group).toBe('Defaults for new projects');
    expect(playback[0]!.description).toBe(
      'The layout preset a new project is made from. Projects you already have keep their own look.',
    );
    expect(playback[1]!.description).toBe(
      'The layout preset the 9:16 version of a project is made from. Versions you already have keep their own look.',
    );
    expect(playback[2]!.description).toBe(
      'Applying a layout preset to a project also sets “New projects start from”, or, in a 9:16 project, “New vertical versions start from”. Saving a layout preset never does.',
    );
    expect(search('layout preset')).toEqual(
      expect.arrayContaining([
        'start-layout-preset',
        'start-vertical-layout-preset',
        'follow-applied-layout-preset',
      ]),
    );
  });

  it('call the group of Playback after what it holds, and say what the skin and background dim are for new projects', () => {
    const row = (id: string) => SETTING_ROWS.find((entry) => entry.id === id)!;
    expect(CATEGORY_INFO.playback.lead).not.toMatch(/player/i);
    expect(row('skin').description).toBe(
      'The skin new projects start with. A project keeps its own: change it with the Skin menu above the picture or a clip’s Inspector.',
    );
    expect(row('background-dim').description).toBe(
      'The Dim a new project’s Background clip starts with.',
    );
  });

  it('give the osu! API a row for how long online data is kept, with the choices named', () => {
    const row = SETTING_ROWS.find((r) => r.id === 'api-refresh');
    expect(row?.category).toBe('api');
    expect(row?.label).toBe('Refresh online data');
    expect(API_REFRESH_CHOICES_MS.map(refreshLabel)).toEqual([
      '15 minutes',
      '1 hour',
      '6 hours',
      '1 day',
      '1 week',
    ]);
  });

  it('call the cursor that follows the circles by its one name, here and in the manual', () => {
    const row = SETTING_ROWS.find((entry) => entry.id === 'automatic-cursor-size')!;
    expect(row.label).toBe('Follow circle size');
    expect(helpTopic(row.help)?.title).toBe(row.label);
    const texts = [
      ...SETTING_ROWS.flatMap((entry) => [entry.label, entry.description]),
      ...HELP_TOPICS.flatMap((topic) => [topic.title, ...topic.body, ...(topic.list ?? [])]),
    ];
    expect(texts.filter((text) => /automatic cursor size/i.test(text ?? ''))).toEqual([]);
  });

  it('each have a "?" with a manual topic', () => {
    for (const row of SETTING_ROWS) expect(helpTopic(row.help), row.id).toBeDefined();
    expect(helpTopic('settings')).toBeDefined();
  });
});

describe('the settings search', () => {
  it('finds Follow circle size by its name and by the words it had before', () => {
    expect(search('follow circle size')).toEqual(['automatic-cursor-size']);
    expect(search('automatic cursor size')).toEqual(['automatic-cursor-size']);
  });

  it('finds rows in every category by label, description, keywords and category', () => {
    expect(search('fps')).toEqual(['fps', 'preview-rate']);
    expect(search('keychain')).toEqual(['api']);
    expect(search('lazer')).toEqual(expect.arrayContaining(['lazer', 'theme', 'auto-cursor']));
    expect(search('blur')).toEqual(['backdrop', 'motion-blur']);
    // A category's title finds its rows.
    expect(search('privacy')).toEqual(['privacy']);
  });

  it('finds no row for the frames in flight to ffmpeg, which are no longer a setting', () => {
    for (const query of ['frames', 'ffmpeg', 'frames in flight', 'ffmpeg frames']) {
      expect(search(query), query).not.toContain('ffmpeg-frames');
      const labels = search(query).map((id) => SETTING_ROWS.find((row) => row.id === id)!.label);
      expect(labels.join('\n'), query).not.toMatch(/in flight/i);
    }
    expect(search('ffmpeg')).toContain('ffmpeg-threads');
  });

  it('needs every word, ignoring case', () => {
    expect(search('MOTION blur')).toEqual(['motion-blur']);
    expect(search('motion nothing')).toEqual([]);
  });

  it('finds everything for a blank query, and text a row shows beyond its own', () => {
    expect(search('   ')).toHaveLength(SETTING_ROWS.length);
    const shortcuts = SETTING_ROWS.find((row) => row.id === 'shortcuts')!;
    expect(rowMatches(shortcuts, queryWords('fullscreen'))).toBe(false);
    expect(rowMatches(shortcuts, queryWords('fullscreen'), 'Fullscreen on / off')).toBe(true);
  });
});

describe('the file name preview', () => {
  it('fills the default template with the made-up play', () => {
    expect(fileNamePreview('{player} - {artist} - {title} [{diff}] {mods} {acc}%').fileName).toBe(
      'SamplePlayer - Sample Artist - Sample Song [Insane] HDDT 98.31%.mp4',
    );
    for (const token of FILE_NAME_TOKENS) expect(SAMPLE_FILE_NAME_VALUES[token]).not.toBe('');
    expect(fileNamePreview('{pp}pp {date}').fileName).toBe('412pp 2026-10-18.mp4');
  });

  it('has no warnings for a good template', () => {
    expect(fileNameWarnings(fileNamePreview('{title} {mods}'))).toEqual([]);
  });

  it('warns of removed characters and unknown tokens', () => {
    const preview = fileNamePreview('{title}: {score} / {Title}');
    expect(preview.fileName).toBe('Sample Song {score} {Title}.mp4');
    expect(preview.removedCharacters).toBe(true);
    expect(preview.unknownTokens).toEqual(['{score}', '{Title}']);
    expect(fileNameWarnings(preview)).toEqual([
      'Unknown tokens {score}, {Title}: left as written.',
      'Characters not allowed in file names (such as / \\ : * ? " < > |) are removed.',
    ]);
  });

  it('warns of a name that is shortened and of a template too long to keep', () => {
    const long = '{title} '.repeat(20);
    const preview = fileNamePreview(long);
    expect(preview.shortened).toBe(true);
    expect(Array.from(preview.fileName).length).toBeLessThanOrEqual(MAX_FILE_NAME_LENGTH + 4);
    expect(preview.templateTooLong).toBe(false);
    const tooLong = fileNamePreview('x'.repeat(MAX_TEMPLATE_LENGTH + 1));
    expect(tooLong.templateTooLong).toBe(true);
    expect(fileNameWarnings(tooLong)).toEqual([
      `The template is longer than ${MAX_TEMPLATE_LENGTH} characters.`,
      `Names longer than ${MAX_FILE_NAME_LENGTH} characters are shortened (about 79 in Chinese, Japanese or Korean).`,
    ]);
  });

  it('warns of a name with too many bytes, although it has few characters', () => {
    // Three bytes a character: 79 of them are the most that fit.
    expect(fileNamePreview('曲'.repeat(79))).toMatchObject({ shortened: false });
    const preview = fileNamePreview('曲'.repeat(80));
    expect(preview.fileName).toBe(`${'曲'.repeat(79)}.mp4`);
    expect(fileNameWarnings(preview)).toHaveLength(1);
    expect(fileNameWarnings(preview)[0]).toContain('are shortened');
  });

  it('never gives an empty name', () => {
    expect(fileNamePreview('???').fileName).toBe('video.mp4');
  });
});

describe('the render time estimate', () => {
  it('grows with the frame rate and the frames blended', () => {
    expect(renderEstimate(60, 8)).toEqual({
      framesPerSecond: 480,
      factor: 8,
      minutesWithout: 4,
      minutesWith: 35,
    });
    expect(renderEstimate(120, 2).framesPerSecond).toBe(240);
    expect(renderEstimate(30, 1).minutesWith).toBe(renderEstimate(30, 1).minutesWithout);
  });
});

describe('a library move that failed', () => {
  it('keeps the problems that last until a restart, in words', () => {
    const halted = lastingMoveProblem(new IpcCallError('RESTART_REQUIRED', 'switch failed'));
    expect(halted?.code).toBe('RESTART_REQUIRED');
    expect(halted?.text).toContain('Restart the application');
    const leftover = lastingMoveProblem(new IpcCallError('OLD_LIBRARY_LEFT', 'old folder'));
    expect(leftover?.code).toBe('OLD_LIBRARY_LEFT');
    expect(leftover?.text).toContain('old folder of an earlier library move');
  });

  it('forgets any other outcome', () => {
    expect(lastingMoveProblem(undefined)).toBeNull();
    expect(lastingMoveProblem(new IpcCallError('IN_USE', 'locked'))).toBeNull();
    expect(lastingMoveProblem(new Error('anything'))).toBeNull();
  });
});
