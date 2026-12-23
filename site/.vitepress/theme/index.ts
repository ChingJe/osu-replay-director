import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import { h } from 'vue';
import appIcon from '../../../packages/desktop/assets/icon.svg?url';
import { ApiKeySteps } from './api-key-steps.ts';
import { Shot } from './shot.ts';
import './custom.css';

export default {
  extends: DefaultTheme,
  // The home page's hero shows the app's own icon file, so the site keeps no copy of it.
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'home-hero-image': () => h('img', { class: 'VPImage image-src', src: appIcon, alt: '' }),
    }),
  enhanceApp({ app }) {
    app.component('Shot', Shot);
    app.component('ApiKeySteps', ApiKeySteps);
  },
} satisfies Theme;
