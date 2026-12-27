import { defineComponent, h } from 'vue';
import { withBase } from 'vitepress';
import { MANUAL_GROUPS } from '../pages.ts';

/** The contents of the manual at the foot of the home page. */
export const HomePages = defineComponent({
  setup() {
    return () =>
      h(
        'div',
        { class: 'home-pages' },
        MANUAL_GROUPS.map((group) =>
          h('div', [
            h('h3', group.title),
            h(
              'ul',
              group.pages.map((page) => h('li', h('a', { href: withBase(page.link) }, page.title))),
            ),
          ]),
        ),
      );
  },
});
