// The component theme of a clip: every element, card and failure effect has its own. The edits that
// set one item, put in a built-in theme or put values back, the theme a clip put in later starts
// with, the key a theme is part of, and what a split keeps apart.
import { describe, expect, it } from 'vitest';
import { cardClipsOf, cardLookKey } from '../src/edit/card-look.ts';
import { newClipTheme, themedClipsOf, withClipTheme } from '../src/edit/clip-theme.ts';
import { lookKey, styleKey } from '../src/edit/clip-look.ts';
import type { EditTimeline, ElementClip, FailClip, SceneClip } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import {
  ARC_THEME,
  BLOCK_THEME,
  CLASSIC_THEME,
  DIRECTOR_THEME,
  HAIRLINE_THEME,
  classicThemeWithAccent,
} from '../src/theme/theme.ts';
import { THEME_ITEMS, themeItemSamples, themeItemValue, withThemeItem } from '../src/index.ts';
import type { ThemeItemId } from '../src/index.ts';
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

/** What the key of a look is made of, for a clip of the time line. */
const lookOf = (timeline: EditTimeline, id: string) => {
  const clip = clipOf(timeline, id) as ElementClip | SceneClip | FailClip;
  return {
    type: (clip.kind === 'scene' ? clip.scene : (clip as ElementClip).type) as never,
    styleId: (clip as ElementClip).styleId ?? 'fail',
    options: (clip as ElementClip).options ?? {},
    theme: clip.theme,
  };
};

describe('setThemeItem', () => {
  it('sets each item on the clip named and on no other clip, split halves included', () => {
    for (const item of THEME_ITEMS) {
      const base = themed();
      const split = ok(base, { op: 'split', clips: ['text-1'], at: 6500, alone: false });
      const [first, second] = themedClipsOf(split.timeline)
        .filter((clip) => clip.id.startsWith('text-1'))
        .map((clip) => clip.id) as [string, string];
      const value = themeItemSamples(item, themeItemValue(CLASSIC_THEME, item))[0]!;
      const { timeline: next } = ok(split.timeline, {
        op: 'setThemeItem',
        clips: [first],
        item: item.id as ThemeItemId,
        value,
      });
      expect(themeItemValue(theme(next, first), item), item.id).toBe(value);
      // Nothing else changed: the other half, another element, a card, a failure effect.
      for (const id of [second, 'text-2', 'card', 'fail-1']) {
        expect(theme(next, id), `${item.id} ${id}`).toEqual(CLASSIC_THEME);
        expect(theme(next, id), `${item.id} ${id}`).toEqual(theme(split.timeline, id));
        expect(lookKey(lookOf(next, id)), `${item.id} ${id}`).toBe(
          lookKey(lookOf(split.timeline, id)),
        );
      }
      expect(lookKey(lookOf(next, first)), item.id).not.toBe(
        lookKey(lookOf(split.timeline, first)),
      );
    }
  });

  it('is one step for several clips, whatever their kinds, and names them', () => {
    const { timeline: next, label } = ok(themed(), {
      op: 'setThemeItem',
      clips: ['card', 'fail-1', 'text-2'],
      item: 'accent',
      value: PINK,
    });
    for (const id of ['card', 'fail-1', 'text-2']) expect(theme(next, id).accent).toBe(PINK);
    expect(theme(next, 'text-1').accent).toBe(CLASSIC_THEME.accent);
    expect(label).toBe('Theme accent of 3 clips');
    // Each of them has a theme object of its own.
    expect(theme(next, 'card')).not.toBe(theme(next, 'fail-1'));
    expect(theme(next, 'card').colours).not.toBe(theme(next, 'text-2').colours);
  });

  it('leaves the rest of the theme as the clip has it', () => {
    const own = withClipTheme(themed(), DIRECTOR_THEME, ['element']);
    const { timeline: next } = ok(own, {
      op: 'setThemeItem',
      clips: ['text-1'],
      item: 'accent',
      value: PINK,
    });
    expect(theme(next, 'text-1')).toEqual({ ...DIRECTOR_THEME, accent: PINK });
  });

  it('names the step after the item and the clip', () => {
    const base = withClipTheme(
      timeline({
        video: [
          videoTrack('cards', [
            scene('res', 0, 3000, { scene: 'results' }),
            scene('res2', 3500, 3000, { scene: 'results' }),
          ]),
          videoTrack('words', [element('text-1', 'text', 5000, 3000)]),
        ],
      }),
      CLASSIC_THEME,
      ['scene', 'element'],
    );
    const label = (edit: TimelineEdit) => ok(base, edit).label;
    expect(label({ op: 'setThemeItem', clips: ['res'], item: 'text', value: PINK })).toBe(
      'Theme text of Results',
    );
    expect(
      label({ op: 'setThemeItem', clips: ['res', 'res2', 'text-1'], item: 'text', value: PINK }),
    ).toBe('Theme text of 3 clips');
    expect(label({ op: 'setThemeItem', clips: ['res'], item: 'judgement.miss', value: PINK })).toBe(
      'Miss colour of Results',
    );
    expect(
      label({ op: 'setThemeItem', clips: ['res'], item: 'judgement.great', value: PINK }),
    ).toBe('Great colour of Results');
    expect(label({ op: 'setThemeItem', clips: ['res'], item: 'card.radius', value: 8 })).toBe(
      'Card corners of Results',
    );
  });

  it('refuses a value the item does not take, an unknown item, a clip with no theme, and a clip that is not there', () => {
    const set = (clips: string[], item: string, value: unknown): TimelineEdit =>
      ({ op: 'setThemeItem', clips, item, value }) as TimelineEdit;
    expect(refused(themed(), set(['text-1'], 'accent', 'pink'))).toMatch(/not a colour/);
    expect(refused(themed(), set(['text-1'], 'accent', '#FF5FA2'))).toMatch(/not a colour/);
    expect(refused(themed(), set(['text-1'], 'card.radius', 65))).toMatch(/Card corners/);
    expect(refused(themed(), set(['text-1'], 'fonts.body', 'comic-sans'))).toMatch(/fonts/);
    expect(refused(themed(), set(['text-1'], 'plate', 'dashed'))).toMatch(/not a plate/);
    expect(refused(themed(), set(['text-1'], 'sparkle', true))).toMatch(/no theme item/);
    expect(refused(scenario(), set(['g1'], 'accent', PINK))).toMatch(/has no theme/);
    expect(refused(themed(), set(['nothing'], 'accent', PINK))).toBeTruthy();
    expect(refused(themed(), set([], 'accent', PINK))).toBeTruthy();
    // A refusal for one clip of several changes none.
    expect(refused(themed(), set(['text-1', 'card'], 'card.radius', 99))).toBeTruthy();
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
      { op: 'setThemeItem', clips: [first], item: 'accent', value: PINK },
      CTX,
    );
    expect(theme(next, first).accent).toBe(PINK);
    expect(theme(next, second).accent).toBe(CLASSIC_THEME.accent);
  });
});

