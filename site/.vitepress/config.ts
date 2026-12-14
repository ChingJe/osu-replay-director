import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';
import { REPO_URL, SITE_BASE } from './site-config.ts';

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Where the screenshot script puts its pictures; the folder is not in version control. */
const SCREENSHOT_FOLDER = path.join(siteRoot, 'public', 'screenshots');

/** The names of the screenshots that have been made (the `<Shot>` component frames the rest). */
function screenshotNames(): string[] {
  if (!existsSync(SCREENSHOT_FOLDER)) return [];
  return readdirSync(SCREENSHOT_FOLDER)
    .filter((file) => file.endsWith('.png'))
    .map((file) => file.slice(0, -'.png'.length));
}

export default defineConfig({
  title: 'osu-replay-director',
  description: 'The user manual of osu-replay-director, a replay video studio for osu!standard.',
  lang: 'en-US',
  base: SITE_BASE,
  srcDir: '.',
  cleanUrls: true,
  lastUpdated: false,
  // The spec pages include files of the repository's `docs/` folder, which is outside `site/`.
  vite: {
    define: { __SCREENSHOTS__: JSON.stringify(screenshotNames()) },
    server: { fs: { allow: [path.resolve(siteRoot, '..')] } },
  },
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/getting-started' },
      { text: 'Reference', link: '/reference/style-pack-catalogue' },
      { text: 'Source', link: REPO_URL },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/guide/getting-started' },
          { text: 'Make your first video', link: '/guide/first-video' },
          { text: 'Library', link: '/guide/library' },
          { text: 'Playback', link: '/guide/playback' },
          { text: 'Studio', link: '/guide/studio' },
          { text: 'Time line', link: '/guide/timeline' },
          { text: 'Layout presets', link: '/guide/layout-presets' },
          { text: 'Media', link: '/guide/media' },
          { text: 'Export', link: '/guide/export' },
          { text: 'Settings', link: '/guide/settings' },
          { text: 'Style packs', link: '/guide/style-packs' },
          { text: 'Style folders', link: '/guide/style-folders' },
          { text: 'Troubleshooting and FAQ', link: '/guide/troubleshooting' },
          { text: 'Privacy', link: '/guide/privacy' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Style pack catalogue', link: '/reference/style-pack-catalogue' },
          { text: 'Third-party licences', link: '/reference/third-party-licences' },
        ],
      },
    ],
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    socialLinks: [{ icon: 'github', link: REPO_URL }],
    footer: {
      message: `Released under the MIT licence. <a href="${SITE_BASE}reference/third-party-licences">Third-party licences</a>`,
    },
  },
});
