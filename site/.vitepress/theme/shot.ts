import { defineComponent, h } from 'vue';
import { withBase } from 'vitepress';

/** The names of the screenshots that were made when the site was built (see `config.ts`). */
declare const __SCREENSHOTS__: readonly string[];

/**
 * A screenshot of the app. `name` is the file's name without its extension in
 * `public/screenshots/` (the screenshot script reads the names from the pages and makes the
 * files); until the file exists, a frame with the caption stands in for it.
 */
export const Shot = defineComponent({
  name: 'Shot',
  props: {
    name: { type: String, required: true },
    caption: { type: String, required: true },
  },
  setup(props) {
    return () =>
      h('figure', { class: 'shot', 'data-shot': props.name }, [
        __SCREENSHOTS__.includes(props.name)
          ? h('img', {
              src: withBase(`/screenshots/${props.name}.png`),
              alt: props.caption,
              loading: 'lazy',
            })
          : h('div', { class: 'shot__placeholder' }, `Screenshot: ${props.caption}`),
        h('figcaption', props.caption),
      ]);
  },
});