describe('two clips that start from the same theme', () => {
  it('stay apart: an edit of one gives it a theme with no object of the other or of the built-in theme', () => {
    const base = withClipTheme(themed(), ARC_THEME, ['element']);
    const a = 'text-1';
    const b = 'text-2';
    const layers = (value: object): object[] =>
      [value, ...Object.values(value).filter((field) => typeof field === 'object')].flatMap(
        (field) =>
          field === value
            ? [field]
            : [field, ...Object.values(field).filter((x) => typeof x === 'object')],
      );
    const builtin = new Set(layers(ARC_THEME));
    for (const item of THEME_ITEMS) {
      const value = themeItemSamples(item, themeItemValue(ARC_THEME, item))[0]!;
      const { timeline: next } = ok(base, {
        op: 'setThemeItem',
        clips: [a],
        item: item.id as ThemeItemId,
        value,
      });
      const own = layers(theme(next, a));
      const others = new Set([...layers(theme(next, b)), ...builtin]);
      for (const layer of own) expect(others.has(layer), item.id).toBe(false);
      expect(theme(next, b)).toEqual(ARC_THEME);
      expect(theme(next, b)).toEqual(theme(base, b));
      expect(lookKey(lookOf(next, a)), item.id).not.toBe(lookKey(lookOf(base, a)));
      expect(lookKey(lookOf(next, b)), item.id).toBe(lookKey(lookOf(base, b)));
    }
    expect(ARC_THEME).toEqual(JSON.parse(JSON.stringify(ARC_THEME)));
  });
});

describe('setThemeBase', () => {
  it('writes a built-in theme whole, its baseId too, over what was edited, in one step', () => {
    const own = withClipTheme(themed(), withThemeItem(ARC_THEME, 'text', '#123456'), [
      'element',
      'scene',
    ]);
    const { timeline: next, label } = ok(own, {
      op: 'setThemeBase',
      clips: ['card', 'text-1'],
      base: 'block',
    });
    for (const id of ['card', 'text-1']) {
      expect(theme(next, id)).toEqual(BLOCK_THEME);
      expect(theme(next, id).baseId).toBe('block');
    }
    expect(theme(next, 'card')).not.toBe(BLOCK_THEME);
    expect(theme(next, 'card')).not.toBe(theme(next, 'text-1'));
    expect(theme(next, 'text-2').colours.text).toBe('#123456');
    expect(label).toBe('Theme of 2 clips');
  });

  it('names the step after the clip, and refuses what is not a built-in theme', () => {
    const base = themed();
    expect(
      ok(withClipTheme(base, CLASSIC_THEME, ['scene']), {
        op: 'setThemeBase',
        clips: ['card'],
        base: 'arc',
      }).label,
    ).toBe('Theme of Player card');
    expect(refused(base, { op: 'setThemeBase', clips: ['card'], base: 'mine' as never })).toMatch(
      /no built-in theme/,
    );
    expect(refused(scenario(), { op: 'setThemeBase', clips: ['g1'], base: 'arc' })).toMatch(
      /has no theme/,
    );
  });
});

