import { defineComponent, h } from 'vue';
import { withBase } from 'vitepress';

/** The names of the screenshots that were made when the site was built (see `config.ts`). */
declare const __SCREENSHOTS__: readonly string[];

/**
 * A screenshot of the app. `name` is the file's name without its extension in
 * `public/screenshots/` (the screenshot script reads the names from the pages and makes the
 * files). While the file does not exist, the development server draws a frame with the caption
 * so the place is visible; a production build draws nothing, so a published page never shows an
 * empty box (`npm run site:shots:missing` lists the pictures still to make).
 */
export const Shot = defineComponent({
  name: 'Shot',
  props: {
    name: { type: String, required: true },
    caption: { type: String, required: true },
  },
  setup(props) {
    return () => {
      if (__SCREENSHOTS__.includes(props.name)) {
        return h('figure', { class: 'shot', 'data-shot': props.name }, [
          h('img', {
            src: withBase(`/screenshots/${props.name}.png`),
            alt: props.caption,
            loading: 'lazy',
          }),
          h('figcaption', props.caption),
        ]);
      }
      if (!import.meta.env.DEV) return null;
      return h('figure', { class: 'shot', 'data-shot': props.name }, [
        h('div', { class: 'shot__placeholder' }, `Screenshot: ${props.caption}`),
        h('figcaption', props.caption),
      ]);
    };
  },
});
