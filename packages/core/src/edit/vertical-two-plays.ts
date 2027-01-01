import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { SIDE_KEYS } from '../styles/comparison-option.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import { verticalStyleOf } from '../styles/style-shape.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { EditTimeline, ElementClip, SceneClip } from './edit-timeline.ts';
import { playOf } from './plays.ts';
import { removeClipsAndEmptyTracks } from './remove-clips.ts';
import { arrangeTwoPlays } from './two-plays-arrangement.ts';
import type { TwoPlaysArrangement } from './two-plays-arrangement.ts';
import { isOfBoth, leftPlayOf, lookOfTwoPlays } from './two-plays-sides.ts';
import { verticalTimeline } from './vertical-timeline.ts';
import type { VerticalContext } from './vertical-transform.ts';

type Arranged = TwoPlaysArrangement['elements'][number];

function placeIn(
  arrangement: TwoPlaysArrangement,
  clip: Readonly<ElementClip>,
): Arranged | undefined {
  return arrangement.elements.find(
    ({ type, play }) =>
      type === clip.type && (isOfBoth(arrangement, type) || play === playOf(clip)),
  );
}

function placed(clip: Readonly<ElementClip>, { styleId, options, rect }: Arranged): ElementClip {
  const { values } = resolveOptions(BUILTIN_STYLES.get(styleId)!.options, clip.options);
  const ofSide = Object.entries(options).filter(([key]) => SIDE_KEYS.includes(key));
  return {
    ...clip,
    styleId,
    options: { ...values, ...Object.fromEntries(ofSide) },
    anchor: 'auto',
    transform: { ...clip.transform, rect: { ...rect } },
  };
}

/** A card in the vertical drawing of its look, with the options it has. */
function upright(card: Readonly<SceneClip>, styles: StyleRegistry): SceneClip {
  const style = verticalStyleOf(styles, card.styleId);
  if (style === null) return card;
  const { values } = resolveOptions(style.options, card.options);
  return {
    ...card,
    styleId: style.id,
    options: values,
    ...(card.scene === 'results' ? { finalTag: true } : {}),
  };
}

/**
 * The horizontal `timeline` of two plays for a vertical video: cut and heard as it is, in the
 * vertical arrangement of the look its elements have, the left play above. The elements of the game
 * that the arrangement has no place for are left out; what the user added stays.
 */
export function verticalTwoPlays(
  timeline: Readonly<EditTimeline>,
  context: VerticalContext,
): EditTimeline {
  const arrangement = arrangeTwoPlays('vertical', leftPlayOf(timeline), lookOfTwoPlays(timeline));
  const result = verticalTimeline(timeline, context);
  const gone = new Set<string>();
  for (const track of result.video) {
    track.clips = track.clips.map((clip) => {
      if (clip.kind === 'playfield' || clip.kind === 'fail') {
        const { rect, crop } = arrangement.playfields.find(({ play }) => play === playOf(clip))!;
        const cut: typeof crop = [...crop];
        const transform = { ...clip.transform, rect: { ...rect }, crop: { value: cut, keys: [] } };
        return { ...clip, transform };
      }
      if (clip.kind === 'scene') return upright(clip, context.styles);
      if (clip.kind !== 'element') return clip;
      const place = placeIn(arrangement, clip);
      if (place !== undefined) return placed(clip, place);
      if (!ELEMENT_TYPE_INFO[clip.type].userAdded) gone.add(clip.id);
      return clip;
    });
  }
  removeClipsAndEmptyTracks(result, gone);
  return result;
}
