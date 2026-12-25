/**
 * The help's data: the shortcut tables, the manual's topics, the "?" popovers'
 * content and the search.
 */
import { describe, expect, it } from 'vitest';
import { highlightPieces, queryWords, searchTopics } from '../src/help/search.ts';
import {
  COMMON_SHORTCUTS,
  LIBRARY_SHORTCUTS,
  PLAYER_SHORTCUTS,
  STUDIO_SHORTCUTS,
  chordLabel,
  matchShortcut,
  rowLabels,
  setTimelineKeymap,
  shortcutGroups,
} from '../src/keys/shortcuts.ts';
import type { KeyPress, ShortcutTable } from '../src/keys/shortcuts.ts';
import {
  HELP_CHAPTERS,
  HELP_TOPICS,
  POPOVER_PARAGRAPHS,
  SHORTCUTS_TOPIC,
  helpTopic,
  popoverContent,
} from '../src/help/topics.ts';
import type { HelpTopic } from '../src/help/topics.ts';

const press = (code: string, modifiers: Partial<Omit<KeyPress, 'code'>> = {}): KeyPress => ({
  code,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...modifiers,
});

const TABLES: readonly ShortcutTable<unknown>[] = [
  COMMON_SHORTCUTS,
  LIBRARY_SHORTCUTS,
  PLAYER_SHORTCUTS,
  STUDIO_SHORTCUTS,
];

describe('matchShortcut', () => {
  it('finds the binding of a key', () => {
    expect(matchShortcut(PLAYER_SHORTCUTS, press('Space'))?.action).toEqual({
      type: 'playPause',
    });
    expect(matchShortcut(COMMON_SHORTCUTS, press('F1'))?.action).toBe('shortcuts');
    expect(matchShortcut(COMMON_SHORTCUTS, press('Escape', { shiftKey: true }))?.action).toBe(
      'close',
    );
    expect(matchShortcut(LIBRARY_SHORTCUTS, press('NumpadEnter'))?.action).toBe('play');
  });

  it('tells Shift apart where the table does, and ignores it where it does not', () => {
    expect(matchShortcut(PLAYER_SHORTCUTS, press('ArrowLeft'))?.action).toEqual({
      type: 'jump',
      ms: -1000,
    });
    expect(matchShortcut(PLAYER_SHORTCUTS, press('ArrowLeft', { shiftKey: true }))?.action).toEqual(
      { type: 'jump', ms: -5000 },
    );
    expect(matchShortcut(PLAYER_SHORTCUTS, press('Space', { shiftKey: true }))).toBeNull();
    expect(matchShortcut(PLAYER_SHORTCUTS, press('Escape', { shiftKey: true }))?.action).toEqual({
      type: 'back',
    });
  });

  it('never matches with Ctrl, Alt or Meta held', () => {
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey'] as const) {
      expect(matchShortcut(COMMON_SHORTCUTS, press('F1', { [modifier]: true }))).toBeNull();
      expect(matchShortcut(PLAYER_SHORTCUTS, press('Space', { [modifier]: true }))).toBeNull();
    }
  });

  it('returns null for keys outside the table', () => {
    expect(matchShortcut(PLAYER_SHORTCUTS, press('KeyQ'))).toBeNull();
    expect(matchShortcut(PLAYER_SHORTCUTS, press('Digit7'))).toBeNull();
  });
});

