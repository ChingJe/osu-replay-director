import { cloneVNode, defineComponent, h } from 'vue';
import { rowSlot } from '../slots.ts';
import { pictureNode, pictureOf } from './picture.ts';

/**
 * A screenshot of the app. `name` is the file's name without its extension in
 * `public/screenshots/` (the screenshot script reads the names from the pages and makes the
 * files). While the file does not exist, the development server draws a frame with the caption
 * so the place is visible; a production build draws nothing, so a published page never shows an
 * empty box (`npm run site:shots:missing` lists the pictures still to make).
 */
export const Shot = defineComponent({
  props: {
    name: { type: String, required: true },
    caption: { type: String, required: true },
    /** The picture at the left and the text after it at the right. */
    side: { type: Boolean, default: false },
    /** Set by `<ShotRow>`: how many pictures its row has, and whether this one is not the first. */
    row: { type: Number, default: 0 },
    beside: { type: Boolean, default: false },
  },
  setup(props) {
    return () => {
      const picture = pictureOf(props.name);
      if (picture === undefined && !import.meta.env.DEV) return null;
      return h(
        'figure',
        {
          class: ['shot', props.side && 'shot--side'],
          'data-shot': props.name,
          style: picture === undefined ? undefined : { '--shot-width': `${picture.width}px` },
        },
        [
          pictureNode(props.name, props.caption, {
            slot: props.side ? 'side' : rowSlot(props.row),
            beside: props.beside,
          }) ?? h('div', { class: 'shot__placeholder' }, `Screenshot: ${props.caption}`),
          // The picture already says it, so it is not read out a second time.
          h(
            'figcaption',
            { 'aria-hidden': picture === undefined ? undefined : 'true' },
            props.caption,
          ),
        ],
      );
    };
  },
});

/** Several `<Shot>` side by side. */
export const ShotRow = defineComponent({
  setup(_, { slots }) {
    return () => {
      const shots = (slots.default?.() ?? []).filter((node) => node.type === Shot);
      return h(
        'div',
        { class: 'shot-row' },
        shots.map((node, at) => cloneVNode(node, { row: shots.length, beside: at > 0 })),
      );
    };
  },
});
