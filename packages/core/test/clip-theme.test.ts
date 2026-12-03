// The component theme of a clip: every element, card and failure effect has its own. The edit that
// sets its accent, the theme a clip put in later starts with, the key a theme is part of, and what a
// split keeps apart.
import { describe, expect, it } from 'vitest';
import { cardClipsOf, cardLookKey } from '../src/edit/card-look.ts';
import { newClipTheme, themedClipsOf, withClipTheme } from '../src/edit/clip-theme.ts';
import { lookKey, styleKey } from '../src/edit/clip-look.ts';
import type { EditTimeline, ElementClip, FailClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { classicThemeWithAccent, CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { clipOf, CTX, ok, refused, scenario } from './edit-ops-fixtures.ts';
import { element, fail, scene, timeline, videoTrack } from './edit-fixtures.ts';

const PINK = '#ff5fa2';

/** A time line with one of each themed clip, each on a track of its own. */
function themed(): EditTimeline {
  return timeline({
    video: [
      videoTrack('cards', [scene('card', 0, 3000)]),
      videoTrack('words', [
        element('text-1', 'text', 5000, 3000),
        element('text-2', 'text', 8500, 1000),
      ]),
      videoTrack('effect', [fail('fail-1', 9000)]),
    ],
  });
}

const theme = (timeline: EditTimeline, id: string) =>
  (clipOf(timeline, id) as ElementClip | SceneClip | FailClip).theme;

describe('setAccent', () => {
  it('sets the accent of the clip named, and only of it', () => {
    const base = themed();
    const { timeline: next, label } = ok(base, {
      op: 'setAccent',
      clips: ['text-1'],
      accent: PINK,
    });
    expect(theme(next, 'text-1')).toEqual({ ...CLASSIC_THEME, accent: PINK });
    expect(label).toBe('Theme accent of Text');
    // Nothing else changed: another element of the same type, a card, a failure effect.
    for (const id of ['text-2', 'card', 'fail-1']) expect(theme(next, id)).toEqual(CLASSIC_THEME);
  });

  it('sets a card’s and a failure effect’s accent too, each its own, in one step', () => {
    const { timeline: next, label } = ok(themed(), {
      op: 'setAccent',
      clips: ['card', 'fail-1', 'text-2'],
      accent: PINK,
    });
    for (const id of ['card', 'fail-1', 'text-2']) expect(theme(next, id).accent).toBe(PINK);
    expect(theme(next, 'text-1').accent).toBe(CLASSIC_THEME.accent);
    expect(label).toBe('Theme accent of 3 clips');
  });

  it('leaves the rest of the theme as the clip has it', () => {
    const base = themed();
    const own = withClipTheme(base, DIRECTOR_THEME, ['element']);
    const { timeline: next } = ok(own, { op: 'setAccent', clips: ['text-1'], accent: PINK });
    expect(theme(next, 'text-1')).toEqual({ ...DIRECTOR_THEME, accent: PINK });
  });

  it('refuses what is not a colour, a clip with no theme, and a clip that is not there', () => {
    expect(refused(themed(), { op: 'setAccent', clips: ['text-1'], accent: 'pink' })).toMatch(
      /not a colour/,
    );
    expect(refused(themed(), { op: 'setAccent', clips: ['text-1'], accent: '#FF5FA2' })).toMatch(
      /not a colour/,
    );
    expect(refused(scenario(), { op: 'setAccent', clips: ['g1'], accent: PINK })).toMatch(
      /has no theme/,
    );
    expect(refused(themed(), { op: 'setAccent', clips: ['nothing'], accent: PINK })).toBeTruthy();
  });

  it('keeps the two halves of a split clip apart', () => {
    const base = themed();
    const split = ok(base, { op: 'split', clips: ['text-1'], at: 6500, alone: false });
    const halves = themedClipsOf(split.timeline).filter((clip) => clip.id.startsWith('text-1'));
    expect(halves).toHaveLength(2);
    expect(halves[0]!.theme).toEqual(halves[1]!.theme);
    expect(halves[0]!.theme).not.toBe(halves[1]!.theme);
    const [first, second] = halves.map((clip) => clip.id) as [string, string];
    const { timeline: next } = ok(
      split.timeline,
      { op: 'setAccent', clips: [first], accent: PINK },
      CTX,
    );
    expect(theme(next, first).accent).toBe(PINK);
    expect(theme(next, second).accent).toBe(CLASSIC_THEME.accent);
  });
});

describe('the theme of a clip put in later', () => {
  it('is a copy of the theme of the first themed clip of the time line', () => {
    const base = withClipTheme(themed(), DIRECTOR_THEME, ['scene']);
    const made = newClipTheme(base, CLASSIC_THEME);
    expect(made).toEqual(DIRECTOR_THEME);
    expect(made).not.toBe(theme(base, 'card'));
  });

  it('is the fallback when there is no clip with a theme', () => {
    expect(newClipTheme(timeline({ video: [] }), classicThemeWithAccent(PINK)).accent).toBe(PINK);
  });

  it('is that of the clip that starts first, the lower track when two start together', () => {
    const base = themed();
    const lower = clipOf(base, 'text-1') as ElementClip;
    lower.start = 0;
    lower.theme = classicThemeWithAccent('#00ff00');
    expect(newClipTheme(base, CLASSIC_THEME).accent).toBe(CLASSIC_THEME.accent);
    (clipOf(base, 'card') as SceneClip).start = 100;
    expect(newClipTheme(base, CLASSIC_THEME).accent).toBe('#00ff00');
  });

  it('is what an added element has', () => {
    const base = withClipTheme(themed(), classicThemeWithAccent(PINK), [
      'element',
      'scene',
      'fail',
    ]);
    const added = ok(base, { op: 'addElement', type: 'text', at: 1000 }, CTX);
    const clip = clipOf(added.timeline, added.select![0]!) as ElementClip;
    expect(clip.theme).toEqual(classicThemeWithAccent(PINK));
    expect(clip.theme).not.toBe(theme(base, 'text-1'));
    // With nothing on the time line to copy, the context's fallback is the theme.
    const empty = ok(
      timeline({ video: [videoTrack('main', [])] }),
      { op: 'addElement', type: 'text', at: 0 },
      { ...CTX, fallbackTheme: classicThemeWithAccent('#123456') },
    );
    expect(themedClipsOf(empty.timeline).map((c) => c.theme.accent)).toEqual(['#123456']);
  });
});

describe('the key of a look', () => {
  const look = { type: 'pp' as const, styleId: 'builtin:pp.classic', options: { a: 1, b: 2 } };

  it('tells two themes apart, in the key of the style and the key of the look', () => {
    const a = { ...look, theme: CLASSIC_THEME };
    const b = { ...look, theme: classicThemeWithAccent(PINK) };
    expect(styleKey(a)).not.toBe(styleKey(b));
    expect(lookKey(a)).not.toBe(lookKey(b));
    expect(lookKey({ ...a, player: { name: 'x' } })).not.toBe(
      lookKey({ ...b, player: { name: 'x' } }),
    );
  });

  it('does not depend on the order the fields of a theme were written in', () => {
    const reversed = Object.fromEntries(
      Object.entries(CLASSIC_THEME).reverse(),
    ) as typeof CLASSIC_THEME;
    expect(lookKey({ ...look, theme: reversed })).toBe(lookKey({ ...look, theme: CLASSIC_THEME }));
  });

  it('is part of the key of a card, which a card of another theme does not share', () => {
    const [card] = cardClipsOf(themed());
    const other = { ...card!, theme: classicThemeWithAccent(PINK) };
    expect(cardLookKey(card!)).toContain(CLASSIC_THEME.accent);
    expect(cardLookKey(other)).not.toBe(cardLookKey(card!));
  });
});
