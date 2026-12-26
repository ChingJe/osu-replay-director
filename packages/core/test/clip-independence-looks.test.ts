// Every clip owns its look: two clips drawn in the same built-in style, whatever the look, and a
// change of one clip's option and theme leaves the other clip as it was.
import { describe, expect, it } from 'vitest';
import type {
  EditTimeline,
  ElementClip,
  ElementClipType,
  SceneClip,
} from '../src/edit/edit-timeline.ts';
import { isElementType } from '../src/styles/element-types.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { OptionSpec } from '../src/styles/option-schema.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { withBuiltinTheme } from '../src/index.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { second } from './two-plays-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

/** The types of the styles of a card clip. */
const SCENES: readonly string[] = ['playerCard', 'beatmapCard', 'results'];

/** The optional styles looked at: the element, and the end of the id after the look's. */
const OPTIONAL: readonly string[] = [
  'builtin:combo track',
  'builtin:stars badge',
  'builtin:hitError histogram',
];

/** Whether `type` is the type of an element clip (every element type but the playfield's). */
function isClipElementType(type: string): type is ElementClipType {
  return isElementType(type) && type !== 'playfield';
}

/** A value of `spec` that is not its default, or null when the option has only one. */
function otherValue(spec: OptionSpec): string | number | boolean | null {
  switch (spec.kind) {
    case 'boolean':
      return !spec.default;
    case 'number':
      return spec.default === spec.max ? spec.min : spec.max;
    case 'enum':
      return spec.choices.find((choice) => choice.value !== spec.default)?.value ?? null;
    default:
      return null;
  }
}

describe('two clips of one built-in style', () => {
  for (const look of LOOK_IDS) {
    const styles = BUILTIN_STYLES.styles.filter(
      (style) =>
        (style.id.endsWith(`.${look}`) || OPTIONAL.includes(style.id.replace(`.${look}-`, ' '))) &&
        (isClipElementType(style.type) || SCENES.includes(style.type)),
    );
    it(`stay apart when one changes its option and theme (${look}, ${styles.length} styles)`, () => {
      expect(styles.length).toBeGreaterThanOrEqual(16);
      const optional = styles.filter((style) => style.id.includes(`.${look}-`));
      expect(optional).toHaveLength(OPTIONAL.length - (look === 'hairline' ? 1 : 0));
      for (const style of styles) {
        const clip = (id: string, at: number) =>
          isClipElementType(style.type)
            ? element(id, style.type, at, 3000, {
                styleId: style.id,
                theme: withBuiltinTheme(themeIdOfLook(look)),
              })
            : scene(id, at, 3000, {
                scene: style.type as SceneClip['scene'],
                styleId: style.id,
                theme: withBuiltinTheme(themeIdOfLook(look)),
              });
        const base: EditTimeline = timeline({
          ...(style.type === 'comparison' ? { others: second(1000, 61_000) } : {}),
          video: [videoTrack('clips', [clip('a', 0), clip('b', 4000)])],
        });
        const untouched = structuredClone(clipOf(base, 'b') as ElementClip | SceneClip);
        const spec = style.options.find((entry) => otherValue(entry) !== null);
        let next = base;
        if (spec !== undefined) {
          next = ok(next, {
            op: 'setLook',
            clips: ['a'],
            option: { key: spec.key, value: otherValue(spec)! },
          }).timeline;
          expect((clipOf(next, 'a') as ElementClip).options[spec.key], style.id).toBe(
            otherValue(spec),
          );
        }
        next = ok(next, {
          op: 'setThemeItem',
          clips: ['a'],
          item: 'text',
          value: '#123456',
        }).timeline;
        expect(clipOf(next, 'b'), style.id).toEqual(untouched);
        expect((clipOf(next, 'a') as ElementClip).theme.colours.text, style.id).toBe('#123456');
      }
    });
  }
});
