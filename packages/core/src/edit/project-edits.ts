/**
 * The edits that are not made on a clip (see `clip-properties.ts`), each with the reason it may
 * stay on the project, or marked as a violation of the rule that every clip keeps its own settings.
 */

/** Where a person makes an edit that is not made on a clip. */
export type ProjectSurface =
  | 'project panel'
  | 'track panel'
  | 'transition panel'
  | 'mixer'
  | 'thumbnail'
  | 'top bar'
  | 'play screen'
  | 'settings'
  | 'clip panel'
  | 'layout presets';

/**
 * Why an edit may stay on the project: the replay's source, the output's canvas, the master bus, a
 * switch of a track (it holds clips, it draws nothing), the project's text and lists, the
 * transition on its own cut, or the thumbnail's own layers.
 */
export type ProjectEditCategory =
  | 'replay source'
  | 'canvas and output'
  | 'master bus'
  | 'track container'
  | 'transition of its own cut'
  | 'link between its own clips'
  | 'thumbnail layers'
  | 'youtube text'
  | 'layout preset';

/** An edit that is not made on a clip. */
export interface ProjectEdit {
  /** The `data-prop` of its row when the inspector has one. */
  readonly id: string;
  readonly surface: ProjectSurface;
  /** Why it may be on the project, or `violation`: a setting that every clip shares. */
  readonly category: ProjectEditCategory | 'violation';
  /** What it changes, for a failure message. */
  readonly what: string;
}

export const PROJECT_EDITS: readonly ProjectEdit[] = [
  {
    id: 'project:skin',
    surface: 'project panel',
    category: 'violation',
    what: 'the skin of every playfield',
  },
  {
    id: 'project:cursorSize',
    surface: 'project panel',
    category: 'violation',
    what: 'the cursor size of every playfield',
  },
  {
    id: 'project:automaticCursorSize',
    surface: 'project panel',
    category: 'violation',
    what: 'whether the cursor follows the circle size, in every playfield',
  },
  {
    id: 'project:hideHit300',
    surface: 'project panel',
    category: 'violation',
    what: 'whether 300s are drawn, in every playfield',
  },
  {
    id: 'project:skipIntro',
    surface: 'project panel',
    category: 'replay source',
    what: 'where the replay starts',
  },
  {
    id: 'project:ignoreBeatmapSkin',
    surface: 'project panel',
    category: 'violation',
    what: 'the beatmap skin, in every playfield',
  },
  {
    id: 'project:ignoreBeatmapColours',
    surface: 'project panel',
    category: 'violation',
    what: 'the beatmap colours, in every playfield',
  },
  {
    id: 'project:ignoreBeatmapHitsounds',
    surface: 'project panel',
    category: 'violation',
    what: 'the hit sounds of every game sound clip',
  },
  {
    id: 'link:fadesLinked',
    surface: 'clip panel',
    category: 'link between its own clips',
    what: 'whether the fades of the clips of a link follow each other',
  },
  {
    id: 'track:name',
    surface: 'track panel',
    category: 'track container',
    what: 'the name of a track',
  },
  {
    id: 'track:locked',
    surface: 'track panel',
    category: 'track container',
    what: 'whether a track can be edited',
  },
  {
    id: 'track:disabled',
    surface: 'track panel',
    category: 'track container',
    what: 'whether a track is drawn',
  },
  {
    id: 'track:muted',
    surface: 'track panel',
    category: 'track container',
    what: 'whether a track is heard',
  },
  {
    id: 'track:volume',
    surface: 'track panel',
    category: 'track container',
    what: 'the fader of a track',
  },
  {
    id: 'transition:kind',
    surface: 'transition panel',
    category: 'transition of its own cut',
    what: 'the kind of one transition',
  },
  {
    id: 'transition:duration',
    surface: 'transition panel',
    category: 'transition of its own cut',
    what: 'the length of one transition',
  },
  {
    id: 'transition:align',
    surface: 'transition panel',
    category: 'transition of its own cut',
    what: 'where one transition lies on its cut',
  },
  {
    id: 'mixer:master',
    surface: 'mixer',
    category: 'master bus',
    what: 'the volume and the loudness of the whole mix',
  },
  {
    id: 'mixer:stems',
    surface: 'mixer',
    category: 'violation',
    what: 'the levels of the game sound, kept on the track',
  },
  {
    id: 'thumbnail:accent',
    surface: 'thumbnail',
    category: 'violation',
    what: 'the accent of the component theme, kept by the project',
  },
  {
    id: 'thumbnail:layers',
    surface: 'thumbnail',
    category: 'thumbnail layers',
    what: "the thumbnail's own style and layers",
  },
  {
    id: 'thumbnail:youtube',
    surface: 'thumbnail',
    category: 'youtube text',
    what: 'the YouTube title and description',
  },
  {
    id: 'topbar:skin',
    surface: 'top bar',
    category: 'violation',
    what: 'the skin of every playfield',
  },
  {
    id: 'play:autoMods',
    surface: 'play screen',
    category: 'violation',
    what: 'the mods Auto plays with, kept in the settings',
  },
  {
    id: 'play:autoCursor',
    surface: 'play screen',
    category: 'violation',
    what: 'the cursor Auto plays with, kept in the settings',
  },
  {
    id: 'settings:exportAccent',
    surface: 'settings',
    category: 'violation',
    what: 'the accent of the classic theme of every project that has no theme of its own',
  },
  {
    id: 'layoutPreset:apply',
    surface: 'layout presets',
    category: 'layout preset',
    what: 'copies a layout preset over the clips it names',
  },
];
