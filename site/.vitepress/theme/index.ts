import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import { ApiKeySteps } from './api-key-steps.ts';
import { HeroVideo } from './hero-video.ts';
import { HomePages } from './home-pages.ts';
import { HomePicture, HomeViews } from './home-views.ts';
import { Shot, ShotRow } from './shot.ts';
import { VerticalVideos } from './vertical-videos.ts';
import './tokens.css';
import './chrome.css';
import './content.css';
import './home.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('Shot', Shot);
    app.component('ShotRow', ShotRow);
    app.component('ApiKeySteps', ApiKeySteps);
    app.component('HeroVideo', HeroVideo);
    app.component('VerticalVideos', VerticalVideos);
    app.component('HomeViews', HomeViews);
    app.component('HomePicture', HomePicture);
    app.component('HomePages', HomePages);
  },
} satisfies Theme;
