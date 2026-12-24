/**
 * The manual's content. Every topic is a section of the manual, and the same
 * topic feeds the "?" popover of the control it explains: the popover shows
 * the title and the first `POPOVER_PARAGRAPHS` paragraphs, then links to the
 * section. A "?" button names its topic by id.
 *
 * The manual describes only what the app can do now; each later feature adds
 * its own topics where the placeholders below mark them.
 */

import { MAX_LEADERBOARD_REQUESTS } from '@ord/core';
import { SETTINGS_TOPICS } from './settings-topics.ts';
import { shortcutLabel } from '../keys/shortcuts.ts';
import type { HelpScreen } from '../keys/shortcuts.ts';

export interface HelpTopic {
  /** Stable name: the "?" buttons' `data-help` and the manual's anchor. */
  readonly id: string;
  readonly title: string;
  /** Plain-text paragraphs; the first ones should stand alone in a popover. */
  readonly body: readonly string[];
  /** Short points shown as a bulleted list before the paragraphs, in the popover and the manual. */
  readonly list?: readonly string[];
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
  { screen: 'player', title: 'Playback' },
  { screen: 'settings', title: 'Settings' },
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
      'To show only some sources, open Filters and choose them under Source; with none chosen, every source is shown. The numbers say how many beatmap sets (or replays) each source has.',
      'A beatmap set found in more than one place is listed once, with the other sources as fainter labels.',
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
      'Importing a beatmap set the library already has adds its storyboard file (.osb) when an older version left it out, and changes nothing else: the other files and the date it was added stay as they were.',
      'With the osu! API set up, “Paste score link…” in the same menu downloads a replay from the osu! website.',
    ],
    keywords: [
      'osz',
      'osk',
      'osr',
      'drag',
      'drop',
      'add',
      'skin',
      'replay',
      'beatmap',
      'storyboard',
      'osb',
    ],
    screen: 'library',
  },
  {
    id: 'rescan',
    title: 'Rescan',
    body: [
      "Reads osu! stable's osu!.db and lazer's database again to find new beatmaps and replays. The app also does this on start-up, so use it when something you changed does not show up.",
      'It also reads the library folder again: beatmap sets, skins and replays put back into it (for example from the recycle bin) are listed again, and those removed from it are no longer listed.',
      'The line under the top bar shows the progress while the folders are read.',
    ],
    keywords: ['refresh', 'reload', 'scan', 'osu!.db', 'database'],
    screen: 'library',
  },
  {
    id: 'osu-folders',
    title: 'osu! folders',
    body: [
      'The app looks for osu! stable and osu! lazer in their usual places. If osu! is somewhere else, for example on another drive, choose its folder with Browse… in the settings (the gear), category osu! folders. Rescan reads it again, Open shows it in the file manager, and “Don’t read” leaves it out of the library.',
      'The app only reads these folders and never modifies their files.',
    ],
    keywords: ['settings', 'gear', 'folder', 'path', 'songs', 'not found', 'browse', 'rescan'],
    screen: 'library',
  },
  {
    id: 'unmatched-replays',
    title: 'Replays without a beatmap',
    body: [
      'A replay names its beatmap by the beatmap file’s MD5 hash. When no beatmap in the library has that hash, the Replays tab lists it as “(Unknown beatmap)”; its panel shows the hash, with a button to copy it.',
      'Import the beatmap (the exact version the replay was played on) to play the replay.',
      'With the osu! API set up, “Look up on osu!” asks the osu! website which beatmap has that hash, and shows its name with a link to its page, which opens in your browser. Download the beatmap there; the app does not download beatmaps itself.',
    ],
    keywords: ['unmatched', 'missing beatmap', 'md5', 'hash', 'look up', 'website'],
    screen: 'library',
  },
  {
    id: 'osu-api',
    title: 'The osu! API',
    body: [
      'A few parts of the app use the osu! website: the online leaderboard of a beatmap, downloading a replay from a score link, and looking up the beatmap of a replay. They need the osu! API, which you connect once with your own OAuth application.',
      'It is free. In the app’s settings under osu! API, a button opens the osu! account settings (or, on the website, your picture → Settings). Under OAuth, press New OAuth Application; any name will do, and leave Application Callback URLs empty. Press Show client secret, copy the Client ID and the Client Secret, paste them in the app and test the connection.',
      'The secret is kept in the system’s keychain, never in a plain file. The app sends at most 30 requests a minute and keeps the answers for a while, so that the website is not asked twice. Without the API, everything else works as before.',
    ],
    keywords: ['api', 'oauth', 'client id', 'client secret', 'key', 'website', 'online', 'connect'],
    screen: 'library',
  },
  {
    id: 'score-link',
    title: 'Downloading a replay from a score link',
    body: [
      'Import → “Paste score link…” takes the link of a score on the osu! website, https://osu.ppy.sh/scores/ and a number (old stable links, /scores/osu/…, work too). The dialog shows the player, grade, mods, accuracy and beatmap, and whether the library has the beatmap.',
      '“Download replay” downloads the replay and imports it into the library, labelled API; a replay already downloaded is not downloaded again. When the library has its beatmap, Play plays it at once; otherwise download the beatmap from its page and drop the .osz on the window.',
      'Some scores have no replay on the website; the dialog says so. This needs the osu! API.',
    ],
    keywords: ['score link', 'paste', 'url', 'download', 'replay', 'website', 'api'],
    screen: 'library',
  },
  {
    id: 'online-leaderboard',
    title: 'Online leaderboard',
    body: [
      'The detail panel’s “Online leaderboard” tab shows the top 100 scores of the selected difficulty on the osu! website. Only ranked, approved, qualified and loved beatmaps have one.',
      'The button on each row downloads that score’s replay into the library, where it is labelled API; once it is there, the button plays it. Scores whose replay the website does not keep have the button turned off.',
      'A leaderboard the app already holds (loaded before, and not older than an hour) shows at once. For any other the tab offers “Load leaderboard”, which asks the website and uses one or two of the 30 requests a minute the app sends at most. Once loaded it stays while the library is open; Retry asks again after a failure.',
      'Settings → osu! API → “Auto-load leaderboards” loads it by itself once the selection rests on a difficulty with the tab shown. That can use up the requests quickly when you go through many beatmaps. This needs the osu! API.',
    ],
    keywords: ['leaderboard', 'top scores', 'ranking', 'online', 'download', 'api'],
    screen: 'library',
  },
  {
    id: 'search',
    title: 'Search and filters',
    body: [
      'The search box finds beatmaps by title, artist, difficulty name, mapper and the players of their replays; every word typed must be found. Press / or Ctrl+F to jump to it.',
      'Filters (left of the search box) opens a panel over the list: ranges of star rating, AR, CS, OD, HP, length and BPM, the difficulty name, the sources, the date, and only beatmaps with replays; in the Replays tab also the game, the mods and the player. Every active condition shows as a chip under the search box; its × removes it, “Clear all” removes them all.',
      'A beatmap set is listed when any of its difficulties matches. Its dots then show only the matching difficulties, with “n of m”; in the detail panel the others are faded but can still be selected.',
    ],
    keywords: ['find', 'filter', 'chips', 'range', 'stars', 'player', 'mods', 'date', 'clear'],
    screen: 'library',
  },
  {
    id: 'search-syntax',
    title: 'Search syntax',
    body: [
      'Conditions mix with the words in the search box: a key, an operator (>, >=, <, <=, = or :) and a value, with no spaces, for example ar>9 stars>=6.5 length<2:30. Keys: stars (or sr), ar, cs, od, hp, length (seconds or m:ss), bpm, and diff for the difficulty name (diff=insane, or diff="hard rock" with spaces).',
      'The search box and the filter panel are the same filter: a condition typed here moves the panel’s slider and shows as a chip, and a change in the panel is written back into the box.',
      'A star rating or BPM that is not known yet matches no range. A condition still being typed (ar>) is left out until it is complete.',
    ],
    keywords: ['syntax', 'condition', 'operator', 'ar>', 'stars', 'length', 'bpm', 'diff', 'query'],
    screen: 'library',
  },
  {
    id: 'sorting',
    title: 'Sorting',
    body: [
      'The Sort menu above the list orders the beatmap sets by title, artist, star rating (the highest of the matching difficulties), date added, when they were last played, or how many replays they have; the arrow button next to it reverses the order.',
      'In the Replays tab, click a column’s heading to sort by it, and again for the other direction. Values that are not known yet always come last. The sorts, the tab and the filter’s conditions are remembered for the next start.',
    ],
    keywords: ['sort', 'order', 'title', 'artist', 'date', 'column', 'ascending', 'descending'],
    screen: 'library',
  },
  {
    id: 'list-styles',
    title: 'List styles and layout',
    body: [
      'Settings → Appearance (the gear) chooses how the library draws its list: compact rows with a thumbnail, wide background banners (the default; they can curve like a carousel), or a grid of cards. The detail panel goes on the left (the default) or the right.',
      'Whatever the style, the list shows one item per beatmap set; the selected set’s difficulties are listed in the detail panel.',
      'The page background is the selected beatmap’s image, blurred and dimmed; each theme keeps its own blur and dim.',
    ],
    keywords: [
      'appearance',
      'theme',
      'rows',
      'banners',
      'grid',
      'arc',
      'background',
      'blur',
      'dim',
    ],
    screen: 'library',
  },
  {
    id: 'delete',
    title: 'Deleting',
    body: [
      'Imported beatmap sets and replays can be deleted from their “…” menu (or with Del when selected). They go to the system’s trash, where they can be restored. A confirmation asks first; tick “Don’t ask again” to skip it from then on.',
      'Deleting a beatmap set keeps its replays: they are listed as replays without a beatmap until the set is imported again. Items from the osu! folders are read-only and cannot be deleted here.',
    ],
    keywords: ['delete', 'remove', 'trash', 'recycle bin', 'confirm'],
    screen: 'library',
  },
  {
    id: 'library-location',
    title: 'Moving the library folder',
    body: [
      'The Library category of the settings (the gear) shows where the app keeps its imported files; Change… moves them to another folder, and “Reset to default” moves them back. A new or empty folder is used as it is. A folder that already holds other things gets a new folder named osu-replay-director inside it for the library, which must itself be empty if it is there already. “Reset to default” also works when other things are in the default folder: they stay as they are, and only something whose name the library needs, such as a songs folder, has to be moved or renamed first; the message says which. The dialog shows the folder that will be used before anything moves. “Open folder” shows the folder in the file manager.',
      'Every file is copied and checked before the old ones are removed; if anything fails, everything stays in the old folder. Playback and importing stop while the library moves. The osu! folders are not affected.',
      'Only what the app keeps there moves. Other files and folders in the old folder stay where they are, and so does a file that changed during the move; the app says so once, and “Open folder” shows them.',
    ],
    keywords: ['library folder', 'move', 'location', 'data folder', 'disk', 'reset'],
    screen: 'library',
  },
  {
    id: 'playback-options',
    title: 'Showing 300s',
    body: [
      '“Show 300s” in the Playback category of the settings draws the 300 judgements too, which osu! normally hides. New projects start with it, for replays and Auto alike; each gameplay clip keeps its own (Show 300s in its Inspector).',
      'The skin a new project starts with is chosen in the same category. A project keeps its own: the Skin menu in the top bar sets every clip of the video you are looking at that has a skin (and the mod icons that use one).',
    ],
    keywords: ['skin', '300', 'hit300', 'judgement', 'options', 'playback settings'],
    screen: 'library',
  },
  {
    id: 'auto',
    title: 'Auto',
    body: [
      'In the Replays tab, “Open in studio” (in a replay’s panel and its “…” menu) plays the replay with the studio open, on the 16:9 version you edited last (or the 9:16 one when there is no other). “Make vertical version…” in that menu, which a right-click opens too, opens the studio and asks what a 9:16 version starts from; when the replay has one, the item is “Open vertical version”.',
      '“Play with Auto” (or Enter) plays the selected difficulty perfectly, with the cursor style chosen in the detail panel’s Auto tab: Natural moves like a human player, lazer moves like osu! lazer’s Auto, and Dancer moves in curves between the objects.',
      'The cursor style can also be changed in the top bar of the playback screen; that changes the cursor of the project you have open, and the play is worked out again at once.',
    ],
    keywords: ['autoplay', 'cursor', 'natural', 'lazer', 'dancer', 'showcase'],
    screen: 'library',
  },
  {
    id: 'auto-mods',
    title: 'Auto’s mods and speed',
    body: [
      'The Auto tab of the detail panel chooses the mods Auto plays with: EZ, HD, DT, NC, HT, HR, FL and NF. Mods that cannot go together replace each other (EZ or HR; one of DT, NC and HT).',
      'With DT or NC the speed can be set from 1.01× to 2.00×, with HT from 0.50× to 0.99×. The tab shows what the settings become (CS, AR, OD, HP, BPM, length): higher in red, lower in green.',
      'The mods chosen here are remembered and are what a new project starts with. The playback screen shows a project’s own mods; to change them, open the studio and use Mods in the top bar: choose, then press Apply. The play loads again, the timeline follows the new speed and one Undo brings everything back.',
    ],
    keywords: ['mods', 'auto', 'speed', 'rate', 'DT', 'NC', 'HT', 'HR', 'EZ', 'HD', 'FL', 'NF'],
    screen: 'library',
  },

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
      'The volume button opens three sliders: Master for everything, Music for the song and Effects for the hitsounds. The volume display (Alt+arrows, on every screen) changes the same three values.',
      'The volumes are remembered for the next playback.',
      'In the studio the preview plays at the Listen volume beside the In and Out controls instead (80% to start with), with a mute button. It changes only what you hear: the video is mixed by the project, never by these sliders.',
    ],
    keywords: ['sound', 'audio', 'music', 'hitsound', 'effects', 'master', 'mute', 'listen'],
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
      'F11, or the fullscreen button of the playback screen, puts the window in fullscreen; press either again to leave. It works on every screen, and stays on when you go back to the library. Esc never leaves fullscreen: on the playback screen it goes back to the library, and fullscreen stays on.',
    ],
    keywords: ['fullscreen', 'full screen', 'maximize', 'F11', 'Esc'],
    screen: 'player',
  },
  {
    id: 'studio',
    title: 'The studio',
    get body() {
      const splitAllKey = shortcutLabel('studio.splitAll');
      return [
        'E, or the Edit video button in the bottom-right controls of the playback screen, opens the studio around the picture: the library at the left, the inspector at the right and the timeline below. E again, or “Playback view”, closes it. What the studio shows is what the video will be: the picture is drawn as the export draws it.',
        'Click an element on the picture (or its track on the timeline) to select it. Drag it to move it; drag a corner to resize it keeping its shape, an edge to scale it, or an edge with Shift to stretch it (not the skin’s elements, which keep their shape); drag the round handle to turn it. It snaps to the frame, the safe areas and the other elements; hold Alt to place it freely. The arrow keys move it by 1 px, with Shift by 10. Esc takes a drag back.',
        `Save frame, above the monitor (${shortcutLabel('studio.saveFrame')}), keeps the frame at the playhead as a picture in the project’s Media, at the exported size and the same as in the video; “Use in thumbnail” in the notice puts it on the thumbnail.`,
        'Safe areas, above the monitor, draws the title and action safe areas over the picture. In a vertical project it is a list: it shades what a phone does not show of the video in YouTube Shorts, TikTok or Reels: the strips at the four sides that it cuts off or the app writes over, and the block at the lower right that the app’s buttons stand on (measured on a few phones; others differ a little). A drag snaps to the edges of what the chosen platform leaves free, and to the left edge of the buttons for what reaches into their height; while it is Off, to those of All platforms. Custom takes four numbers of your own, one for each side, in pixels of a 1080 × 1920 video; it starts from the platform chosen before, with the buttons counted in Right. Move to edges, beside the list, moves what is above the gameplay to the top edge of what is left free, and what is below it to the bottom edge, once and in one step; sizes and distances stay. Pictures, videos and the skin’s skip button do not move. What is too tall for its room stops at the edge of the gameplay, and the notice says how many pixels it lacks; when one of its elements already touches the gameplay, that whole side stays where it is, and the notice names the element. Of what is above and below the gameplay it also names what still reaches into the covered sides or the buttons, which you move yourself; what is beside the gameplay or stands wholly among the buttons is not named, and a side does not count for what touches the edge of the picture there. The safe areas are never in the video.',
        '16:9 and 9:16 in the top bar switch between the horizontal and the vertical version of a replay. The first 9:16 asks what the vertical version starts from: the vertical form of the project’s built-in layout preset (Arc Vertical when it has none) or the layout preset chosen in Settings › Playback › New vertical versions start from, or “Shrink this layout”, which puts the whole picture, smaller, in the middle of the frame. The Layouts tab has the other vertical layouts. When there is no horizontal version, 16:9 starts a new one, as when the replay is first opened. A change of one version never changes the other.',
        'The inspector chooses the element’s style and its options, and its place, size, turn and opacity (Transform, Opacity); a clip that shows the replay also has its own start in it (Starts at). The Layouts tab applies a whole layout preset at once, and a project that has changed since shows “Modified” there, with what changed and a way to save it or go back; “Save current as layout preset…” keeps yours. The + beside Style imports a style pack, or makes or opens a style folder: a folder of files that you, an editor or a program change, which the studio draws again each time it is saved. Under the style grid it shows the version in use (‹ and › look at earlier ones, Use this version writes one back into the folder), what is wrong with the folder, Save as… (a .ordstyle file), Install… and Stop watching; Ctrl+Z only takes back your own edits. In the Layouts tab, Style folders makes (New style folder…) or opens (Open style folder…) a folder of a whole look: a layout.json and a folder for each style it uses. The project follows it as the folder is saved: the styles are drawn again, and a value you did not change (a size, an accent, a place) takes the folder’s new value, while one you changed stays yours, marked Modified, until Apply folder changes gives it up or Save to layout preset writes it into layout.json. Elements adds back what the video does not show, and Text (click a row to select it; double-click it, press its + button or press Enter or Space to add it (the arrow keys move between rows), or drag it onto the picture or a track); pictures and videos come from Media; Transitions are dragged onto the timeline (see Transitions). A track’s header on the timeline hides it from the preview and the video, locks it, renames it (double-click) and reorders it (drag its grip).',
        'Under the style picker, Theme › Type has Text outline and Outline colour: a line round the letters of the clip’s style, as a share of their height, in place of any outline of its own; 0 takes every outline away. The arrow beside Text outline sets the line apart for letters in the theme’s text, accent and muted colours and for all other letters. Letters that stand on a coloured plate or key (in Block, Riso, Facet and Arcade’s leaderboard, for example) take no outline.',
        'Text shadow, under them, gives the letters one shadow in place of the style’s own (0 takes every shadow away); the arrow beside it unfolds its distance, blur, angle and colour, which wait for a strength above 0.',
        `On the timeline, every track draws only its own layer, bottom to top: Background holds the beatmap’s picture, one clip under each scene (select one to set its dim and blur in the inspector); Playfield holds the play, and the failure effect after a failed one; the elements (the game’s HUD, the widgets) have a track each; Cards holds the intro cards and the results; Overlays holds your own text, pictures and videos. Hiding or deleting a track takes away only that layer: hide Playfield and the HUD and the background stay. A clip that shows the replay (the playfield, a HUD, a widget) has its own range of it, shown in the inspector (Starts at, or Replay in for the playfield); drag its edges to show another part, and drag the right edge past the end of the replay to hold its last state. ${shortcutLabel('studio.split')} splits the selected clips at the playhead; drag a clip’s edges to trim it; ${shortcutLabel('studio.delete')} deletes the selected clips. Drag an intro or outro card’s right edge to set its length. Drag an element’s bar ends to choose when it shows. A higher track draws in front of a lower one; drag a track up to bring it forward. Mute leaves a sound track out of the preview and the export; Solo only changes what you hear in the preview. P previews the whole video. Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes.`,
        `A leaderboard’s Data section sets how it ranks (Score or PP) and which scores it lists: all of them (Global), those with the replay’s mods (Same as replay), or the mod combinations you pick (Custom; NM means no mods). The osu! website lists scores by the exact combination, so each combination is a few requests (with and without HD, and NC beside DT): the section shows how many (${MAX_LEADERBOARD_REQUESTS} at most; the app keeps the answers). The website cannot filter SD and PF, so their switches keep or drop those scores in the list. Each clip that shows the player’s place has its own Data (a leaderboard, a results card, a text with {rank}, the thumbnail), so another leaderboard keeps its own setting; select several clips to set them together. The boards load as you change them.`,
        `To select several clips, drag a box from empty space on the lanes (it selects every clip it touches; Shift adds, Ctrl toggles) or Ctrl+click them. A click on a linked clip selects the whole link (the video and its sound; the inspector shows the clip you clicked), and a box, Shift or Ctrl selects and toggles whole links too; hold Alt to select one clip alone. Clicking a group row (a folder of tracks) selects every clip on its tracks, and from then on it is an ordinary selection. Drag an edge of one of several selected clips and the same edge of every one moves by the same length. ${shortcutLabel('studio.link')} links the selected clips, any number of them, video and audio: a linked clip is moved, disabled, cut and deleted on the timeline with the clips it is linked to (hold Alt to drag one alone); ${shortcutLabel('studio.link')} again takes the selected clips out of their links. With the razor, hold Shift to cut every unlocked track at the pointer${splitAllKey === '' ? '' : `; ${splitAllKey} cuts them at the playhead`} (Split cuts only the selected clips). ${shortcutLabel('studio.rippleDelete')} takes the time of the selected clips out of every unlocked track and closes it up. Start here and End here, after Split, start or end the video at the playhead in one step (right-click the ruler for the time under the pointer): the intro cards stay, the results card moves to the new end, and it lies over the play when it has something in Behind the card (its Dim and Blur in the inspector). A locked track is never cut or moved by these. To look closely at the picture, choose a zoom in the menu above the monitor (100% is one pixel of the video per pixel of the screen) or hold Ctrl and turn the wheel; Space+drag or the middle button pans, and ${shortcutLabel('studio.monitorFit')} goes back to Fit. While the video plays a zoomed picture is drawn at a lower resolution; paused it is the exported picture.`,
        'A results card shows the result of the whole play. With Source set to Replay in the inspector it counts on with the play instead: its score, pp, grade, combo and counts are those of the HUD at the same moment, and the result once the play is over. Starts at is the moment of the replay the card, or a HUD element, starts at: type it as m:ss.s or in seconds, or step it with the up and down keys (a frame, ten with Shift). Match the play sets it to the play under the clip as it is now; moving either of them later does not change it, so press it again. A card that shows the result while the play still goes on can say so: the “Final result” tag, which new results cards from Media and new vertical projects have on.',
        'The studio keeps its work for each replay (or difficulty played by Auto), and a new one starts from the look you used last. “Export…” exports it as it is.',
      ];
    },
    keywords: [
      'studio',
      'edit',
      'layout',
      'element',
      'preset',
      'layouts',
      'style',
      'theme',
      'text outline',
      'text shadow',
      'segments',
      'cut',
      'split',
      'trim',
      'background',
      'intro',
      'outro',
      'undo',
      'safe area',
      'E',
    ],
    screen: 'player',
  },
  {
    id: 'placing-media',
    title: 'Pictures, videos and sounds on the timeline',
    body: [
      'The Media tab lists the files of your project. “Add file…” brings a file in (a long or unusual one is looked at first, and converted if it has to be); a row’s + button, or dragging the row onto a track, puts it on the timeline at the playhead, or where you drop it. Select a file and press Del to take it out of the project; to swap a file, use Replace file in the panel of its clip. Each file shows how the library keeps it (hover the mark): Linked means the library points to the original and uses no disk space, Copied is a private copy in the library, and Converted means it was made from another format on import. A picture lasts as many seconds as Settings › Media says (5 by default); a video and a sound last as long as the file. Nothing is overwritten or pushed: the clip goes on the track you dropped it on when that is free there, else on the first track from the top that holds the same kind of clip and is free for it, else on a new track (above the pictures’ tracks, after the sounds’), outside any folder. It is one step: Ctrl+Z takes the clip, its new track and its place in the media list back together.',
      'A video with several sound tracks (an OBS recording with the desktop sound and the microphone) comes with a clip for each track you chose when you added the file, each on a track of its own, and all linked to the picture: drag, cut or delete one and the others follow; hold Alt to act on one alone. Click selects the whole link; Alt+click selects only that clip. If the timeline has no room for another audio track, the ones that fit are placed and the notice names the rest.',
      'To show another part of the file, drag the clip’s left or right edge to trim it. While you drag, the monitor shows the frame of the file at the new in point or out point, with its time in the file; it goes when you let go. The inspector shows Source in, Source out and the length as plain text. Drag the right edge past the end of the file to hold a picture’s last frame; a sound is silent there unless Loop is on.',
      'You can also drag files from the desktop into the studio. Over the timeline a line shows the time and a label says which track they will go on (“Place on V2 at 0:41.20”, or on a new track); let go and a file that is ready to use is placed at once, while a file that has to be converted, several files or a file with several sound tracks open the import panel first, which says where they are going. Several files are laid one after another on one track, each linked to its own sound, in one step. While a file is copied or converted a hatched block holds its place on the track; if the import fails or you cancel it, the block goes and nothing is placed. Dropped on the monitor, a picture or video becomes an element there (its longer side a third of the picture, centred where you let go), from the playhead; dropped on the Media tab or anywhere else, files are only imported. A replay, beatmap or skin belongs in the Library: a card at the bottom right offers “Open in Library”.',
      'A file is always placed at its whole length, however long (the longest video the app makes is 6 hours), and nothing else on the timeline changes: the results card at the end stays as it was. When the video gets longer the notice says how long it is now and has “Fit” to show all of it. To use a part of a long recording, trim the clip’s edges. To make the results card last longer, drag its right edge: the song linked to it follows.',
    ],
    keywords: [
      'media',
      'add',
      'file',
      'picture',
      'video',
      'sound',
      'obs',
      'recording',
      'track',
      'link',
      'source in',
      'trim',
      'peek',
      'drop',
      'desktop',
      'drag',
      'placeholder',
    ],
    screen: 'player',
  },
  {
    id: 'transitions',
    title: 'Transitions',
    body: [
      'A transition blends one clip into the next, or fades a clip in or out. Open the Transitions tab at the left of the studio and drag Cross Dissolve or Dip to Black onto the timeline: while you drag, every unlocked video track marks where one can go: the start of a clip, its end, or the cut between two clips that touch. Cross Dissolve mixes the clip before the cut into the one after it (at a clip’s start or end it fades that clip in or out over what is below). Dip to Black fades the clip through black: black is opaque, so it hides the tracks below the clip, while the tracks above it are not affected.',
      'A cut is marked in three parts: drop on the left third to end the transition at the cut, in the middle to center it on the cut, on the right third to start it there. The lane shows the window it will play before you let go, with what it replaces; dropping on a place that already has a transition replaces it. Letting go is one step (Ctrl+Z takes it back) and selects the new transition.',
      'A transition shows on its track as a block with its kind and length. Click it to select it and change its type, length and alignment in the inspector; Del removes it. Drag the edge of the block that lies away from the cut to change its length: it snaps like a clip’s edge when Snap is on (hold Shift to place it freely), keeps to whole frames, and stops at the longest the clips can hold. The block is shortened when a clip is too short for it, and striped where a clip has no more picture and shows a held frame (the replay has nothing before its start or after its end, a card has nothing before or after).',
      'A transition never changes the sound: fade a sound clip with its own fade handles. Clips that move, are trimmed or are cut keep their transitions; a cut whose clips no longer touch loses its transition (Ctrl+Z brings it back).',
    ],
    keywords: [
      'transition',
      'transitions',
      'cross dissolve',
      'dissolve',
      'dip to black',
      'dip',
      'fade',
      'cut',
      'join',
      'drop zone',
      'alignment',
      'end at cut',
      'center at cut',
      'start at cut',
    ],
    screen: 'player',
  },
  {
    id: 'mixer',
    title: 'The mixer and fades',
    get body() {
      return [
        `The Mixer tab of the timeline panel (${shortcutLabel('studio.mixerTab')}) has a strip for each audio track: a fader from -inf to +12 dB (double-click puts it back to 0 dB), M and S, a level meter and a box to type the level in. M leaves a track out of the video; S solos it in the preview only. The meters show the sound you are hearing, before the Master volume.`,
        'The game sound track has three more faders: Music, Hitsounds and Effects. Each game sound clip keeps its own three levels (they are also in the inspector). The faders change the game sound clips of the track that are selected, or its game sound clips when none is selected; a line under them says which, and a fader says mixed where they differ. Drag to set them to the same level, hold Alt to keep the differences between them, and double-click to put them back to 0 dB.',
        'The Master strip at the right is the whole video. While “Normalize loudness” is on, its target sets the final level and the Master fader is off; turn normalization off to mix the level yourself. The Listen volume under the picture never changes the video.',
        'Every clip has its own fades: drag the square handles at the top corners of a clip on the timeline (double-click a handle to remove the fade). A picture fades its opacity, a sound its volume. A play and its game sound fade together by default; hold Alt to change only one, or turn “Link fades” off in the inspector.',
      ];
    },
    keywords: [
      'mixer',
      'fader',
      'meter',
      'stems',
      'master',
      'loudness',
      'normalize',
      'fade',
      'fade in',
      'fade out',
      'solo',
      'mute',
      'volume',
      'LUFS',
    ],
    screen: 'player',
  },
  {
    id: 'youtube-text',
    title: 'YouTube title and description',
    body: [
      'The YouTube tab of the studio’s Thumbnail workspace writes the video’s title and description from templates. Tokens in braces, such as {player}, {title}, {acc} and {pp}, are filled in with the same data as the thumbnail; click a token to insert it where the caret was in the field you typed in last.',
      'The counters show YouTube’s limits: 100 characters in a title and 5,000 in a description. YouTube does not accept < or > in either. Nothing is uploaded: use “Copy title” and “Copy description”, then paste them into YouTube Studio.',
      'The templates are kept with each video, carried to the next one, and saved with the thumbnail style in a layout preset.',
    ],
    keywords: ['youtube', 'title', 'description', 'upload', 'copy', 'tokens', 'thumbnail'],
    screen: 'player',
  },
  {
    id: 'export-video',
    title: 'Exporting a video',
    body: [
      '“Export…” at the right end of the top bar (or Ctrl+E) opens the export dialog for the play as the studio shows it. Choose the encoder, codec, size, frame rate and quality, the folder and the file name, then Export puts the video in the queue. “Save job file…” in the ⋯ menu at the top of the dialog writes the same job as a file for the command line.',
      'Built-in is usually the fastest (Opus audio). ffmpeg offers AAC, x264, HEVC and more options, and needs ffmpeg chosen in Settings (Video export).',
      'Range writes the whole video, or only the part between In and Out, the marks you set in the studio with I and O; it starts on the first frame at or after In. The video is exactly what the timeline shows; make a fade in or out with the fade handles of the clips or a transition.',
      'The loudness is the project’s: the dialog shows what Mixer › Master sets, and a link opens the Mixer. YouTube files saves the project’s thumbnail and its YouTube title and description beside the video. Exports wait in the queue, where each one shows its progress.',
    ],
    keywords: [
      'export',
      'render',
      'encode',
      'video',
      'mp4',
      'queue',
      'range',
      'fade',
      'in',
      'out',
      'ffmpeg',
      'codec',
      'resolution',
      'fps',
      'job',
    ],
    screen: 'player',
  },
  {
    id: 'thumbnail-editing',
    title: 'Editing a thumbnail',
    list: [
      'Drag to move a layer, the handles to resize it (Alt: no snapping)',
      'Double-click a text to edit it in place',
      'Right-click for reset, order, hide and duplicate',
      'Ctrl+Z undo · Ctrl+Y redo · Ctrl+D duplicate · Del delete',
    ],
    body: [
      'Text is filled in from the data with tokens such as {player}, {pp} and {acc}: the same style gives every replay its own thumbnail. Chinese, Japanese and Korean text is drawn in the system’s fonts, which differ between computers.',
    ],
    keywords: [
      'thumbnail',
      'layer',
      'properties',
      'token',
      'text',
      'font',
      'cjk',
      'png',
      'canvas',
      'handles',
    ],
    screen: 'player',
  },
  // Player topics still to come: the skin menu in the top bar.
  {
    id: 'natural-cursor',
    title: 'Natural cursor options',
    body: [
      'With the Natural cursor, “Auto options” in the top bar of the playback screen opens its panel. Choosing a cursor feel sets every option at once; the sliders then fine-tune it.',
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
    body: [
      'F1 shows the shortcuts of the current screen.',
      'Keys of a single key can be changed in the settings (the gear), category Keyboard shortcuts; the lists here show the keys as changed.',
    ],
    keywords: ['keyboard', 'keys', 'hotkeys', 'F1', 'Esc'],
    screen: 'common',
  },
  {
    id: 'volume-display',
    title: 'The volume display',
    body: [
      'Alt+↑ / Alt+↓, or Alt with the mouse wheel, change the volume from any screen and show round meters in the bottom right corner for Master, Music and Effects. Alt+← / Alt+→ pick which one while they show. Ctrl+F4 mutes Master (it stays muted until the app closes, and turning the volume up ends it).',
      'Point at a meter and turn the wheel, or drag it up and down, to change that one. The meters fade after a second, unless the pointer is on them. In the studio there is one meter, the Listen volume, which is the same as the slider beside the In and Out controls.',
      'These volumes are what you hear. They never change an exported video. Unlike in osu!, the first Alt+↑ / Alt+↓ already changes the volume. The same three values are in the settings, under Playback.',
    ],
    keywords: [
      'volume',
      'mute',
      'alt',
      'scroll',
      'wheel',
      'ctrl f4',
      'master',
      'music',
      'effects',
      'listen',
      'sound',
    ],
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
  ...SETTINGS_TOPICS,
];

/** The topic `id`, undefined for none. */
export function helpTopic(id: string): HelpTopic | undefined {
  return HELP_TOPICS.find((topic) => topic.id === id);
}

/** What a "?" popover shows. */
export interface PopoverContent {
  readonly title: string;
  /** Bulleted points before the paragraphs; empty for none. */
  readonly list: readonly string[];
  readonly paragraphs: readonly string[];
  /** The manual section it links to; null when the button has none. */
  readonly topicId: string | null;
}

/**
 * The popover of the "?" button `name`: its topic's title, list and first
 * paragraphs when there is a topic of that id, otherwise `title` and `text`
 * (one paragraph, or several) as given by the button. A button without a topic
 * of its own can still link to the manual section `manualTopic`.
 */
export function popoverContent(
  name: string,
  title?: string,
  text?: string | readonly string[],
  manualTopic?: string,
): PopoverContent {
  const topic = helpTopic(name);
  if (topic) {
    return {
      title: topic.title,
      list: topic.list ?? [],
      paragraphs: topic.body.slice(0, POPOVER_PARAGRAPHS),
      topicId: topic.id,
    };
  }
  if (title === undefined || text === undefined) {
    throw new Error(`The help button "${name}" has no topic and no text.`);
  }
  if (manualTopic !== undefined && helpTopic(manualTopic) === undefined) {
    throw new Error(`The help button "${name}" links to the unknown topic "${manualTopic}".`);
  }
  return {
    title,
    list: [],
    paragraphs: typeof text === 'string' ? [text] : text,
    topicId: manualTopic ?? null,
  };
}
