/**
 * What the settings screen lists, as data: the categories with their titles and leads, and every
 * setting row with its label, description, the words the search also finds it by and its "?"
 * topic. The screen builds each row's controls by its id; the search runs over this data, so it
 * can be tested without a page.
 */

import { foldName } from '@ord/core';
import { ENCODER_HELP } from '../messages.ts';

/** The categories, in order. */
export const SETTINGS_CATEGORIES = [
  'general',
  'folders',
  'library',
  'media',
  'api',
  'appearance',
  'playback',
  'video',
  'performance',
  'shortcuts',
  'privacy',
] as const;
export type SettingsCategory = (typeof SETTINGS_CATEGORIES)[number];

export interface CategoryInfo {
  readonly title: string;
  /** The sentence under the title. */
  readonly lead: string;
}

export const CATEGORY_INFO: Readonly<Record<SettingsCategory, CategoryInfo>> = {
  general: { title: 'General', lead: 'About this copy of the app and where it keeps its files.' },
  folders: {
    title: 'osu! folders',
    lead: 'Where your osu! stable and lazer installations are. These are only ever read.',
  },
  library: {
    title: 'Library',
    lead: 'Where the files you import are kept, and how much space they take.',
  },
  media: {
    title: 'Media',
    lead: 'How the files you add are brought in: copied or linked, and converted when needed.',
  },
  api: {
    title: 'osu! API',
    lead: 'Optional and free. You make a key on the osu! website and paste it here.',
  },
  appearance: { title: 'Appearance', lead: 'The look of the interface. Videos are not affected.' },
  playback: {
    title: 'Playback',
    lead: 'What new projects start with, and what this computer plays and listens with.',
  },
  video: {
    title: 'Video export',
    lead: 'What every export starts from.',
  },
  performance: {
    title: 'Performance',
    lead: 'What this computer spends memory and work on. These are not part of exported settings.',
  },
  shortcuts: {
    title: 'Keyboard shortcuts',
    lead: 'Click a key, then press the new one. Esc cancels.',
  },
  privacy: { title: 'Privacy', lead: 'What leaves your computer (almost nothing) and what stays.' },
};

/** One setting of the screen. */
export interface SettingRow {
  /** Names the row's controls (`data-setting`) and its element (`#setting-<id>`). */
  readonly id: string;
  readonly category: SettingsCategory;
  /** A heading the row starts a group under, in its category. */
  readonly group?: string;
  /** The hover tip of the group's heading (on the row that starts the group). */
  readonly groupTip?: string;
  readonly label: string;
  /** What the row does: its name's hover tip (and the search finds the row by it). */
  readonly description?: string;
  /**
   * One short line shown under the name, only for a consequence the user must weigh (a risk or a
   * safety statement); everything else is in the tip.
   */
  readonly inline?: string;
  /** More words the search finds the row by. */
  readonly keywords?: string;
  /** The help topic of its "?". */
  readonly help: string;
  /** Controls under the text instead of beside it (lists, cards, the wizard). */
  readonly wide?: boolean;
}

