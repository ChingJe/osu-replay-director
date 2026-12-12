// A project's tracks for the tests of saving and laying layout preset tracks: the default look
// (the skin's HUD and the widgets in folders) with three tracks of the user's over the cards (a
// video and two texts, in an open folder).
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { builtinTracks } from '../src/layout-presets/builtin-tracks.ts';
import { CLIP_FILE, FACTS } from './edit-fixtures.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';

const OVERLAYS = builtinTracks(
  [
    {
      id: 'video',
      type: 'video',
      style: 'plain',
      options: { file: CLIP_FILE.sha256 },
      rect: { x: 1300, y: 700, width: 320, height: 180 },
    },
    { id: 'text', type: 'text', style: 'plain', rect: { x: 100, y: 80, width: 320, height: 180 } },
    { id: 'note', type: 'text', style: 'plain', rect: { x: 700, y: 400, width: 200, height: 100 } },
  ],
  CLASSIC_THEME,
);

/** The default look and the three overlay tracks `video`, `text` and `note` (clips `video-1`...). */
export const PROJECT_TRACKS: Readonly<LayoutPresetTracks> = (() => {
  const tracks = structuredClone(DEFAULT_PRESET_TRACKS) as LayoutPresetTracks;
  tracks.video.push(...(structuredClone(OVERLAYS.video.slice(3)) as LayoutPresetTracks['video']));
  // A video reads nothing of the replay (`builtinTracks` gives every clip the offset 0).
  for (const track of tracks.video) {
    if ('clips' in track)
      for (const clip of track.clips) if (clip.type === 'video') clip.replay = null;
  }
  tracks.groups.push(...OVERLAYS.groups);
  return tracks;
})();

/** The tracks of a project with no element at all: the cards and the playfield only. */
export const BARE_TRACKS: Readonly<LayoutPresetTracks> = builtinTracks([], CLASSIC_THEME);

/** The rules at their defaults, changed by `change`. */
export function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const copy = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(copy);
  return copy;
}

/** A new time line on `tracks` for the play of `play` (the sample play by default). */
export function projectOf(
  tracks: Readonly<LayoutPresetTracks> = PROJECT_TRACKS,
  options: { facts?: PlayFacts | undefined; rules?: TimelineRules | undefined } = {},
): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: options.rules ?? rules(),
    tracks,
    facts: options.facts ?? FACTS,
  });
}