describe('the shortcut tables', () => {
  it('bind no key twice within a table', () => {
    for (const table of TABLES) {
      const keys = table.rows.flatMap((row) =>
        row.bindings.flatMap(({ chord }) =>
          chord.shift === null
            ? [`${chord.code}+0`, `${chord.code}+1`]
            : [`${chord.code}+${Number(chord.shift)}`],
        ),
      );
      expect(new Set(keys).size, table.title).toBe(keys.length);
    }
  });

  it('leave F1 to the shortcut list on every screen', () => {
    for (const table of [
      LIBRARY_SHORTCUTS,
      PLAYER_SHORTCUTS,
      STUDIO_SHORTCUTS,
    ] as ShortcutTable<unknown>[]) {
      for (const shiftKey of [false, true]) {
        expect(matchShortcut(table, press('F1', { shiftKey }))).toBeNull();
      }
    }
  });

  it('write keys as the interface does', () => {
    expect(chordLabel({ code: 'ArrowLeft', shift: true })).toBe('Shift+←');
    expect(chordLabel({ code: 'Escape', shift: null })).toBe('Esc');
    expect(chordLabel({ code: 'KeyH', shift: false })).toBe('H');
    expect(chordLabel({ code: 'Digit3', shift: false })).toBe('3');
    expect(chordLabel({ code: 'Comma', shift: false })).toBe(',');
    expect(chordLabel({ code: 'F1', shift: false })).toBe('F1');
    expect(chordLabel({ code: 'Space', shift: false })).toBe('Space');
  });

  it('list each row’s keys once, or by its label', () => {
    const labels = (table: ShortcutTable<unknown>) => table.rows.map(rowLabels);
    expect(labels(PLAYER_SHORTCUTS)).toEqual([
      ['Space'],
      ['←', '→'],
      ['Shift+←', 'Shift+→'],
      [',', '.'],
      ['1 – 6'],
      ['H'],
      ['N', 'Shift+N'],
      ['Esc'],
    ]);
    expect(labels(STUDIO_SHORTCUTS)).toEqual([
      ['E'],
      ['← ↑ → ↓'],
      ['Shift+arrows'],
      ['Del'],
      ['P'],
    ]);
    expect(labels(LIBRARY_SHORTCUTS)).toEqual([
      ['/'],
      ['↑', '↓'],
      ['←', '→'],
      ['Enter'],
      ['F3'],
      ['Del'],
    ]);
    expect(labels(COMMON_SHORTCUTS)).toEqual([
      ['F1'],
      ['Esc'],
      ['F11'],
      ['Alt+↑', 'Alt+↓'],
      ['Alt+←', 'Alt+→'],
      ['Ctrl+F4'],
    ]);
  });

  it('describe every speed key in the speed row', () => {
    const speeds = PLAYER_SHORTCUTS.rows.find((row) => row.label === '1 – 6')!;
    expect(speeds.text).toBe('Preview speed: 0.25×, 0.5×, 0.75×, 1×, 1.5×, 2×');
    expect(speeds.bindings.map(({ chord }) => chord.code)).toEqual([
      'Digit1',
      'Digit2',
      'Digit3',
      'Digit4',
      'Digit5',
      'Digit6',
    ]);
  });

  it('show a screen’s keys and the common ones from that screen, all of them otherwise', () => {
    const titles = (screen: Parameters<typeof shortcutGroups>[0]) =>
      shortcutGroups(screen).map((table) => table.screen);
    expect(titles('player')).toEqual(['player', 'player', 'player', 'common']);
    expect(titles('library')).toEqual(['library', 'common']);
    expect(titles(null)).toEqual(['player', 'player', 'player', 'library', 'common']);
    expect(titles('common')).toEqual(['player', 'player', 'player', 'library', 'common']);
  });
});

