// What a change of style does to the theme of the clip: a style of one of the four sets brings the
// set's theme when the clip's own has not been edited, in the same step as the style; the
// thumbnail's style change is the same rule in one pure function.
import { describe, expect, it } from 'vitest';
import type { SceneClip, EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import type { EditContext } from '../src/edit/ops/timeline-edit.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry, registryWithPacks } from '../src/styles/registry.ts';
import {
  ARC_THEME,
  BLOCK_THEME,
  CLASSIC_THEME,
  DIRECTOR_THEME,
  HAIRLINE_THEME,
  classicThemeWithAccent,
} from '../src/theme/theme.ts';
import { withBuiltinTheme, withThemeItem } from '../src/index.ts';
import { BOARD_DATA_KEYS } from '../src/widgets/board-query.ts';
import {
  newElement,
  newThumbnailDesign,
  switchThumbnailStyle,
} from '../src/edit/thumbnail-edit.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { clipOf, CTX, ok } from './edit-ops-fixtures.ts';
import { element, fail, scene, timeline, videoTrack } from './edit-fixtures.ts';

/** A time line of results cards (the ids), each with the theme given. */
function cards(
  themes: Record<string, ComponentTheme>,
  style = 'builtin:results.arc',
): EditTimeline {
  const clips = Object.entries(themes).map(([id, theme], at) =>
    scene(id, at * 4000, 3000, { scene: 'results', styleId: style, theme }),
  );
  return timeline({ video: [videoTrack('cards', clips)] });
}

const themeOf = (tl: EditTimeline, id: string) => (clipOf(tl, id) as SceneClip | ElementClip).theme;
const styleOf = (tl: EditTimeline, id: string) =>
  (clipOf(tl, id) as SceneClip | ElementClip).styleId;

const switchTo = (ids: string[], styleId: string) =>
  ({ op: 'setLook', clips: ids, styleId }) as const;

/** A theme object nothing else has, equal to the built-in Arc theme. */
const arc = (): ComponentTheme => withBuiltinTheme('arc');

describe('a card changed to a style of a set', () => {
  it('takes the set’s whole theme when its own is unedited, in the step of the style', () => {
    const base = cards({ res: arc() });
    const { timeline: next, label } = ok(base, switchTo(['res'], 'builtin:results.block'));
    expect(styleOf(next, 'res')).toBe('builtin:results.block');
    expect(themeOf(next, 'res')).toEqual(BLOCK_THEME);
    expect(themeOf(next, 'res').baseId).toBe('block');
    expect(label).toBe('Style of Results');
    // Every layer is the clip’s own, not the built-in theme’s.
    for (const layer of ['colours', 'fonts', 'card', 'text', 'motion'] as const) {
      expect(themeOf(next, 'res')[layer], layer).not.toBe(BLOCK_THEME[layer]);
    }
    expect(themeOf(next, 'res').colours.judgement).not.toBe(BLOCK_THEME.colours.judgement);
    // The step before is untouched, so one undo gives back the style and the theme together.
    expect(styleOf(base, 'res')).toBe('builtin:results.arc');
    expect(themeOf(base, 'res')).toEqual(ARC_THEME);
  });

  it('keeps an edited theme: one item changed, a base that is no built-in theme, an accent of the settings', () => {
    const edited = withThemeItem(arc(), 'text', '#123456');
    const other = { ...arc(), baseId: 'mine' };
    const pink = classicThemeWithAccent('#ff66aa');
    const base = cards({ edited, other, pink });
    const { timeline: next } = ok(
      base,
      switchTo(['edited', 'other', 'pink'], 'builtin:results.block'),
    );
    for (const [id, theme] of Object.entries({ edited, other, pink })) {
      expect(styleOf(next, id)).toBe('builtin:results.block');
      expect(themeOf(next, id), id).toEqual(theme);
    }
  });

  it('takes the set’s theme from a classic theme that has the accent classic has', () => {
    const base = cards({ plain: withBuiltinTheme('classic') });
    const { timeline: next } = ok(base, switchTo(['plain'], 'builtin:results.block'));
    expect(themeOf(next, 'plain')).toEqual(BLOCK_THEME);
  });

  it('keeps the theme for a style that is in no set, a skin’s style and a style of a pack', () => {
    const hud = timeline({
      video: [
        videoTrack('hud', [
          element('pp', 'pp', 0, 3000, { styleId: 'builtin:pp.arc', theme: arc() }),
          element('score', 'score', 4000, 3000, { styleId: 'builtin:score.arc', theme: arc() }),
        ]),
      ],
    });
    const pack = {
      id: 'test:pp.arc',
      type: 'pp' as const,
      name: 'Pack',
      options: [],
      needs: [],
    };
    const context: EditContext = { ...CTX, styles: registryWithPacks(BUILTIN_STYLES, [pack]) };
    const toClassic = ok(hud, switchTo(['pp'], 'builtin:pp.classic'));
    expect(themeOf(toClassic.timeline, 'pp')).toEqual(ARC_THEME);
    const toSkin = ok(hud, switchTo(['score'], 'builtin:score.skin'));
    expect(themeOf(toSkin.timeline, 'score')).toEqual(ARC_THEME);
    const toPack = ok(hud, switchTo(['pp'], 'test:pp.arc'), context);
    expect(themeOf(toPack.timeline, 'pp')).toEqual(ARC_THEME);
    // Not one theme was replaced by a copy: the clip is as it was.
    expect(styleOf(toPack.timeline, 'pp')).toBe('test:pp.arc');
  });

  it('follows the rule again at every change: Arc, Block and back is Arc’s; an edit in between is kept', () => {
    const base = cards({ res: arc() });
    const block = ok(base, switchTo(['res'], 'builtin:results.block')).timeline;
    expect(themeOf(block, 'res')).toEqual(BLOCK_THEME);
    const back = ok(block, switchTo(['res'], 'builtin:results.arc')).timeline;
    expect(themeOf(back, 'res')).toEqual(ARC_THEME);
    const edited = ok(block, {
      op: 'setThemeItem',
      clips: ['res'],
      item: 'text',
      value: '#123456',
    }).timeline;
    const backEdited = ok(edited, switchTo(['res'], 'builtin:results.arc')).timeline;
    expect(themeOf(backEdited, 'res')).toEqual(withThemeItem(BLOCK_THEME, 'text', '#123456'));
    expect(themeOf(backEdited, 'res').baseId).toBe('block');
    // Through a style that has no theme the theme stays unedited, so the next set brings its own.
    const classic = ok(
      timeline({
        video: [
          videoTrack('hud', [
            element('pp', 'pp', 0, 3000, { styleId: 'builtin:pp.arc', theme: arc() }),
          ]),
        ],
      }),
      switchTo(['pp'], 'builtin:pp.classic'),
    ).timeline;
    const toBlock = ok(classic, switchTo(['pp'], 'builtin:pp.block')).timeline;
    expect(themeOf(toBlock, 'pp')).toEqual(BLOCK_THEME);
  });

  it('is decided by each clip alone: two clips of one theme, one changes, the other stays', () => {
    const base = cards({ a: arc(), b: arc() });
    const { timeline: next } = ok(base, switchTo(['a'], 'builtin:results.hairline'));
    expect(themeOf(next, 'a')).toEqual(HAIRLINE_THEME);
    expect(styleOf(next, 'b')).toBe('builtin:results.arc');
    expect(themeOf(next, 'b')).toEqual(ARC_THEME);
    expect(themeOf(next, 'b')).not.toBe(themeOf(next, 'a'));
  });

  it('is decided for each clip of several: only an unedited one takes the set’s theme, in one step', () => {
    const edited = withThemeItem(arc(), 'card.radius', 30);
    const other = { ...arc(), baseId: 'mine' };
    const base = cards({ plain: arc(), edited, other });
    const { timeline: next, label } = ok(
      base,
      switchTo(['plain', 'edited', 'other'], 'builtin:results.hairline'),
    );
    expect(label).toBe('Style of 3 clips');
    expect(themeOf(next, 'plain')).toEqual(HAIRLINE_THEME);
    expect(themeOf(next, 'edited')).toEqual(edited);
    expect(themeOf(next, 'other')).toEqual(other);
    for (const id of ['plain', 'edited', 'other']) {
      expect(styleOf(next, id)).toBe('builtin:results.hairline');
    }
  });

  it('keeps the theme when the style chosen is the one the clip has, edited or not', () => {
    for (const theme of [CLASSIC_THEME, DIRECTOR_THEME, arc()]) {
      const base = cards({ res: theme });
      const { timeline: next } = ok(base, switchTo(['res'], 'builtin:results.arc'));
      expect(themeOf(next, 'res')).toEqual(theme);
    }
  });

  it('keeps the theme of the failure effect when its style changes (it is no set)', () => {
    const base = timeline({ video: [videoTrack('effects', [fail('fx', 0)])] });
    const next = ok(base, { op: 'setClip', clip: 'fx', patch: { style: 'classic' }, alone: true });
    expect((clipOf(next.timeline, 'fx') as { theme: ComponentTheme }).theme).toEqual(CLASSIC_THEME);
  });

  it('keeps the theme when the options are reset, edited or not', () => {
    const edited = withThemeItem(arc(), 'text', '#123456');
    const base = cards({ plain: arc(), edited });
    const reset = ok(base, { op: 'setLook', clips: ['plain', 'edited'], resetOptions: true });
    expect(themeOf(reset.timeline, 'plain')).toEqual(ARC_THEME);
    expect(themeOf(reset.timeline, 'edited')).toEqual(edited);
    // After a change of style too: back to the defaults changes nothing about the theme.
    const hairline = ok(base, switchTo(['plain', 'edited'], 'builtin:results.hairline')).timeline;
    const again = ok(hairline, { op: 'setLook', clips: ['plain', 'edited'], resetOptions: true });
    for (const id of ['plain', 'edited']) {
      expect(themeOf(again.timeline, id), id).toEqual(themeOf(hairline, id));
    }
  });
});

describe('the thumbnail changed to a style', () => {
  const arcDesign = () => ({ ...newThumbnailDesign(ARC_THEME) });

  it('takes the set’s theme when its own is unedited, keeps its layers, fields and board data, and is a copy', () => {
    const design = arcDesign();
    design.layers.push(newElement('text', 'user-1', 'Words'));
    design.fields = { player: { kind: 'manual', value: 'Someone' } };
    design.options = { ...design.options, modsSize: 72, [BOARD_DATA_KEYS[0]!]: 'accuracy' };
    const before = JSON.stringify(design);
    const next = switchThumbnailStyle(design, 'builtin:thumbnail.block', BUILTIN_STYLES);
    expect(JSON.stringify(design)).toBe(before);
    expect(next.styleId).toBe('builtin:thumbnail.block');
    expect(next.theme).toEqual(BLOCK_THEME);
    expect(next.theme).not.toBe(BLOCK_THEME);
    expect(next.theme.colours).not.toBe(BLOCK_THEME.colours);
    // The options are the style's defaults (the mods row 52 again), the board data is kept.
    const defaults = defaultOptions(BUILTIN_STYLES.get('builtin:thumbnail.block')!.options);
    expect(next.options).toEqual({ ...defaults, [BOARD_DATA_KEYS[0]!]: 'accuracy' });
    expect(next.options.modsSize).toBe(52);
    expect(next.layers).toEqual(design.layers);
    expect(next.layers).not.toBe(design.layers);
    expect(next.fields).toEqual(design.fields);
  });

  it('keeps an edited theme, and the rest as it does for an unedited one', () => {
    const design = { ...arcDesign(), theme: withThemeItem(ARC_THEME, 'muted', '#123456') };
    const next = switchThumbnailStyle(design, 'builtin:thumbnail.hairline', BUILTIN_STYLES);
    expect(next.styleId).toBe('builtin:thumbnail.hairline');
    expect(next.theme).toEqual(design.theme);
    expect(next.options.modsSize).toBe(52);
  });

  it('keeps the theme when the style chosen is the one the design has', () => {
    for (const theme of [CLASSIC_THEME, DIRECTOR_THEME]) {
      const design = { ...arcDesign(), theme };
      const next = switchThumbnailStyle(design, design.styleId, BUILTIN_STYLES);
      expect(next.theme).toEqual(theme);
    }
  });

  it('keeps the design when the style is not one of the thumbnails the registry has', () => {
    const design = arcDesign();
    const registry = createStyleRegistry([...BUILTIN_STYLES.styles]);
    expect(switchThumbnailStyle(design, 'builtin:thumbnail.nothing', registry)).toEqual(design);
    expect(switchThumbnailStyle(design, 'builtin:results.block', registry)).toEqual(design);
  });

  it('leaves the clips of the video to themselves: the design has no clip in it', () => {
    const tl = cards({ res: arc() });
    const before = JSON.stringify(tl);
    switchThumbnailStyle(arcDesign(), 'builtin:thumbnail.block', BUILTIN_STYLES);
    expect(JSON.stringify(tl)).toBe(before);
  });
});