export const SETTING_ROWS: readonly SettingRow[] = [
  // ---- General
  {
    id: 'version',
    category: 'general',
    label: 'Version',
    description: 'The version of the app and the system it runs on.',
    keywords: 'about platform build',
    help: 'settings-general',
  },
  {
    id: 'data-folder',
    category: 'general',
    label: 'Library folder',
    description:
      'Where the app keeps imported beatmaps, skins and replays, your projects, layout presets and media.',
    keywords: 'data folder path open files',
    help: 'settings-general',
  },
  {
    id: 'cache-folder',
    category: 'general',
    label: 'Cache folder',
    description:
      'Where the app keeps what it can make again: the osu! API cache and temporary export files.',
    keywords: 'cache folder open temporary api',
    help: 'settings-general',
  },
  {
    id: 'logs-folder',
    category: 'general',
    label: 'Log files',
    description:
      'Where the app writes what went wrong (errors, warnings and files it could not read). Attach them to a report; they stay on this computer.',
    keywords: 'log logs folder open report error diagnostics',
    help: 'settings-general',
  },
  {
    id: 'update-check',
    category: 'general',
    label: 'Check for updates',
    description:
      'Looks at the project’s GitHub releases page when the app starts, at most once a day, and tells you when a newer version is out. Nothing is downloaded or installed. It is the only connection the app makes by itself besides the osu! API.',
    keywords: 'update new version release upgrade github notify internet connection',
    help: 'settings-general',
  },
  // ---- osu! folders
  {
    id: 'stable',
    category: 'folders',
    label: 'osu! stable',
    description: 'The osu! folder with osu!.db, Songs, Skins and Replays.',
    keywords: 'path songs osu!.db detect browse rescan found not found',
    help: 'osu-folders',
    wide: true,
  },
  {
    id: 'lazer',
    category: 'folders',
    label: 'osu! lazer',
    description: 'The data folder with client.realm and its files.',
    keywords: 'path realm detect browse rescan found not found',
    help: 'osu-folders',
    wide: true,
  },
  {
    id: 'read-only',
    category: 'folders',
    label: 'Read-only access',
    description:
      'osu! folders are only ever read. The app never writes, moves or deletes anything in them, so osu! can keep running while you use it.',
    inline: 'Nothing in your osu! folders is ever written, moved or deleted.',
    keywords: 'safe modify delete lock',
    help: 'lock',
  },
  // ---- Library
  {
    id: 'library-location',
    category: 'library',
    group: 'Location',
    label: 'Library location',
    description:
      'Changing it moves the files for you; if anything fails, they stay where they are.',
    keywords: 'folder path move change reset storage import',
    help: 'library-location',
    wide: true,
  },
  {
    id: 'library-use',
    category: 'library',
    group: 'Location',
    label: 'Use an existing library folder',
    description:
      'Points the app at a library folder made on another computer or kept from before. Nothing is copied, moved or deleted: its projects, layout presets, files and portable settings are the ones used from then on.',
    inline: 'Nothing is copied, moved or deleted.',
    keywords: 'folder path existing another computer new machine take along restore backup',
    help: 'library-location',
    wide: true,
  },
  {
    id: 'import-beatmap-videos',
    category: 'library',
    group: 'Import',
    label: 'Import beatmap videos',
    description:
      'Keep the videos of the beatmaps in the .osz files you import. They can be large. Beatmaps read from the osu! folders always have theirs.',
    keywords: 'beatmap video osz import ask prompt dialog movie size',
    help: 'settings-import-videos',
  },
  {
    id: 'ask-before-deleting',
    category: 'library',
    group: 'Deleting',
    label: 'Ask before deleting',
    description:
      'Asks before projects and imported beatmaps and replays are deleted from the library. They go to the system’s trash, asked or not.',
    keywords: 'delete confirm confirmation remove trash recycle bin dont ask again prompt',
    help: 'settings-ask-before-deleting',
  },
  {
    id: 'settings-file',
    category: 'library',
    group: 'Settings file',
    label: 'Settings file',
    description:
      'The settings that go with you (the shortcuts, Auto, the looks, the export defaults) are kept in the library folder. Export them to a file, or import such a file here. The settings of this computer (the encoder, the folders, the volume) are not in it.',
    keywords: 'export import backup shortcuts transfer portable settings',
    help: 'settings-general',
  },
  {
    id: 'disk-usage',
    category: 'library',
    group: 'Disk usage',
    label: 'Disk usage',
    description: 'Only the app’s own files are counted, not your osu! folders.',
    keywords: 'disk space size storage cache clear temporary api cache',
    help: 'settings-disk-usage',
    wide: true,
  },
  {
    id: 'media-library',
    category: 'library',
    group: 'Disk usage',
    label: 'Media library',
    description:
      'Every picture, video and sound the library holds or points to, with the projects and layout presets that use it. Delete files, remove links, copy linked files into the library, or remove the files nothing uses. A linked original is never touched.',
    keywords:
      'remove delete clean unused files pictures images videos sounds custom elements assets media manage links',
    help: 'settings-disk-usage',
  },
  // ---- Media
  {
    id: 'media-link-above',
    category: 'media',
    label: 'Link files larger than',
    description:
      'A file larger than this is linked to the original by default instead of copied into the library: no disk space is used, and it shows Media offline if the file moves. All files links every file; Never copies every file.',
    inline: 'Linked files show as offline if moved.',
    keywords: 'link copy size gigabytes large recording original disk space',
    help: 'settings-media-link',
  },
  {
    id: 'media-ask-on-drop',
    category: 'media',
    label: 'Ask when files are dropped',
    description:
      'Off: a file you drop on the studio is added at once when it can be used as it is. On: every drop opens the import panel first, to choose copy or link, sound tracks and quality.',
    keywords: 'drop drag ask panel import prompt confirm',
    help: 'settings-media-link',
  },
  {
    id: 'media-sounds',
    category: 'media',
    label: 'Sound tracks of a video',
    description:
      'Which sound tracks come with a video you add: each as its own sound clip, the first only, all mixed into one, or none. The import panel can change it for one file.',
    keywords: 'sound audio tracks mic desktop mixed first none clip',
    help: 'settings-media-sounds',
  },
  {
    id: 'media-quality',
    category: 'media',
    label: 'Conversion quality',
    description:
      'What the app makes of a file it cannot read as it is: Efficient is quicker and smaller, High is slower and larger. The import panel can change it for one file.',
    keywords: 'convert conversion quality efficient balanced high ffmpeg h264 hevc iphone',
    help: 'settings-media-quality',
  },
  {
    id: 'media-picture-length',
    category: 'media',
    label: 'Pictures last',
    description:
      'How long a picture lasts when you put it on the timeline, in seconds (1 to 600), from the playhead or where you drop it. Drag its edges on the timeline to change one picture.',
    keywords: 'picture image still duration length seconds timeline',
    help: 'settings-media-picture',
  },
  // ---- osu! API
  {
    id: 'api',
    category: 'api',
    label: 'Connect to the osu! API',
    description:
      'Uses your own OAuth application; the secret is kept in the system’s keychain. Everything but the online features works without it.',
    keywords: 'oauth client id secret callback token keychain rate limit connect remove disconnect',
    help: 'settings-api',
    wide: true,
  },
  {
    id: 'say-website-missing',
    category: 'api',
    label: 'Say when website data is missing',
    description:
      'While the osu! API is not set up, the studio says which elements and cards have no osu! website data: a mark in the bar above the preview and a line in the Inspector. Off: it says neither on this computer.',
    keywords: 'no website data hint notice mark warning inspector dont show again hidden',
    help: 'settings-api',
  },
  {
    id: 'auto-load-leaderboard',
    category: 'api',
    label: 'Auto-load leaderboards',
    description:
      'Off: the library’s Online leaderboard tab waits for “Load leaderboard”. On: it loads by itself once the selection rests on a difficulty.',
    keywords: 'online leaderboard load automatic requests rate limit',
    help: 'online-leaderboard',
    wide: true,
  },
  {
    id: 'api-refresh',
    category: 'api',
    label: 'Refresh online data',
    description:
      'How long leaderboards, player profiles and top plays are kept before they are fetched again. Beatmaps, scores and avatars change rarely and keep their own times.',
    keywords:
      'cache lifetime refresh fetch again online data leaderboard player top plays requests rate limit',
    help: 'settings-api',
  },
  // ---- Appearance
  {
    id: 'theme',
    category: 'appearance',
    label: 'Theme',
    description:
      'A is close to osu!lazer, B is a calm tool, C (the default) looks like a director’s monitor.',
    keywords: 'look colours lazer tool monitor',
    help: 'settings-theme',
  },
  {
    id: 'mode',
    category: 'appearance',
    label: 'Mode',
    description:
      'Dark, light, or whatever your computer is set to. The video and the covers with text on them stay dark.',
    keywords: 'light dark system colours bright night appearance scheme',
    help: 'settings-theme',
  },
  {
    id: 'list-style',
    category: 'appearance',
    group: 'Layout',
    label: 'List style',
    description: 'How the library lists the beatmap sets.',
    keywords: 'rows banners grid layout',
    help: 'list-styles',
  },
  {
    id: 'detail-side',
    category: 'appearance',
    label: 'Detail panel',
    description: 'Which side of the library the selected set’s panel is on.',
    keywords: 'left right layout',
    help: 'list-styles',
  },
  {
    id: 'arc',
    category: 'appearance',
    label: 'Curved banner list',
    description: 'Banners curve like a carousel.',
    keywords: 'arc carousel banners',
    help: 'list-styles',
  },
  {
    id: 'backdrop',
    category: 'appearance',
    group: 'Page background',
    label: 'Background blur and dim',
    description: 'The selected beatmap’s picture behind the library, for the theme in use.',
    keywords: 'blur dim background backdrop',
    help: 'list-styles',
    wide: true,
  },
  // ---- Playback
  {
    id: 'start-layout-preset',
    category: 'playback',
    group: 'Defaults for new projects',
    groupTip: 'An open project is changed in the Project inspector, not here.',
    label: 'New projects start from',
    description:
      'The layout preset a new project is made from. Projects you already have keep their own look.',
    keywords: 'layout preset template start new project default look',
    help: 'settings-start-layout-preset',
  },
  {
    id: 'start-vertical-layout-preset',
    category: 'playback',
    label: 'New vertical versions start from',
    description:
      'The layout preset the 9:16 version of a project is made from. Versions you already have keep their own look.',
    keywords: 'layout preset template start vertical 9:16 shorts tiktok reels look',
    help: 'settings-start-vertical-layout-preset',
  },
  {
    id: 'follow-applied-layout-preset',
    category: 'playback',
    label: 'Follow the last applied layout preset',
    description:
      'Applying a layout preset to a project also sets “New projects start from”, or, in a 9:16 project, “New vertical versions start from”. Saving a layout preset never does.',
    keywords: 'layout preset apply start new project switch',
    help: 'settings-start-layout-preset',
  },
  {
    id: 'start-comparison-layout-preset',
    category: 'playback',
    label: 'New comparisons start from',
    description:
      'The layout preset a comparison of two replays is made from. “The look of new projects” is the built-in look new projects start from, in its version for two replays; Arc for any other.',
    keywords: 'layout preset template start compare comparison two replays versus vs look',
    help: 'settings-start-layout-preset',
  },
  {
    id: 'skin',
    category: 'playback',
    label: 'Default skin',
    description:
      'The skin new projects start with. A project keeps its own: change it with the Skin menu above the picture or a clip’s Inspector.',
    keywords: 'skin clean',
    help: 'settings-skin',
  },
  {
    id: 'auto-cursor',
    category: 'playback',
    label: 'Default Auto cursor',
    description: 'How the cursor moves in a new Auto project.',
    keywords: 'auto natural lazer dancer',
    help: 'settings-auto-cursor',
  },
  {
    id: 'show-hit300',
    category: 'playback',
    label: 'Show 300s',
    description: 'osu! normally hides the 300 judgements; this draws them too.',
    keywords: 'hit 300 judgement hide',
    help: 'playback-options',
  },
  {
    id: 'background-dim',
    category: 'playback',
    label: 'Background dim',
    description: 'The Dim a new project’s Background clip starts with.',
    keywords: 'dim background brightness',
    help: 'settings-background-dim',
  },
  {
    id: 'beatmap-video',
    category: 'playback',
    label: 'Use the beatmap’s video',
    description: 'New projects get the beatmap’s video as a clip under the gameplay.',
    keywords: 'beatmap video background movie avi mp4 flv',
    help: 'settings-beatmap-video',
  },
  {
    id: 'beatmap-storyboard',
    category: 'playback',
    label: 'Beatmap storyboard',
    description: 'New projects get the beatmap’s storyboard as a clip above the background.',
    keywords: 'beatmap storyboard sprites animation osb background',
    help: 'settings-beatmap-storyboard',
  },
  {
    id: 'cursor-size',
    category: 'playback',
    label: 'Cursor size',
    description: 'Relative to the skin’s cursor.',
    keywords: 'cursor size scale',
    help: 'settings-cursor-size',
  },
  {
    id: 'automatic-cursor-size',
    category: 'playback',
    label: 'Follow circle size',
    description: 'Shrinks the cursor on beatmaps with smaller circles.',
    keywords: 'cursor size scale automatic circle size cs',
    help: 'settings-automatic-cursor-size',
  },
  {
    id: 'skip-intro',
    category: 'playback',
    label: 'Skip intro automatically',
    description: 'New projects start their gameplay where the skip button would go.',
    keywords: 'skip intro start automatic beginning',
    help: 'settings-skip-intro',
  },
  {
    id: 'ignore-beatmap-skin',
    category: 'playback',
    label: 'Ignore beatmap skin',
    description: 'Uses only the skin’s images, leaving out the skin elements a beatmap brings.',
    keywords: 'beatmap skin elements images hitcircle cursor',
    help: 'settings-ignore-beatmap-skin',
  },
  {
    id: 'ignore-beatmap-colours',
    category: 'playback',
    label: 'Ignore beatmap colours',
    description: 'Uses the skin’s combo and slider colours instead of the beatmap’s.',
    keywords: 'beatmap colours colors combo slider skin',
    help: 'settings-ignore-beatmap-colours',
  },
  {
    id: 'ignore-beatmap-hitsounds',
    category: 'playback',
    label: 'Ignore beatmap hitsounds',
    description: 'Plays the skin’s hitsounds instead of the beatmap’s own samples.',
    keywords: 'beatmap hitsounds samples sounds skin custom',
    help: 'settings-ignore-beatmap-hitsounds',
  },
  {
    id: 'audio-offset',
    category: 'playback',
    group: 'Audio',
    label: 'Audio offset',
    description:
      'Positive values play the audio later. Only the preview on this computer moves; videos are always in sync.',
    keywords: 'latency sync delay ms',
    help: 'settings-audio-offset',
  },
  {
    id: 'volume-master',
    category: 'playback',
    label: 'Master volume',
    description:
      'Listening preferences only. They never change the exported video: its mix is set in the studio’s Mixer. The volume display (Alt+arrows) changes the same three values.',
    keywords: 'volume sound audio',
    help: 'volume',
  },
  {
    id: 'volume-music',
    category: 'playback',
    label: 'Music volume',
    keywords: 'volume song',
    help: 'volume',
  },
  {
    id: 'volume-effects',
    category: 'playback',
    label: 'Effects volume',
    description: 'The hitsounds.',
    keywords: 'volume hitsound sfx',
    help: 'volume',
  },
  {
    id: 'volume-keys',
    category: 'playback',
    label: 'Volume keys',
    description:
      'They work on every screen. Alt+←/→ switch between Master, Music and Effects while the volume display shows; in the studio the display has the Listen volume only.',
    keywords: 'volume shortcut keys alt scroll mute ctrl f4 f3',
    help: 'volume',
  },
  // ---- Video export
  {
    id: 'encoder',
    category: 'video',
    group: 'Encoder',
    label: 'Encoder',
    description: ENCODER_HELP,
    keywords: 'webcodecs ffmpeg hardware nvenc qsv amf gpu',
    help: 'settings-encoder',
  },
  {
    id: 'codec',
    category: 'video',
    label: 'Video codec',
    description: 'H.264 plays everywhere; AV1 is smaller at the same quality but slower.',
    keywords: 'h264 av1 codec',
    help: 'settings-encoder',
  },
  {
    id: 'hardware',
    category: 'video',
    label: 'Hardware acceleration',
    description:
      'Auto uses the graphics card’s encoder and starts over in software when it stops responding. Software only always encodes on the processor.',
    keywords: 'hardware software gpu acceleration encoder auto cpu stalls stuck',
    help: 'settings-encoder',
  },
  {
    id: 'ffmpeg',
    category: 'video',
    label: 'FFmpeg',
    description:
      'Your own ffmpeg; hardware encoders are found by trying them once. Search again finds one installed while the app runs.',
    keywords:
      'ffmpeg path nvenc qsv amf x264 hardware gpu test encoders browse search again install winget not found',
    help: 'settings-ffmpeg',
    wide: true,
  },
  {
    id: 'resolution',
    category: 'video',
    group: 'Picture',
    label: 'Resolution',
    keywords: '720p 1080p 1440p 4k size',
    help: 'settings-resolution',
  },
  {
    id: 'fps',
    category: 'video',
    label: 'Frame rate',
    keywords: 'fps 30 60 120 240',
    help: 'settings-resolution',
  },
  {
    id: 'quality',
    category: 'video',
    label: 'Quality',
    keywords: 'bitrate preset draft balanced high archive',
    help: 'settings-quality',
  },
  {
    id: 'motion-blur',
    category: 'video',
    label: 'Motion blur',
    description: 'Blends several rendered frames into each frame of the video.',
    keywords: 'blur frames blended render time smooth',
    help: 'settings-motion-blur',
    wide: true,
  },
  {
    id: 'intro-music',
    category: 'video',
    group: 'Cards',
    label: 'Music under the intro cards',
    description:
      'New projects only. In any project you can add or remove the song from Media › Project.',
    keywords: 'song preview music intro cards player beatmap',
    help: 'settings-intro-music',
  },
  {
    id: 'audio-codec',
    category: 'video',
    group: 'Audio',
    label: 'Audio codec',
    keywords: 'opus aac bitrate',
    help: 'settings-audio-codec',
  },
  {
    id: 'loudness',
    category: 'video',
    label: 'Loudness normalisation',
    description:
      'New projects start with the video brought to -14 LUFS, the loudness YouTube plays at.',
    keywords: 'lufs normalize normalise volume',
    help: 'settings-loudness',
  },
  {
    id: 'output-folder',
    category: 'video',
    group: 'Output',
    label: 'Output folder',
    keywords: 'folder save videos path',
    help: 'settings-output-folder',
  },
  {
    id: 'file-name',
    category: 'video',
    label: 'File name template',
    description: 'Click a token to insert it where the cursor is.',
    keywords: 'filename template tokens player artist title diff mods acc pp date',
    help: 'settings-file-name',
    wide: true,
  },
  {
    id: 'youtube-files',
    category: 'video',
    label: 'YouTube files',
    keywords: 'youtube thumbnail title description text png upload beside video',
    help: 'settings-youtube-files',
  },
  {
    id: 'taskbar-progress',
    category: 'video',
    group: 'Queue',
    label: 'Taskbar progress',
    keywords: 'task bar button progress export queue paused failed yellow red',
    help: 'settings-taskbar-progress',
  },
  {
    id: 'flash-when-finished',
    category: 'video',
    label: 'Flash when finished',
    keywords: 'flash blink notify notification taskbar export queue finished done failed',
    help: 'settings-flash-when-finished',
  },
  {
    id: 'keep-awake',
    category: 'video',
    label: 'Keep the computer awake',
    keywords: 'sleep suspend standby power screen export queue night',
    help: 'settings-keep-awake',
  },
  // ---- Performance
  {
    id: 'studio-memory',
    category: 'performance',
    label: 'Media memory limit',
    description:
      'The most memory the studio and the playback screen keep of decoded video frames, video decoders and sound in all, so that playing and jumping around does not decode the same thing again. When it is full, what has gone unused longest or is farthest from the playhead is let go of first, never what the picture on show needs. Lower: less memory, but jumping back to a place you left decodes it again. It applies at once.',
    keywords: 'memory ram cache preview studio video frames decoded sound limit budget gigabytes',
    help: 'settings-studio-memory',
  },
  {
    id: 'library-pictures',
    category: 'performance',
    label: 'Library picture cache',
    description:
      'Pictures of the library kept decoded in memory: the thumbnails of the list and the covers of the Top plays lines. More scrolls back faster; less saves memory. A picture that is let go of is decoded again when you scroll back to it, which takes a few tens of milliseconds. It applies at once.',
    keywords:
      'memory ram cache thumbnails pictures covers backgrounds library list scroll banners grid rows megabytes',
    help: 'settings-library-pictures',
  },
  {
    id: 'preview-rate',
    category: 'performance',
    label: 'Preview frame rate',
    description:
      'How many frames per second the studio’s preview and the playback screen draw while they play: 30 fps halves the work for slow computers, the export’s rate follows the project, and the display’s is smoother on 120–240 Hz displays at up to four times the work. The export is not affected.',
    keywords:
      'fps smooth refresh hz display monitor 30 60 120 144 240 studio player playback screen preview speed',
    help: 'settings-preview-rate',
  },
  {
    id: 'ffmpeg-frames',
    category: 'performance',
    label: 'Frames in flight to ffmpeg',
    description:
      'With the ffmpeg encoder: how many frames may be on their way to ffmpeg at once. Each takes about 3 MB at 1080p (12 MB at 4K). The encoder is usually the slowest part, so more rarely makes an export faster; ffmpeg gets the same frames at any number.',
    keywords: 'ffmpeg export speed frames buffer pipeline queue memory encoder',
    help: 'settings-ffmpeg-frames',
  },
  {
    id: 'ffmpeg-threads',
    category: 'performance',
    label: 'ffmpeg threads',
    description:
      'With the ffmpeg encoder: how many threads ffmpeg encodes with. Fewer threads use less memory and encode slower.',
    keywords: 'ffmpeg export speed threads cpu cores memory encoder x264 x265',
    help: 'settings-ffmpeg-threads',
  },
  // ---- Keyboard shortcuts
  {
    id: 'shortcuts',
    category: 'shortcuts',
    label: 'Shortcuts',
    description: 'Only shortcuts of a single key can be changed.',
    keywords: 'keyboard hotkey keys binding conflict reset',
    help: 'settings-shortcuts',
    wide: true,
  },
  // ---- Privacy
  {
    id: 'privacy',
    category: 'privacy',
    label: 'What this app does with your data',
    keywords: 'telemetry analytics tracking upload network crash',
    help: 'settings-privacy',
    wide: true,
  },
];

/**
 * Whether `row` is found by `words` (folded, from `queryWords`): every word in its label,
 * description, keywords or its category's title; `extra` adds text the row shows (its shortcut
 * list, say).
 */
export function rowMatches(row: SettingRow, words: readonly string[], extra = ''): boolean {
  if (words.length === 0) return true;
  const text = foldName(
    [
      row.label,
      row.description ?? '',
      row.inline ?? '',
      row.keywords ?? '',
      CATEGORY_INFO[row.category].title,
      extra,
    ].join('\n'),
  );
  return words.every((word) => text.includes(word));
}
