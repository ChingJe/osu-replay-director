/**
 * The manual's content. Every topic is a section of the manual, and the same
 * topic feeds the "?" popover of the control it explains: the popover shows
 * the title and the first `POPOVER_PARAGRAPHS` paragraphs, then links to the
 * section. A "?" button names its topic by id.
 *
 * The manual describes only what the app can do now; each later feature adds
 * its own topics where the placeholders below mark them.
 */

import type { HelpScreen } from './shortcuts.ts';

export interface HelpTopic {
  /** Stable name: the "?" buttons' `data-help` and the manual's anchor. */
  readonly id: string;
  readonly title: string;
  /** Plain-text paragraphs; the first ones should stand alone in a popover. */
  readonly body: readonly string[];
  /** Further words the search finds the topic by (synonyms, key names). */
  readonly keywords: readonly string[];
  /** Which chapter of the manual it is in. */
  readonly screen: HelpScreen;
}

/** How many paragraphs of a topic its "?" popover shows. */
export const POPOVER_PARAGRAPHS = 2;

/** The id of the topic under which the manual lists the shortcut tables. */
export const SHORTCUTS_TOPIC = 'shortcuts';

/** The manual's chapters, in order, with their headings. */
export const HELP_CHAPTERS: readonly { readonly screen: HelpScreen; readonly title: string }[] = [
  { screen: 'library', title: 'Library' },
  { screen: 'player', title: 'Player' },
  { screen: 'common', title: 'General' },
];

