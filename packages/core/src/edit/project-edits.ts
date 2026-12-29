/**
 * The edits that are not made on a clip (see `clip-properties.ts`), each with the reason it may
 * stay on the project, or marked as a violation of the rule that every clip keeps its own settings.
 */

/** Where a person makes an edit that is not made on a clip. */
export type ProjectSurface =
  | 'project panel'
  /** The project panel's `Replays`, which only a video of two plays has. */
  | 'replays'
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
 * Why an edit may stay on the project: clips share what it changes (the replay's source, the
 * website's data, the output, the master bus), it holds clips and draws nothing (a track), it is of
 * one thing that is no clip (a transition, the thumbnail, the project's text), or it is written to
 * clips once, each of which keeps its own copy (a start value, a preset, the skin of a play).
 */
export type ProjectEditCategory =
  | 'replay source'
  | 'website data'
  | 'canvas and output'
  | 'master bus'
  | 'track container'
  | 'transition of its own cut'
  | 'link between its own clips'
  | 'thumbnail layers'
  | 'youtube text'
  | 'seed of new clips'
  | 'layout preset'
  | 'clips of a play';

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
    id: 'project:skipIntro',
    surface: 'project panel',
    category: 'replay source',
    what: 'where the replay starts',
  },
  {
    id: 'project:keepWebsite',
    surface: 'project panel',
    category: 'website data',
    what: "whether the project keeps the website's data of its play",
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
    id: 'play:autoMods',
    surface: 'play screen',
    category: 'replay source',
    what: 'the mods Auto plays with, kept in the project (the settings only start a new project)',
  },
  {
    id: 'play:autoCursor',
    surface: 'play screen',
    category: 'replay source',
    what: 'the cursor Auto plays with, kept in the project (the settings only start a new project)',
  },
  {
    id: 'settings:auto',
    surface: 'settings',
    category: 'seed of new clips',
    what: 'the mods and the cursor a new Auto project starts with (existing projects keep their own)',
  },
  {
    id: 'settings:skin',
    surface: 'settings',
    category: 'seed of new clips',
    what: 'the skin and gameplay look new videos start with (existing playfield clips keep their own)',
  },
  {
    id: 'settings:exportAccent',
    surface: 'settings',
    category: 'seed of new clips',
    what: 'the accent a new video’s classic theme starts with (existing clips keep their own)',
  },
  {
    id: 'layoutPreset:apply',
    surface: 'layout presets',
    category: 'layout preset',
    what: 'copies a layout preset over the clips it names',
  },
  ...([1, 2] as const).map((play) => ({
    id: `replays:skin-${play}`,
    surface: 'replays' as const,
    category: 'clips of a play' as const,
    what: `the skin of every clip of play ${play}`,
  })),
  {
    id: 'replays:swap',
    surface: 'replays',
    category: 'clips of a play',
    what: 'the places of the clips of both plays',
  },
];
