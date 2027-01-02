/**
 * The manual's Settings chapter: one topic for each setting's "?" (and each category's), in the
 * order of the settings screen. Merged into `HELP_TOPICS`.
 */

import { YOUTUBE_FILES_HELP } from '../messages.ts';
import type { HelpTopic } from './topics.ts';

const topic = (id: string, title: string, body: string[], keywords: string[]): HelpTopic => ({
  id,
  title,
  body,
  keywords,
  screen: 'settings',
});

export const SETTINGS_TOPICS: readonly HelpTopic[] = [
  topic(
    'settings',
    'Settings',
    [
      'The gear button opens the settings, from the library or the playback screen; ✕ or Esc goes back to where you were, as you left it. A playback pauses while the settings are open.',
      'The categories are on the left. Type in the search box (/ jumps to it) to find settings in every category at once; the words found are marked.',
      'Every change applies at once and is remembered; there is no Save button.',
    ],
    ['preferences', 'options', 'gear', 'search', 'save'],
  ),
  topic(
    'settings-general',
    'General',
    [
      'Shows the version of the app, the system it runs on, the library folder, where the app keeps the files you import, and the cache folder, where it keeps what it can make again (the osu! API cache and temporary export files). “Open folder” shows either in the file manager. “Open logs folder” shows the log files, where the app writes errors, warnings and files it could not read; they stay on this computer, and the app keeps only the latest few and deletes ones older than 30 days. Attach them when you report a problem.',
      '“Check for updates” (on by default) looks at the project’s GitHub releases page each time the app starts, at most once a day, and shows a notice with a link when a newer version is out. It only tells you: nothing is downloaded or installed. It is the only connection the app makes by itself besides the osu! API, and it sends nothing but the request itself, with the app’s version as its name. Turn it off and the app never connects for this at all: “Check now” is disabled too. With it on, “Check now” asks once when you press it, and again only after a minute.',
    ],
    [
      'version',
      'platform',
      'about',
      'data folder',
      'cache folder',
      'update',
      'new version',
      'release',
    ],
  ),
  topic(
    'settings-import-videos',
    'Import beatmap videos',
    [
      'Keeps the videos of the beatmaps in the .osz files you import. Off by default: videos are often tens of megabytes, and imported beatmaps are copied into the library. Only the video a beatmap names is kept; other videos in the archive never are.',
      'When an import has beatmaps with videos, a question lists them with their sizes and the button the setting prefers is the default. Ticking “Don’t ask again” keeps your answer here and stops the question; “Ask on import again” under the setting brings it back. Esc cancels the whole import.',
      'Importing a beatmap that is already in the library with videos on adds its video and changes nothing else. Beatmaps read from osu! stable or lazer are not copied, so they are not affected. With no video, the beatmap video track of a new project is empty.',
    ],
    ['import', 'beatmap', 'video', 'osz', 'ask', 'dialog', 'size'],
  ),
  topic(
    'settings-ask-before-deleting',
    'Ask before deleting',
    [
      'With this on, the default, a question names what is deleted before projects or imported beatmap sets and replays leave the library. Ticking “Don’t ask again” in it turns this off. Asked or not, what is deleted goes to the system’s trash, where it can be restored.',
      'The media library window has questions of its own, which this does not change.',
    ],
    ['delete', 'confirm', 'ask', 'trash', 'recycle bin', 'project', 'replay'],
  ),
  topic(
    'settings-disk-usage',
    'Disk usage',
    [
      'How much space the app’s own files take: imported beatmap sets, skins and replays, the cached answers of the osu! API, and temporary files of exports that did not finish. Your osu! folders are not counted.',
      '“Clear temporary files” deletes what unfinished exports left behind (never the files of a running export). “Clear API cache” deletes the cached answers; they are fetched again when needed.',
      '“Manage media library…” opens the list of every picture, video and sound the library holds or points to, with the projects and layout presets that use each. “Remove unused files…” in it moves to the system’s trash the files that nothing uses any more: no layout preset, project (with its undo history while it is open), thumbnail or queued export. It lists exactly which and asks first. Files added in the last ten minutes are always kept.',
    ],
    ['disk', 'space', 'size', 'storage', 'cache', 'temporary', 'clear', 'unused', 'pictures'],
  ),
  topic(
    'settings-media-link',
    'Linking files',
    [
      'A file you add is copied into the library, or linked: the library then points to the original where it is, and nothing is copied. A linked file uses no disk space, which matters for a recording of hours; the price is that it shows Media offline when the file moves, or the drive it is on is not connected. The app only ever reads a linked file: it never writes to it, renames it or moves it to the trash.',
      'Files larger than this size are linked by default; All files, the default, links every file, and Never copies every file. The import panel can change it for one file, and a notice after a drop offers Copy into library for a file that was linked. A file that has to be converted is always kept as the converted copy, and a file still being written (an OBS recording that is going) cannot be linked. With Ask when files are dropped on, every drop opens the import panel first.',
    ],
    ['link', 'copy', 'size', 'large', 'recording', 'original', 'offline', 'disk space'],
  ),
  topic(
    'settings-media-sounds',
    'Sound tracks of a video',
    [
      'A recording from OBS often holds several sound tracks (the desktop sound and the microphone). This is which of them come with a video you add: each track as its own sound clip, so that you can mix them on the timeline, the first track only, all of them mixed into one clip, or none.',
      'The import panel shows the tracks of a file and can change the choice for it.',
    ],
    ['sound', 'audio', 'tracks', 'microphone', 'desktop', 'obs', 'mixed', 'clip'],
  ),
  topic(
    'settings-media-quality',
    'Conversion quality',
    [
      'A file the app cannot read as it is (an iPhone movie in HEVC or HDR, ProRes, an AVI, a photo in HEIC, a sound file longer than an hour) is converted once, when you add it, with your ffmpeg, into H.264 video, AAC sound or a PNG picture. The original is never changed.',
      'Efficient is quicker and makes smaller files, Balanced is the default, High is slower and larger. The panel shows about how large the file will be. Quality changes the size of the file, not how the app reads it: the converted file is read the same on every computer.',
    ],
    [
      'convert',
      'conversion',
      'quality',
      'ffmpeg',
      'h264',
      'hevc',
      'hdr',
      'iphone',
      'prores',
      'heic',
    ],
  ),
  topic(
    'settings-media-picture',
    'How long pictures last',
    [
      'A picture has no length of its own, so one you put on the timeline lasts this many seconds (5 by default), from the playhead or where you drop it. Videos and sounds last as long as their file.',
      'The setting only decides the length a picture starts with: drag its edges on the timeline to make one picture shorter or longer.',
    ],
    ['picture', 'image', 'still', 'duration', 'length', 'seconds', 'timeline'],
  ),
  topic(
    'settings-api',
    'Connecting the osu! API',
    [
      'The osu! API is optional. It lets the app show online leaderboards, open score links, download replays and show the pictures of players and beatmaps. Everything else works without it.',
      'It uses an OAuth application of your own, so its client id and secret are yours, and so is its rate limit. Open the osu! account settings and, under OAuth, press New OAuth Application. Any name will do; leave Application Callback URLs empty.',
      'Press Show client secret and copy the Client ID and the Client Secret. The website shows the secret only right after registering; if you missed it, press Reset client secret there.',
      'The secret is tested before anything is saved, then kept in the system’s keychain (Windows data protection or the Linux secret store, GNOME Keyring or KWallet), never in a plain file.',
    ],
    ['oauth', 'client id', 'secret', 'callback', 'token', 'keychain', 'online', 'leaderboard'],
  ),
  topic(
    'settings-api-secret',
    'Keeping the client secret safe',
    [
      'Treat the secret like a password: anyone who has it can use the osu! API in your name, and if they misuse it, your osu! account can be restricted.',
      'The app keeps it on this computer only, encrypted by the system, and sends it only to osu.ppy.sh to get a token. If it leaks, press Reset client secret on the osu! website, then Remove it here and connect again.',
    ],
    ['secret', 'leak', 'password', 'encrypted', 'keychain', 'reset', 'remove', 'safe'],
  ),
  topic(
    'settings-api-status',
    'osu! API status and limits',
    [
      'Once connected, the settings show the client id, where the secret is kept and how many requests were sent in the last minute. The app sends at most 30 requests a minute and caches answers, well within what osu! allows.',
      '“Test again” asks osu! for a fresh token with the stored credentials. “Remove” deletes the client id and the secret from this computer; cached answers and downloaded replays stay.',
    ],
    ['rate limit', 'requests', 'test', 'remove', 'connected', 'refused', 'unreachable'],
  ),
  topic(
    'settings-theme',
    'Theme',
    [
      'Changes the look of the whole interface: Lazer is close to osu!lazer, Tool is a calm tool, Monitor (the default) looks like a director’s monitor. Videos are not affected.',
      '“Use the theme’s layout” also sets the list style and side of the detail panel the theme was designed with.',
      'Mode chooses dark, light, or whatever your computer is set to (System, which follows it while the app is open). The video, the thumbnail canvas and covers with text on them stay dark in every mode.',
    ],
    ['theme', 'look', 'colours', 'appearance', 'mode', 'dark', 'light', 'system'],
  ),
  topic(
    'settings-start-layout-preset',
    'New projects start from',
    [
      'The layout preset a new project is made from: its tracks, cards, look and, when it has them, the rules of the time line (which cards, how long, the transitions, the music, the failure effect and the mix). “Default” is the look the app starts with. Projects you already have keep their own look; changing this changes nothing in them.',
      '“Follow the last applied layout preset” (on by default) makes applying a layout preset to a project in the studio also set this list: a click on its row in the Layouts tab, Apply… with every part ticked, or Import with Apply ticked. Saving a layout preset, Save as new…, Revert, applying only some of its parts, a layout preset without tracks and one applied to a 9:16 project never change it. Switch it off and only this list does.',
      'A layout preset that was deleted shows as Default here, and the next new project starts from the default look.',
      'Music under the intro cards and Loudness normalisation in Video export are greyed while the layout preset chosen here has rules of its own: change them in a project and save the layout preset.',
      'The same goes for the rows of Playback that a layout preset’s skin gives new projects (Default skin, Show 300s, Cursor size, Follow circle size, Skip intro automatically and the three Ignore beatmap rows) and for Default Auto cursor when it has a cursor of its own.',
      '“New comparisons start from” is what Compare with… and Compare two… make a comparison of two replays from. “The look of new projects” takes the version for two replays of the built-in layout preset new projects start from, and Arc when they start from Default or one of your own. The list also has the built-in layout presets for two replays and your own horizontal ones for two replays. The Dim under the gameplay is Background dim’s either way.',
    ],
    ['layout preset', 'template', 'start', 'new project', 'apply', 'follow', 'default', 'compare'],
  ),
  topic(
    'settings-start-vertical-layout-preset',
    'New vertical versions start from',
    [
      'What 9:16 or “Make vertical version” makes a vertical version from. “The look of the 16:9 project” is the vertical form of the project’s built-in layout preset (Arc Vertical when it has none). The list also has the built-in vertical layout presets and your own vertical ones. A vertical version you already have keeps its own look.',
      'One of your own gives its places, styles and colours. The skin and look of the play, the player’s name and picture, the sound and the cut come from the 16:9 version, and the video opens and ends as with a built-in one.',
      '“Follow the last applied layout preset” sets this list too, when you apply a vertical layout preset to a 9:16 project.',
      'A layout preset that was deleted, cannot be read or is horizontal by now shows as “The look of the 16:9 project” here, and the next vertical version starts from that.',
    ],
    ['vertical', '9:16', 'layout preset', 'template', 'start', 'shorts', 'tiktok', 'reels'],
  ),
  topic(
    'settings-skin',
    'Default skin',
    [
      'The skin a new project starts with: a built-in one, or a skin from your osu! folders or imported.',
      'A project keeps its own: each clip that has a skin (gameplay clips, failure effects, game sound and skin elements) has its own, taken from this choice when the project is made. The playback screen draws the project, so changing this does not change a project that exists. To change a project’s skin use the Skin menu above the picture (it sets every clip that has a skin, and the mod icons that use one, in one step you can undo in the studio) or a clip’s Inspector.',
      'A layout preset new projects start from can give a skin of its own; this row is then greyed.',
    ],
    ['skin', 'built-in', 'clean'],
  ),
  topic(
    'settings-auto-cursor',
    'Default Auto cursor',
    [
      'How the cursor moves when Auto plays: Natural like a human player, lazer like osu!lazer’s Auto, Dancer in curves between the objects. Judgements are the same with each.',
      'The Auto tab of the library changes the same choice. A project keeps its own cursor: the cursor menu in the top bar of the playback screen changes the project’s, not this.',
      'A layout preset new projects start from can give a cursor of its own; this row is then greyed.',
    ],
    ['auto', 'cursor', 'natural', 'lazer', 'dancer'],
  ),
  topic(
    'settings-background-dim',
    'Background dim',
    [
      'The Dim a new project’s Background clip starts with, from 0% (the picture as it is) to 100% (black). After that the clip has its own, which the playback screen and an exported video use. Changing it here never changes a project that exists.',
    ],
    ['dim', 'background', 'brightness', 'dark'],
  ),
  topic(
    'settings-beatmap-video',
    'Use the beatmap’s video',
    [
      'Some beatmaps come with a video that osu! plays behind the objects. With this on, a new project puts it on its own track, “Beatmap video”, right above the Background track, as a clip starting where the beatmap says; when it ends the background picture shows again. The clip is an ordinary clip: trim, move, hide or delete it. Its Dim darkens the video itself and starts at the Background dim. The playback screen shows it through the project’s clip, like any other.',
      'A clip plays its file at its own speed, so under DT or HT the video does not speed up or slow down with the play: its start follows the play, its pace does not.',
      'The video’s sound is never used, as in osu!. Old formats (AVI, FLV and others) are converted with ffmpeg first, into the library, never into the osu! folder; the import shows its progress like any other file. A beatmap whose video is missing or cannot be converted just has no clip. On by default.',
      'A beatmap from an imported .osz file has its video only if it was imported with it (Settings › Library › Import beatmap videos). Beatmaps read from osu! stable or lazer folders always have theirs.',
      'Projects already made keep what they have: add the video to one from Media › Project.',
    ],
    ['beatmap', 'video', 'background', 'movie', 'avi', 'flv', 'mp4'],
  ),
  topic(
    'settings-beatmap-storyboard',
    'Beatmap storyboard',
    [
      'Some beatmaps come with a storyboard: pictures that move, fade and flash behind the objects, and some in front of them. With this on, a new project of a beatmap that has one puts what is behind the objects on its own track, “Storyboard”, above the Background and the beatmap’s video and under the playfield, and what is in front of them on another, “Storyboard (front)”, right above the playfield. Each clip’s Dim darkens what it draws and starts at the Background dim; its Frame says whether the 16:9 part is shown, or only the 4:3 part (Beatmap follows the beatmap’s own widescreen flag).',
      'A storyboard can also play sounds. They get an audio clip of their own, “Storyboard sounds”, linked with the pictures: each sound plays when the storyboard’s time reaches it, at its own volume times the clip’s, faster and higher with DT and slower and lower with HT, and one still sounding where the clip ends fades out. A sound the beatmap’s folder lacks is taken from the clip’s skin.',
      'What a storyboard does on a hit sound, a hit, or when the play starts passing or failing is drawn too, from what the play did, so a frame only depends on its time.',
      'A storyboard that draws the beatmap’s background picture itself covers what is under its clip with black, as the game does. The clips are linked, so moving, trimming, splitting or deleting one takes the others along; each keeps its own place and settings (the pictures their Dim and Frame, the sounds their volume and skin); otherwise they are ordinary clips: fade, hide or unlink them. On by default.',
      'Projects already made keep what they have: add the storyboard to one from Media › Project. A beatmap imported from an .osz file before storyboards were kept has no storyboard file; beatmaps read from osu! stable or lazer folders always have theirs.',
    ],
    ['beatmap', 'storyboard', 'sprites', 'osb', 'background', 'sounds', 'samples'],
  ),
  topic(
    'settings-cursor-size',
    'Cursor size',
    [
      'Scales the skin’s cursor, its middle and its trail, from half to twice its size. A new project’s gameplay clips start with it; each clip keeps its own (Cursor size in the Inspector).',
    ],
    ['cursor', 'size', 'scale', 'trail'],
  ),
  topic(
    'settings-automatic-cursor-size',
    'Follow circle size',
    [
      'Scales the cursor, its middle and its trail with the beatmap’s circle size, as the same option in osu! does: the cursor keeps its size at CS 4 and gets smaller as the circles do. The circle size counts after Hard Rock, Easy and difficulty changes. Off by default.',
      'It multiplies the cursor size above. A new project takes it and keeps its own after that.',
    ],
    ['cursor', 'size', 'automatic', 'circle', 'cs', 'scale'],
  ),
  topic(
    'settings-skip-intro',
    'Skip intro automatically',
    [
      'Where a beatmap has an intro long enough to show the skip button, a new project starts its gameplay past it, as if skip had been pressed at once; when it plays again from the end, it skips again. Moving back into the intro on the timeline still works. On by default.',
      'A new project takes this choice, and an exported video starts its gameplay at that point, after the intro cards. The project keeps its own Skip intro in the studio’s Project panel, which the playback screen follows.',
    ],
    ['skip', 'intro', 'start', 'automatic', 'beginning'],
  ),
  topic(
    'settings-ignore-beatmap-skin',
    'Ignore beatmap skin',
    [
      'A beatmap can bring skin elements in its folder, such as its own hit circles, numbers, slider ball or cursor; as in osu!, they are drawn in place of the skin’s, and the skin fills in everything else. With this on, only the skin’s images are used, as with the same switch in osu!.',
      'Sounds in the beatmap’s folder follow “Ignore beatmap hitsounds” instead, and the beatmap’s colours “Ignore beatmap colours”.',
      'A new project’s gameplay clips take this choice and keep their own after that (Inspector in the studio, or the Skin menu above the picture).',
    ],
    ['beatmap', 'skin', 'elements', 'images', 'hitcircle', 'cursor'],
  ),
  topic(
    'settings-ignore-beatmap-colours',
    'Ignore beatmap colours',
    [
      'A beatmap can set its own combo colours and slider colours. With this on, the skin’s colours are used instead, as with the same switch in osu!.',
      'A new project’s gameplay clips take this choice and keep their own after that.',
    ],
    ['beatmap', 'colours', 'colors', 'combo', 'slider', 'skin'],
  ),
  topic(
    'settings-audio-offset',
    'Audio offset',
    [
      'Moves the sound against the picture on the playback screen on this computer, from -100 to +100 ms: positive values play the audio later, for speakers or headphones that lag behind the screen.',
      'Exported videos are always in sync and ignore it.',
    ],
    ['audio', 'offset', 'latency', 'sync', 'delay', 'ms'],
  ),
  topic(
    'settings-ignore-beatmap-hitsounds',
    'Ignore beatmap hitsounds',
    [
      'A beatmap can bring its own hitsound samples, in its folder. With this on, the skin’s hitsounds (or the default ones) play instead, as with the same switch in osu!. When and which sounds play stays the beatmap’s: its whistles, finishes and claps, its sample sets and volumes.',
      'A new project’s game sound clip takes this choice and keeps its own after that.',
      'The storyboard’s sounds are not hitsounds and still play from the beatmap’s folder; turn their clip’s volume down or mute its track instead.',
    ],
    ['beatmap', 'hitsounds', 'samples', 'sounds', 'skin', 'custom', 'storyboard'],
  ),
  topic(
    'settings-encoder',
    'Built-in encoder or FFmpeg',
    [
      'Built-in uses the encoder inside the app: nothing to install, H.264 or AV1 video and Opus audio. FFmpeg uses an ffmpeg you installed yourself: hardware encoders (NVIDIA NVENC, Intel QSV, AMD AMF) and AAC audio, which some video editors prefer.',
      'Hardware acceleration (Built-in only): Auto lets the encoder use your graphics card, which is fastest, and if the card’s encoder stops responding the export starts over from the first frame with software encoding. Software only always encodes on the processor, which is slower but does not depend on the graphics driver.',
      'Both write MP4 files that YouTube accepts.',
    ],
    [
      'encoder',
      'webcodecs',
      'ffmpeg',
      'h264',
      'av1',
      'opus',
      'hardware',
      'software',
      'gpu',
      'stuck',
    ],
  ),
  topic(
    'settings-ffmpeg',
    'FFmpeg and its encoders',
    [
      'The app looks for ffmpeg on the PATH and in the usual install places (winget, scoop, Chocolatey, C:\\ffmpeg, /usr/bin). “Browse…” chooses the file yourself; the app then uses only that one.',
      'If none is found, install one: download a build from ffmpeg.org/download.html, or on Windows run winget install Gyan.FFmpeg (or scoop install ffmpeg, or choco install ffmpeg), or on Linux install your distribution’s ffmpeg package. Then choose “Search again”: the app looks the first time it needs ffmpeg and keeps the answer, so a program installed while it runs is found only that way. “Browse…” picks the file when it is somewhere else.',
      '“Test encoders” tries each hardware encoder with a one-frame video, which shows which of them work with your graphics card and driver. Only encoders that work (or have not been tested) can be chosen.',
    ],
    ['ffmpeg', 'path', 'nvenc', 'qsv', 'amf', 'x264', 'hardware', 'gpu', 'test'],
  ),
  topic(
    'settings-resolution',
    'Resolution and frame rate',
    [
      'The size and frame rate of new videos. 1080p at 60 fps suits most uploads; higher frame rates take longer to render.',
      'The export dialog can still change them for one video.',
    ],
    ['resolution', '720p', '1080p', '1440p', '4k', 'fps', 'frame rate'],
  ),
  topic(
    'settings-quality',
    'Quality',
    [
      'Sets the video bitrate: Draft about 8, Balanced 16, High 28 and Archive 80 Mbit/s at 1080p and 60 fps, scaled for other sizes and frame rates. High is a good choice for YouTube.',
    ],
    ['quality', 'bitrate', 'draft', 'balanced', 'high', 'archive', 'size'],
  ),
  topic(
    'settings-motion-blur',
    'Motion blur',
    [
      'Draws several frames for each frame of the video and blends them, for smooth cursor trails and movement.',
      'Rendering takes about as many times longer as frames are blended: 8 frames at 60 fps draw 480 frames for each second of video. The time shown is a rough estimate.',
    ],
    ['motion blur', 'blend', 'frames', 'smooth', 'render time'],
  ),
  topic(
    'settings-audio-codec',
    'Audio codec',
    [
      'The built-in encoder always writes Opus at 192 kbit/s. With FFmpeg the audio is AAC, at 192, 256 or 320 kbit/s.',
    ],
    ['audio', 'codec', 'opus', 'aac', 'bitrate'],
  ),
  topic(
    'settings-intro-music',
    'Music under the intro cards',
    [
      'What a new project plays under its player card and beatmap card: nothing (the default), or the beatmap’s song from its preview point, carried on from one card to the next.',
      'This is what a new project starts with. In any project the song is a clip of its own: add it, or take it out, from Media › Project in the studio.',
    ],
    ['music', 'song', 'preview', 'intro', 'cards'],
  ),
  topic(
    'settings-loudness',
    'Loudness normalisation',
    [
      'Measures the finished video and changes its volume to -14 LUFS, the loudness YouTube plays at, so that your videos are neither much louder nor quieter than others.',
      'This is what a new project starts with: a project keeps its own setting in its master bus, which the export dialog shows. Changing it here does not touch the projects you have.',
      'Only the volume changes: the peaks stay below -1 dBFS, so a very dynamic song may end up a little quieter than -14 LUFS.',
    ],
    ['loudness', 'lufs', 'normalise', 'normalize', 'volume'],
  ),
  topic(
    'settings-output-folder',
    'Output folder',
    [
      'Where videos are written; by default a folder “osu-replay-director” in your Videos folder. A file that already exists is never overwritten: “(2)” is added to the name.',
    ],
    ['output', 'folder', 'videos', 'save', 'path'],
  ),
  topic(
    'settings-file-name',
    'File name template',
    [
      'Names new videos. Tokens in braces are filled in for each video: {player}, {artist}, {title}, {diff} (the difficulty), {mods}, {acc} (accuracy), {pp} and {date}. Click a token to insert it.',
      'Characters that file names cannot hold are removed and very long names are shortened; the example under the box shows the result. A token that is misspelt stays as written.',
    ],
    ['file name', 'filename', 'template', 'token', 'player', 'title', 'mods'],
  ),
  topic(
    'settings-youtube-files',
    'YouTube files',
    [YOUTUBE_FILES_HELP],
    ['youtube', 'thumbnail', 'title', 'description', 'text file', 'png', 'export'],
  ),
  topic(
    'settings-taskbar-progress',
    'Taskbar progress',
    [
      'The app’s button on the taskbar fills as the export queue goes on: yellow while the queue is paused, red when an export failed.',
    ],
    ['taskbar', 'progress', 'export', 'queue', 'paused', 'failed'],
  ),
  topic(
    'settings-flash-when-finished',
    'Flash when finished',
    [
      'The taskbar button flashes when the queue is finished or an export failed. Only while another window is in front, and without a sound.',
    ],
    ['flash', 'taskbar', 'finished', 'failed', 'export', 'queue'],
  ),
  topic(
    'settings-keep-awake',
    'Keep the computer awake',
    [
      'The computer does not go to sleep while a video is being exported. The screen can still turn off. When the queue is paused, the video that is being exported is finished first.',
    ],
    ['sleep', 'awake', 'screen', 'export', 'queue'],
  ),
  topic(
    'settings-studio-memory',
    'Media memory limit',
    [
      'The most memory the studio and the playback screen keep of what they have decoded: video frames, the video decoders themselves, the sound of the video files on the timeline, and the parts of those files it has read. Keeping them is what lets playing and moving around the timeline go on without decoding the same thing again.',
      'When the limit is full, what has gone unused longest or is farthest from the playhead is let go of first, never the picture on show, the sound being played or a video decoder used in the last few seconds. A lower limit uses less memory, and jumping back to a place you left decodes it again, which takes a moment. A higher one keeps more of a long project ready. The change applies at once, with no restart.',
      'The app’s other memory (the beatmap, the skin, the interface) is not counted in it, so the studio uses more than the limit in all.',
    ],
    ['memory', 'ram', 'cache', 'studio', 'preview', 'video', 'frames', 'limit', 'decoded'],
  ),
  topic(
    'settings-library-pictures',
    'Library picture cache',
    [
      'The most memory the library keeps of the pictures it has decoded: the thumbnails of the song list and the covers of the Top plays lines. Keeping them is what lets the list scroll back to a place you left without decoding its pictures again.',
      'A picture costs the pixels it shows, so the same limit holds many small row thumbnails or fewer large cards (at scale 1, a row thumbnail takes about 37 KB, a grid card about 230 KB and a banner about 0.2 MB; a screen of higher density takes proportionally more). When the limit is full, the picture that has gone unused longest is let go of first. A lower limit uses less memory, and a picture let go of is decoded again when you come back to it. The change applies at once, with no restart.',
    ],
    [
      'memory',
      'ram',
      'cache',
      'thumbnails',
      'pictures',
      'covers',
      'library',
      'list',
      'scroll',
      'decoded',
    ],
  ),
  topic(
    'settings-preview-rate',
    'Preview frame rate',
    [
      'How many frames per second the studio’s preview and the playback screen draw while a video or a replay plays. 60 fps is the default on every display.',
      'Match the export draws at the frame rate of the export settings (the playback screen has none, and takes 60). Match display draws as many frames as the display shows, up to 240 Hz: smoother on 120, 144 or 240 Hz displays, and two to four times the drawing work; it is measured again when the window moves to another display. 30 fps halves the work for computers that cannot keep up. When the preview cannot keep up, the monitor says so and skips frames to stay with the sound.',
      'The exported video always has the frame rate set in its export settings.',
    ],
    [
      'preview',
      'frame rate',
      'fps',
      'smooth',
      'refresh',
      'display',
      'hz',
      'player',
      'playback',
      'screen',
      'studio',
    ],
  ),
  topic(
    'settings-ffmpeg-frames',
    'Frames in flight to ffmpeg',
    [
      'With the ffmpeg encoder, each frame is drawn, read back from the graphics card and handed to ffmpeg. This is how many frames may be on that way at once. Each takes a buffer of its own, about 3 MB at 1080p and 12 MB at 4K.',
      'The encoder is usually the slowest part, so more frames in flight rarely make an export faster: fewer save a little memory, and more may help a fast hardware encoder that seems to wait for frames. ffmpeg gets the same frames in the same order at any number; only the time and the memory differ.',
    ],
    ['ffmpeg', 'export', 'speed', 'frames', 'buffer', 'queue', 'pipeline', 'memory'],
  ),
  topic(
    'settings-ffmpeg-threads',
    'ffmpeg threads',
    [
      'With the ffmpeg encoder, this is how many threads ffmpeg encodes with. Automatic lets ffmpeg decide, which on a computer with many cores means many threads, and most of ffmpeg’s own memory goes with them.',
      'Fewer threads use less memory and encode slower: with x264 at 1080p, 60 fps, on a computer with 20 threads, 8 threads used about half the memory of Automatic and took slightly longer, and 2 threads about 40% of the memory and twice as long. The video is the same quality at any number. Hardware encoders do their work on the graphics card and may ignore it.',
    ],
    ['ffmpeg', 'export', 'speed', 'threads', 'cpu', 'cores', 'memory', 'encoder'],
  ),
  topic(
    'settings-shortcuts',
    'Changing shortcut keys',
    [
      'Click a key in the list, then press the new key (Shift may be held). Esc cancels. Keys with Ctrl, Alt or Meta stay the system’s, and Esc always closes or goes back, so they cannot be chosen.',
      'If the key already does something on the same screen, you can swap the two keys, or keep the key for both; then only the first action in the list reacts, and the conflict stays marked until it is resolved.',
      'Only shortcuts of a single key can be changed. “Reset” gives one its default back; “Reset all” every one.',
    ],
    ['keyboard', 'shortcut', 'hotkey', 'rebind', 'conflict', 'swap', 'reset'],
  ),
  topic(
    'settings-privacy',
    'Privacy',
    [
      'The app has no telemetry, analytics or crash reporting. Replays, beatmaps, skins and videos stay on this computer; nothing is uploaded.',
      'The only connection it makes is to the osu! website (osu.ppy.sh and its image hosts a.ppy.sh and assets.ppy.sh), and only after you set up the osu! API. The osu! folders are only ever read.',
    ],
    ['privacy', 'telemetry', 'network', 'upload', 'data', 'tracking'],
  ),
];