/** Every topic, in the order of the manual within each chapter. */
export const HELP_TOPICS: readonly HelpTopic[] = [
  // ---- Library ----------------------------------------------------------------
  {
    id: 'sources',
    title: 'Library sources',
    body: [
      'Beatmaps and replays come from osu! stable on this computer, osu! lazer, and files you imported. Each item is tagged with where it comes from.',
      'Click the source chips to show only some of the sources; with none selected, every source is shown.',
      'A beatmap set found in more than one place is listed once.',
    ],
    keywords: ['stable', 'lazer', 'imported', 'source', 'chips', 'filter'],
    screen: 'library',
  },
  {
    id: 'lock',
    title: 'Read-only items',
    body: [
      'Items with a lock are read directly from the osu! folders. The app never modifies or deletes osu!’s files, so they cannot be deleted here.',
      'Imported items are copies kept in the app’s own library folder, and belong to the app.',
    ],
    keywords: ['lock', 'read-only', 'osu! folder', 'delete'],
    screen: 'library',
  },
  {
    id: 'import',
    title: 'Importing files',
    body: [
      'Import .osz beatmap sets, .osk skins and .osr replays with the Import button, or drop them anywhere on the window.',
      'Imported files are copied into the app’s library folder; the original files are left where they were. A replay plays as soon as the library has its beatmap.',
    ],
    keywords: ['osz', 'osk', 'osr', 'drag', 'drop', 'add', 'skin', 'replay', 'beatmap'],
    screen: 'library',
  },
  {
    id: 'rescan',
    title: 'Rescan',
    body: [
      "Reads osu! stable's osu!.db and lazer's database again to find new beatmaps and replays. This also happens on start-up, so you rarely need it.",
      'The line under the top bar shows the progress while the folders are read.',
    ],
    keywords: ['refresh', 'reload', 'scan', 'osu!.db', 'database'],
    screen: 'library',
  },
  {
    id: 'osu-folders',
    title: 'osu! folders',
    body: [
      'The app looks for osu! stable and osu! lazer in their usual places. If osu! is somewhere else, for example on another drive, choose its folder in the settings menu (the gear) under “osu! folder settings…”.',
      'The app only reads these folders and never modifies their files.',
    ],
    keywords: ['settings', 'gear', 'folder', 'path', 'songs', 'not found'],
    screen: 'library',
  },
  {
    id: 'unmatched-replays',
    title: 'Replays without a beatmap',
    body: [
      'A replay names its beatmap by the beatmap file’s MD5 hash. When no beatmap in the library has that hash, the replay is listed under “Unmatched replays” with the hash.',
      'Import the beatmap (the exact version the replay was played on) to play the replay.',
    ],
    keywords: ['unmatched', 'missing beatmap', 'md5', 'hash'],
    screen: 'library',
  },
  // Library screen topics still to come with it: search and filters, the
  // search syntax, sorting, list styles and themes, deleting, moving the
  // library folder.
  {
    id: 'playback-options',
    title: 'Playback options',
    body: [
      'The skin menu chooses the skin playbacks are drawn with. “Show 300s” draws the 300 judgements too, which osu! normally hides.',
      'These choices are remembered and apply to replays and Auto alike.',
    ],
    keywords: ['skin', '300', 'hit300', 'judgement', 'options'],
    screen: 'library',
  },
  {
    id: 'auto',
    title: 'Auto',
    body: [
      '“Play with Auto” plays the selected difficulty perfectly, with the cursor style chosen in “Auto’s cursor”: Natural moves like a human player, lazer moves like osu! lazer’s Auto, and Dancer moves in curves between the objects.',
      'The cursor style can also be changed in the player’s top bar; the play is worked out again at once.',
    ],
    keywords: ['autoplay', 'cursor', 'natural', 'lazer', 'dancer', 'showcase'],
    screen: 'library',
  },
  // Still to come: Auto's mods and speed.

  // ---- Player -----------------------------------------------------------------
  {
    id: 'player-controls',
    title: 'Playback controls',
    body: [
      'Space plays and pauses. The arrow keys jump 1 second back or on, with Shift 5 seconds; while paused, “,” and “.” step one frame.',
      'Click or drag on the timeline to go anywhere. Its shading shows how dense the objects are; breaks are marked. Esc goes back to the library.',
    ],
    keywords: ['play', 'pause', 'seek', 'jump', 'frame', 'step', 'timeline', 'back'],
    screen: 'player',
  },
  {
    id: 'preview-speed',
    title: 'Preview speed',
    body: [
      'Watches the playback slower or faster, from 0.25× to 2×; the keys 1 to 6 choose a speed.',
      'Only the preview changes: it is not a mod and does not change the replay. The music keeps its pitch.',
    ],
    keywords: ['speed', 'slow', 'fast', 'rate', 'slow motion'],
    screen: 'player',
  },
  {
    id: 'volume',
    title: 'Volume',
    body: [
      'The volume button opens three sliders: Master for everything, Music for the song and Effects for the hitsounds.',
      'The volumes are remembered for the next playback.',
    ],
    keywords: ['sound', 'audio', 'music', 'hitsound', 'effects', 'master', 'mute'],
    screen: 'player',
  },
  {
    id: 'hide-hud',
    title: 'Hiding the HUD',
    body: [
      'H hides the score, combo and other HUD elements, leaving the objects and the cursor; press it again to show them.',
    ],
    keywords: ['hud', 'interface', 'score', 'combo', 'clean'],
    screen: 'player',
  },
  {
    id: 'timeline-markers',
    title: 'Timeline markers',
    body: [
      'Marks above the timeline show where the replay missed, broke a slider or hit a 100 or 50; hover one for details, click it to go there. Where the player failed, a flag marks the spot and the rest of the timeline is greyed out.',
      'The chips above the timeline choose which kinds are shown. N jumps to the next marker of the kinds shown and Shift+N to the previous one, landing a moment before it. Auto plays have no markers.',
    ],
    keywords: [
      'marker',
      'miss',
      'slider break',
      '100',
      '50',
      'fail',
      'flag',
      'next',
      'previous',
      'N',
    ],
    screen: 'player',
  },
  {
    id: 'fullscreen',
    title: 'Fullscreen',
    body: [
      'F, or the fullscreen button, fills the screen with the player; press it again to leave. In fullscreen, Esc leaves fullscreen instead of going back to the library.',
    ],
    keywords: ['fullscreen', 'full screen', 'maximize', 'F', 'Esc'],
    screen: 'player',
  },
  // Player topics still to come: the skin menu in the top bar.
  {
    id: 'natural-cursor',
    title: 'Natural cursor options',
    body: [
      'With the Natural cursor, “Auto options” in the player’s top bar opens its panel. A style preset sets every option at once; the sliders then fine-tune it.',
      'Key style chooses how the keys are pressed (hybrid, single tap or alternate). The seed picks one virtual player: the same seed always gives the same play, “New” tries another.',
      '“Reset all” goes back to the defaults. Advanced holds the finer options of each movement.',
    ],
    keywords: ['natural', 'cursor', 'preset', 'seed', 'keys', 'tap', 'alternate', 'auto options'],
    screen: 'player',
  },

  // ---- General ----------------------------------------------------------------
  {
    id: SHORTCUTS_TOPIC,
    title: 'Keyboard shortcuts',
    body: ['F1 shows the shortcuts of the current screen. Hold no Ctrl or Alt with them.'],
    keywords: ['keyboard', 'keys', 'hotkeys', 'F1', 'Esc'],
    screen: 'common',
  },
  {
    id: 'manual',
    title: 'About this manual',
    body: [
      'The “?” next to a control explains it in short; “View in the manual” opens its section here. Search finds sections by any word in them.',
    ],
    keywords: ['help', 'search', 'question mark'],
    screen: 'common',
  },
];

/** The topic `id`, undefined for none. */
export function helpTopic(id: string): HelpTopic | undefined {
  return HELP_TOPICS.find((topic) => topic.id === id);
}

/** What a "?" popover shows. */
export interface PopoverContent {
  readonly title: string;
  readonly paragraphs: readonly string[];
  /** The manual section it links to; null when the button has no topic. */
  readonly topicId: string | null;
}

/**
 * The popover of the "?" button `name`: its topic's title and first
 * paragraphs when there is a topic of that id, otherwise `title` and `text`
 * as given by the button.
 */
export function popoverContent(name: string, title?: string, text?: string): PopoverContent {
  const topic = helpTopic(name);
  if (topic) {
    return {
      title: topic.title,
      paragraphs: topic.body.slice(0, POPOVER_PARAGRAPHS),
      topicId: topic.id,
    };
  }
  if (title === undefined || text === undefined) {
    throw new Error(`The help button "${name}" has no topic and no text.`);
  }
  return { title, paragraphs: [text], topicId: null };
}