describe('the help topics', () => {
  it('have unique ids, a title and a body', () => {
    const ids = HELP_TOPICS.map((topic) => topic.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const topic of HELP_TOPICS) {
      expect(topic.id).toMatch(/^[a-z0-9-]+$/);
      expect(topic.title.length, topic.id).toBeGreaterThan(0);
      expect(topic.body.length, topic.id).toBeGreaterThan(0);
      for (const paragraph of topic.body) expect(paragraph.trim(), topic.id).not.toBe('');
    }
  });

  it('belong to a chapter, and every chapter has topics', () => {
    const screens = HELP_CHAPTERS.map((chapter) => chapter.screen);
    for (const topic of HELP_TOPICS) expect(screens).toContain(topic.screen);
    for (const screen of screens) {
      expect(HELP_TOPICS.some((topic) => topic.screen === screen)).toBe(true);
    }
  });

  it('include the keyboard shortcuts', () => {
    expect(helpTopic(SHORTCUTS_TOPIC)?.title).toBe('Keyboard shortcuts');
    expect(helpTopic('no such topic')).toBeUndefined();
  });

  it('cover every "?" button in the screens', () => {
    const sources = import.meta.glob<string>('../src/**/*.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    });
    const names = Object.values(sources).flatMap((code) =>
      [...code.matchAll(/helpButton\(\s*'([^']+)'/g)].map((match) => match[1]!),
    );
    expect(names.length).toBeGreaterThan(0);
    // These buttons are given their own title and text, and link to the topic of the dialog.
    const withOwnText = new Set([
      'export-encoder',
      'export-motion-blur',
      'export-range',
      'export-size',
      'export-youtube-files',
    ]);
    for (const name of names) {
      if (!withOwnText.has(name)) expect(helpTopic(name), name).toBeDefined();
    }
  });
});

describe('popoverContent', () => {
  it('shows a topic’s title and first paragraphs, linked to it', () => {
    const topic = helpTopic('natural-cursor')!;
    expect(topic.body.length).toBeGreaterThan(POPOVER_PARAGRAPHS);
    expect(popoverContent('natural-cursor', 'Ignored', 'Ignored')).toEqual({
      title: topic.title,
      list: [],
      paragraphs: topic.body.slice(0, POPOVER_PARAGRAPHS),
      topicId: 'natural-cursor',
    });
  });

  it('shows a topic’s list before its paragraphs', () => {
    const topic = helpTopic('thumbnail-editing')!;
    expect(topic.list?.length).toBeGreaterThan(0);
    expect(popoverContent('thumbnail-editing').list).toEqual(topic.list);
  });

  it('shows the given text, unlinked, for a button without a topic', () => {
    expect(popoverContent('elsewhere', 'Title', 'Text')).toEqual({
      title: 'Title',
      list: [],
      paragraphs: ['Text'],
      topicId: null,
    });
  });

  it('takes several paragraphs, and a manual section to link to, from a button without a topic', () => {
    expect(popoverContent('elsewhere', 'Title', ['One', 'Two'], 'export-video')).toEqual({
      title: 'Title',
      list: [],
      paragraphs: ['One', 'Two'],
      topicId: 'export-video',
    });
    expect(() => popoverContent('elsewhere', 'Title', 'Text', 'no-such-topic')).toThrow(
      /unknown topic/,
    );
  });

  it('refuses a button with neither a topic nor text', () => {
    expect(() => popoverContent('elsewhere')).toThrow(/no topic/);
  });
});

describe('the manual search', () => {
  const topic = (
    id: string,
    title: string,
    body: string[],
    keywords: string[] = [],
  ): HelpTopic => ({
    id,
    title,
    body,
    keywords,
    screen: 'common',
  });
  const topics = [
    topic('a', 'Playback speed', ['Watch slower or faster.'], ['rate']),
    topic('b', 'Volume', ['Master, Music and Effects.']),
    topic('c', 'Keys', ['See below.']),
  ];

  it('finds every topic for a blank query', () => {
    expect(searchTopics(topics, '   ').map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('needs every word, in any case, anywhere in the topic', () => {
    expect(searchTopics(topics, 'SLOWER speed').map((t) => t.id)).toEqual(['a']);
    expect(searchTopics(topics, 'speed music')).toEqual([]);
    expect(searchTopics(topics, 'rate').map((t) => t.id)).toEqual(['a']);
    expect(searchTopics(topics, 'music').map((t) => t.id)).toEqual(['b']);
  });

  it('searches the extra text of a topic', () => {
    const extra = (t: HelpTopic) => (t.id === 'c' ? 'Space: play / pause' : '');
    expect(searchTopics(topics, 'pause', extra).map((t) => t.id)).toEqual(['c']);
  });

  it('finds the shortcuts by the real manual’s words', () => {
    expect(searchTopics(HELP_TOPICS, 'volume effects').map((t) => t.id)).toEqual([
      'volume',
      'mixer',
      'volume-display',
    ]);
    expect(searchTopics(HELP_TOPICS, 'osz').map((t) => t.id)).toContain('import');
  });

  it('splits a query into folded words', () => {
    expect(queryWords('  Hello   WORLD ')).toEqual(['hello', 'world']);
    expect(queryWords('')).toEqual([]);
  });
});

describe('highlightPieces', () => {
  it('marks every occurrence of the words, whatever the case', () => {
    expect(highlightPieces('Speed and speed', ['speed'])).toEqual([
      { text: 'Speed', hit: true },
      { text: ' and ', hit: false },
      { text: 'speed', hit: true },
    ]);
  });

  it('merges overlapping and adjacent hits', () => {
    expect(highlightPieces('abcdef', ['abc', 'bcd', 'ef'])).toEqual([
      { text: 'abcdef', hit: true },
    ]);
    expect(highlightPieces('abcdefg', ['ab', 'bc', 'fg'])).toEqual([
      { text: 'abc', hit: true },
      { text: 'de', hit: false },
      { text: 'fg', hit: true },
    ]);
  });

  it('leaves a text without words, or whose length folding changes, unmarked', () => {
    expect(highlightPieces('Plain', [])).toEqual([{ text: 'Plain', hit: false }]);
    expect(highlightPieces('İstanbul', ['stan'])).toEqual([{ text: 'İstanbul', hit: false }]);
    expect(highlightPieces('', ['a'])).toEqual([]);
  });
});

describe('the studio topic', () => {
  it('names the split key of the key set in force', () => {
    const studio = (): string => helpTopic('studio')!.body.join('\n');
    try {
      setTimelineKeymap('premiere');
      expect(studio()).toContain('Ctrl+K splits the selected clips');
      setTimelineKeymap('resolve');
      expect(studio()).toContain('Ctrl+\\ / Ctrl+B splits the selected clips');
    } finally {
      setTimelineKeymap('premiere');
    }
  });
});

describe('topics that name keys', () => {
  it('read well under both key sets', () => {
    try {
      for (const preset of ['premiere', 'resolve'] as const) {
        setTimelineKeymap(preset);
        for (const id of ['studio', 'mixer']) {
          for (const paragraph of helpTopic(id)!.body) {
            expect(paragraph, `${preset} ${id}`).not.toMatch(/ {2}|; ;|\(\)|\band\s*,|\.\s+\./);
            expect(paragraph, `${preset} ${id}`).not.toMatch(/undefined|\[object/);
          }
        }
        const studio = helpTopic('studio')!.body.join('\n');
        const razor = studio.match(/With the razor[^.]*\./)?.[0] ?? '';
        expect(razor.match(/every unlocked track at the pointer/g)).toHaveLength(1);
        expect(razor).toContain('hold Shift');
        expect(razor.includes('cuts them at the playhead')).toBe(preset === 'premiere');
      }
    } finally {
      setTimelineKeymap('premiere');
    }
  });
});
