/** The pages of the manual, grouped as the sidebar and the home page list them. */

export interface ManualGroup {
  readonly title: string;
  readonly pages: readonly { readonly title: string; readonly link: string }[];
}

const group = (title: string, folder: string, pages: readonly (readonly [string, string])[]) => ({
  title,
  pages: pages.map(([slug, name]) => ({ title: name, link: `/${folder}/${slug}` })),
});

export const MANUAL_GROUPS: readonly ManualGroup[] = [
  group('Start', 'guide', [
    ['getting-started', 'Getting started'],
    ['first-video', 'Make your first video'],
    ['vertical-video', 'Make a vertical video'],
    ['compare-replays', 'Compare two replays'],
    ['troubleshooting', 'Troubleshooting'],
  ]),
  group('Find and watch', 'guide', [
    ['library', 'Library'],
    ['playback', 'Playback'],
  ]),
  group('Edit', 'guide', [
    ['studio', 'Studio'],
    ['timeline', 'Timeline'],
    ['elements', 'Elements'],
    ['leaderboards', 'Leaderboards'],
    ['cards', 'Cards'],
    ['skin', 'Skin and gameplay'],
    ['media', 'Media'],
    ['projects', 'Projects and versions'],
  ]),
  group('Layouts and styles', 'guide', [
    ['layout-presets', 'Layout presets'],
    ['style-packs', 'Style packs'],
    ['style-folders', 'Make your own style'],
  ]),
  group('Export', 'guide', [
    ['export', 'Export a video'],
    ['thumbnail', 'Thumbnail and YouTube text'],
    ['command-line', 'Command line'],
  ]),
  group('The app', 'guide', [
    ['settings', 'Settings'],
    ['privacy', 'Privacy'],
  ]),
  group('Reference', 'reference', [
    ['style-pack-format', 'Style pack format'],
    ['style-pack-catalogue', 'Style pack catalogue'],
    ['third-party-licences', 'Third-party licences'],
  ]),
];