describe('resetThemeItems', () => {
  /** A time line with two cards, one based on Arc and one on Hairline, both with edits. */
  function edited(): EditTimeline {
    const base = timeline({
      video: [
        videoTrack('cards', [
          scene('one', 0, 3000, { scene: 'results' }),
          scene('two', 3500, 3000, { scene: 'results' }),
        ]),
      ],
    });
    const one = withThemeItem(withThemeItem(ARC_THEME, 'text', '#111111'), 'card.radius', 20);
    const two = withThemeItem(withThemeItem(HAIRLINE_THEME, 'text', '#222222'), 'card.radius', 30);
    (clipOf(base, 'one') as SceneClip).theme = one;
    (clipOf(base, 'two') as SceneClip).theme = two;
    return base;
  }

  it('puts one item back to the value of the theme the clip started from, each clip its own', () => {
    const { timeline: next, label } = ok(edited(), {
      op: 'resetThemeItems',
      clips: ['one', 'two'],
      item: 'text',
    });
    expect(theme(next, 'one').colours.text).toBe(ARC_THEME.colours.text);
    expect(theme(next, 'two').colours.text).toBe(HAIRLINE_THEME.colours.text);
    // The other edits stay.
    expect(theme(next, 'one').card.radius).toBe(20);
    expect(theme(next, 'two').card.radius).toBe(30);
    expect(label).toBe('Reset Theme text of 2 clips');
  });

  it('names a single clip and puts the whole theme back when no item is given', () => {
    const one = ok(edited(), { op: 'resetThemeItems', clips: ['one'], item: 'card.radius' });
    expect(one.label).toBe('Reset Card corners of Results');
    expect(theme(one.timeline, 'one').card.radius).toBe(ARC_THEME.card.radius);
    const whole = ok(edited(), { op: 'resetThemeItems', clips: ['one'] });
    expect(whole.label).toBe('Reset theme of Results');
    expect(theme(whole.timeline, 'one')).toEqual(ARC_THEME);
    expect(theme(whole.timeline, 'one')).not.toBe(ARC_THEME);
    expect(theme(whole.timeline, 'two').colours.text).toBe('#222222');
  });

  it('puts the four judgement colours back together, in one step named for the row', () => {
    const base = edited();
    const colours = ['great', 'ok', 'meh', 'miss'] as const;
    for (const colour of colours) {
      (clipOf(base, 'one') as SceneClip).theme = withThemeItem(
        (clipOf(base, 'one') as SceneClip).theme,
        `judgement.${colour}`,
        '#123456',
      );
    }
    const { timeline: next, label } = ok(base, {
      op: 'resetThemeItems',
      clips: ['one'],
      item: 'judgements',
    });
    expect(theme(next, 'one').colours.judgement).toEqual(ARC_THEME.colours.judgement);
    // Nothing else of the theme is put back.
    expect(theme(next, 'one').card.radius).toBe(20);
    expect(label).toBe('Reset Judgements of Results');
  });

  it('is refused for a clip whose theme names no built-in theme, and for an unknown item', () => {
    const base = edited();
    (clipOf(base, 'two') as SceneClip).theme = { ...HAIRLINE_THEME, baseId: 'mine' };
    expect(refused(base, { op: 'resetThemeItems', clips: ['one', 'two'], item: 'text' })).toMatch(
      /not based on a built-in theme/,
    );
    expect(refused(base, { op: 'resetThemeItems', clips: ['two'] })).toMatch(/built-in/);
    expect(
      refused(edited(), { op: 'resetThemeItems', clips: ['one'], item: 'sparkle' as never }),
    ).toMatch(/no theme item/);
  });
});

describe('the theme of a clip put in later', () => {
  it('is a copy of the theme of the first themed clip of the time line', () => {
    const base = withClipTheme(themed(), DIRECTOR_THEME, ['scene']);
    const made = newClipTheme(base, CLASSIC_THEME);
    expect(made).toEqual(DIRECTOR_THEME);
    expect(made).not.toBe(theme(base, 'card'));
  });

  it('is a copy of an edited theme, item by item, that shares no layer with its source', () => {
    const edited = withThemeItem(
      withThemeItem(BLOCK_THEME, 'text', '#102030'),
      'judgement.miss',
      '#aa0000',
    );
    const base = withClipTheme(themed(), edited, ['scene']);
    const made = newClipTheme(base, CLASSIC_THEME);
    expect(made).toEqual(edited);
    expect(made.baseId).toBe('block');
    made.colours.judgement.miss = '#000001';
    made.colours.text = '#000002';
    expect(theme(base, 'card').colours.judgement.miss).toBe('#aa0000');
    expect(theme(base, 'card').colours.text).toBe('#102030');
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
