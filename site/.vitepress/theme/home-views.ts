/** The pictures of the home page: on their own, or behind tabs named as the tabs of the app. */

import { defineComponent, h, ref, useId } from 'vue';
import type { VNode } from 'vue';
import { pictureNode } from './picture.ts';

interface PictureProps {
  readonly picture: string;
  readonly alt: string;
  readonly tab?: string;
  readonly text?: string;
}

export const HomePicture = defineComponent({
  props: {
    picture: { type: String, required: true },
    alt: { type: String, required: true },
    /** Read by `<HomeViews>`: the name of the tab and the sentence under it. */
    tab: { type: String, default: undefined },
    text: { type: String, default: undefined },
  },
  setup(props) {
    // On its own it stands beside the words about exporting.
    return () => pictureNode(props.picture, props.alt, { slot: 'export' });
  },
});

/**
 * Every view is in the page, so that the words and the pictures are there without scripting; the
 * style sheet shows only the chosen one where scripts run, and the others load when shown.
 */
export const HomeViews = defineComponent({
  props: { label: { type: String, required: true } },
  setup(props, { slots }) {
    const chosen = ref(0);
    const id = useId();
    const buttons = ref<HTMLButtonElement[]>([]);
    return () => {
      const views = (slots.default?.() ?? [])
        .filter((node: VNode) => node.type === HomePicture)
        .map((node) => node.props as unknown as PictureProps);
      const onKey = (event: KeyboardEvent) => {
        const last = views.length - 1;
        const to = {
          ArrowRight: chosen.value === last ? 0 : chosen.value + 1,
          ArrowLeft: chosen.value === 0 ? last : chosen.value - 1,
          Home: 0,
          End: last,
        }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        chosen.value = to;
        buttons.value[chosen.value]?.focus();
      };
      return h('div', { class: 'views' }, [
        h(
          'div',
          { class: 'views__tabs', role: 'tablist', 'aria-label': props.label, onKeydown: onKey },
          views.map((view, at) =>
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                id: `${id}-tab-${at}`,
                'aria-controls': `${id}-panel-${at}`,
                'aria-selected': at === chosen.value ? 'true' : 'false',
                tabindex: at === chosen.value ? 0 : -1,
                ref: (element) => {
                  if (element !== null) buttons.value[at] = element as HTMLButtonElement;
                },
                onClick: () => {
                  chosen.value = at;
                },
              },
              view.tab,
            ),
          ),
        ),
        ...views.map((view, at) =>
          h(
            'div',
            {
              class: ['views__panel', at === chosen.value && 'is-chosen'],
              role: 'tabpanel',
              id: `${id}-panel-${at}`,
              'aria-labelledby': `${id}-tab-${at}`,
            },
            [
              h('p', { class: 'views__name' }, view.tab),
              h('p', view.text),
              pictureNode(view.picture, view.alt, {
                slot: 'home',
                ...(at === 0 ? {} : { deferred: 'tab' as const }),
              }),
            ],
          ),
        ),
      ]);
    };
  },
});
