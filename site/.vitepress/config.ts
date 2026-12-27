import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';
import type { HeadConfig } from 'vitepress';
import { HERO_LAYOUTS } from './hero-layouts.ts';
import { HERO_FILES } from './hero.ts';
import { manualMarkdown } from './markdown.ts';
import { MANUAL_GROUPS } from './pages.ts';
import { readPictures } from './pictures.ts';
import { VERTICAL_FILES } from './vertical.ts';
import { REPO_URL, SITE_BASE, SITE_URL } from './site-config.ts';

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(siteRoot, '..');

/** Where the screenshot script puts its pictures; the folder is not in version control. */
const SCREENSHOT_FOLDER = path.join(siteRoot, 'public', 'screenshots');

const made = (file: string) => existsSync(path.join(SCREENSHOT_FOLDER, file));
const hasHero = Object.values(HERO_FILES).every(made);
const hasVertical = Object.values(VERTICAL_FILES).every(made);
const hasPreview = existsSync(path.join(siteRoot, 'public', 'social-preview.png'));

const DESCRIPTION =
  'A video studio for osu! replays. It opens osu!standard replays from stable and lazer, and you decide how the screen looks before you export the video.';

export default defineConfig({
  title: 'osu-replay-director',
  description: DESCRIPTION,
  lang: 'en-US',
  base: SITE_BASE,
  srcDir: '.',
  cleanUrls: true,
  lastUpdated: false,
  appearance: 'dark',
  sitemap: { hostname: SITE_URL },
  transformHead({ pageData, title, description, assets }) {
    const address = pageData.relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '');
    // The face of the headings, asked for early so that they do not move when it arrives.
    const heading = assets.find((file) => /SairaSemiCondensed-700-latin\.[^/]*woff2$/.test(file));
    const tags: HeadConfig[] = [
      ...(heading === undefined
        ? []
        : [
            [
              'link',
              { rel: 'preload', href: heading, as: 'font', type: 'font/woff2', crossorigin: '' },
            ] satisfies HeadConfig,
          ]),
      ['meta', { property: 'og:type', content: 'website' }],
      ['meta', { property: 'og:site_name', content: 'osu-replay-director' }],
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description }],
      ['meta', { property: 'og:url', content: `${SITE_URL}${address}` }],
      ['meta', { name: 'twitter:card', content: hasPreview ? 'summary_large_image' : 'summary' }],
    ];
    if (hasPreview) {
      tags.push(
        ['meta', { property: 'og:image', content: `${SITE_URL}social-preview.png` }],
        ['meta', { property: 'og:image:width', content: '1280' }],
        ['meta', { property: 'og:image:height', content: '640' }],
        ['meta', { name: 'twitter:image', content: `${SITE_URL}social-preview.png` }],
      );
    }
    return tags;
  },
  // Without scripting: the plain copies of the pictures, and the still picture in place of a video
  // that could not be played.
  head: [
    [
      'noscript',
      {},
      '<style>.deferred-picture,.hero-video video,.hero-video__layouts,.hero-video__play,.vertical video,.vertical__layouts,.vertical__play{display:none!important}.hero-video__still,.vertical__plain img{position:static!important}</style>',
    ],
  ],
  // The sidebar links every page: fetched ahead, they would all count against the page on show.
  router: { prefetchLinks: false },
  markdown: { config: manualMarkdown },
  vite: {
    define: {
      __PICTURES__: JSON.stringify(readPictures(SCREENSHOT_FOLDER)),
      __HERO_LAYOUTS__: JSON.stringify(hasHero ? HERO_LAYOUTS.map((layout) => layout.name) : []),
      __HAS_VERTICAL__: JSON.stringify(hasVertical),
    },
    // The spec pages include files of the repository's `docs/` folder, which is outside `site/`.
    server: { fs: { allow: [repoRoot] } },
  },
  themeConfig: {
    nav: [
      { text: 'Manual', link: '/guide/first-video', activeMatch: '^/(guide|reference)/' },
      { text: 'GitHub', link: REPO_URL },
    ],
    sidebar: MANUAL_GROUPS.map((group) => ({
      text: group.title,
      items: group.pages.map((page) => ({ text: page.title, link: page.link })),
    })),
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: 'Search the manual', buttonAriaLabel: 'Search the manual' },
        },
      },
    },
    outline: { level: [2, 3] },
    docFooter: { prev: 'Previous', next: 'Next' },
    footer: {
      message: `<span>Free and open source, under the MIT licence.</span><span>macOS is not supported.</span><a href="${REPO_URL}">Source code on GitHub</a><a href="${SITE_BASE}reference/third-party-licences">Third-party licences</a>`,
    },
  },
});
