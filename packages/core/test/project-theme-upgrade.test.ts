/**
 * What upgrading a project that 0.2.x saved does to the component theme. Version 1 kept one theme
 * for the video (the project's `theme`, or none for the classic theme in the accent of the export
 * settings) and drew every element, card, failure effect and the thumbnail with it; version 2 keeps
 * a theme on each of them. Every frame must be drawn as it was, so each takes the theme the video
 * had, and the project keeps none of its own. The samples are made from the project of
 * `fixtures/v0.2.2` (made-up data) with the theme set as 0.2.3 stored it.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  classicThemeWithAccent,
  thumbnailWithSetValues,
  upgradeStoredProject,
} from '../src/index.ts';
import { DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { SETS } from '../src/style-packs/builtin/sets/index.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';

// The samples are read from outside the types: the test looks at fields by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const PROJECTS = ['project-game-sound-levels.json', 'project-stored-by-0-1-0.json'];

const read = (name: string): Json =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/v0.2.2/${name}`, import.meta.url)), 'utf-8'),
  ) as Json;

const upgrade = (project: unknown, accent = CLASSIC_THEME.accent): Json =>
  upgradeStoredProject(project, 1, { styles: BUILTIN_STYLES, accent, auto: null }) as Json;

/** Every clip of the video tracks. */
const clipsOf = (project: Json): Json[] =>
  (project.timeline.video as Json[]).flatMap((track) => track.clips as Json[]);

/** The clips that have a theme in a video: its elements, cards and failure effects. */
const themedOf = (project: Json): Json[] =>
  clipsOf(project).filter((c) => ['element', 'scene', 'fail'].includes(c.kind as string));

/** Every look of a new card, by kind. */
const looksOf = (project: Json): Json[] => Object.values(project.scenes as Json).flat() as Json[];

/** Every theme the video draws with: clips and looks of new cards (the thumbnail's is `thumbnail.theme`). */
const themesOf = (project: Json): unknown[] => [
  ...themedOf(project).map((clip) => clip.theme),
  ...looksOf(project).map((look) => look.theme),
];

/** A project as 0.2.3 stored it, with `theme` as the project had it. */
function stored(name: string, theme: ComponentTheme | null): Json {
  return { ...read(name), theme };
}

describe('upgrading the theme of a project written by 0.2.x', () => {
  const ARC = SETS.find((tokens) => tokens.id === 'arc')!.theme;
  const cases: [string, ComponentTheme | null, string, ComponentTheme][] = [
    ['no theme of its own and the default accent', null, CLASSIC_THEME.accent, CLASSIC_THEME],
    [
      'no theme of its own, the export settings at another accent',
      null,
      '#ff5fa2',
      classicThemeWithAccent('#ff5fa2'),
    ],
    [
      'a classic theme with an accent of its own',
      classicThemeWithAccent('#12ab34'),
      '#ff5fa2',
      classicThemeWithAccent('#12ab34'),
    ],
    ['the Showcase Director theme', DIRECTOR_THEME, '#ff5fa2', DIRECTOR_THEME],
    ['the theme of the Arc layout', ARC, CLASSIC_THEME.accent, ARC],
  ];

  for (const name of PROJECTS) {
    describe(name, () => {
      for (const [label, own, accent, expected] of cases) {
        describe(label, () => {
          const before = stored(name, own);
          const after = upgrade(before, accent);

          it('writes the theme the video drew with into every element, card, failure effect, look of new cards and the thumbnail', () => {
            const themes = themesOf(after);
            // Elements and cards at least, a failure effect, three kinds of card look, a thumbnail.
            expect(themedOf(after).length).toBeGreaterThan(10);
            // The first sample has a failure effect, which is drawn in the theme too.
            if (name === PROJECTS[0]) {
              expect(themedOf(after).filter((clip) => clip.kind === 'fail')).toHaveLength(1);
            }
            expect(looksOf(after)).toHaveLength(3);
            for (const theme of themes) expect(theme).toEqual(expected);
            // The thumbnail's is that, with what its style drew with written into it.
            expect(after.thumbnail.theme).toEqual(
              thumbnailWithSetValues({ ...before.thumbnail, theme: expected }).theme,
            );
          });

          it('leaves the project no theme of its own, and clips with no theme none', () => {
            expect(after).not.toHaveProperty('theme');
            for (const clip of clipsOf(after)) {
              if (['element', 'scene', 'fail'].includes(clip.kind as string)) continue;
              expect(clip, clip.id).not.toHaveProperty('theme');
            }
          });

          it('gives each clip a copy: the accent of one is not that of another', () => {
            const clips = themedOf(after);
            const all = [...themesOf(after), after.thumbnail.theme];
            expect(new Set(all).size).toBe(all.length);
            clips[0]!.theme.accent = '#000001';
            for (const other of clips.slice(1)) expect(other.theme.accent).toBe(expected.accent);
            expect(after.thumbnail.theme.accent).toBe(expected.accent);
          });

          it('does not change the project that was read, and makes a valid time line', () => {
            expect(before.theme).toEqual(own);
            expect(clipsOf(before).every((clip) => !('theme' in clip))).toBe(true);
            expect(
              editTimelineProblem(after.timeline as EditTimeline, { looks: 'stored', assets: [] }),
            ).toBeNull();
          });
        });
      }
    });
  }

  it('lets a project of version 2 through as it is', () => {
    const after = upgrade(stored(PROJECTS[0]!, DIRECTOR_THEME));
    expect(
      upgradeStoredProject(after, 2, { styles: BUILTIN_STYLES, accent: '#ff5fa2', auto: null }),
    ).toBe(after);
  });

  it('takes the accent of the settings only for a project that has no theme of its own', () => {
    const own = upgrade(stored(PROJECTS[0]!, classicThemeWithAccent('#12ab34')), '#ff5fa2');
    expect(themesOf(own).every((theme) => (theme as ComponentTheme).accent === '#12ab34')).toBe(
      true,
    );
    const none = upgrade(stored(PROJECTS[0]!, null), '#ff5fa2');
    expect(themesOf(none).every((theme) => (theme as ComponentTheme).accent === '#ff5fa2')).toBe(
      true,
    );
  });

  it('treats a theme that is not an object as none, and a file that is not a project as it is', () => {
    const odd = upgrade({ ...read(PROJECTS[0]!), theme: 'nonsense' }, '#ff5fa2');
    for (const theme of themesOf(odd)) expect(theme).toEqual(classicThemeWithAccent('#ff5fa2'));
    for (const value of [null, 'text', 7, [], { timeline: 3 }]) {
      expect(() => upgrade(value)).not.toThrow();
    }
  });
});
