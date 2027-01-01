/**
 * What the property panel's parts read of the studio when they are drawn: the project, the play,
 * the playhead, the timeline's keyframe controls and the library's files. Made again for every
 * drawing, so that the parts read plain values.
 */

import type {
  AddedRow,
  BoardQuery,
  BoardRowEntry,
  LayoutRect,
  LeaderboardOrder,
  PlayPlayer,
  SceneData,
  UnsetScoresFrom,
} from '@ord/core';
import type { ElementClip, PlayNumber, PlaysFacts, PlayfieldSeed, SceneClip } from '@ord/core/edit';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { StyleFolds } from '../style/style-fold.ts';
import type { RowSelection } from './row-selection.ts';
import type { ShownYear } from './month-grid.ts';
import type { ModsDraft } from './mods-draft.ts';
import type { RowsListCache } from './rows-list-cache.ts';
import type { DrawnRow } from '../../render/pack/board-row-sites.ts';
import type { KeyController } from '../timeline/key-controller.ts';
import type { ChangeableOpponent } from '../control/other-play.ts';
import type { WebsiteKeep } from '../control/website-keep.ts';
import type { SectionNeeds } from '../../project/website-hint.ts';
import type { ScenesLoad } from '../preview/scene-asks.ts';
import type { WebsiteLineOf } from '../../ui/website-line.ts';

/** A play as the panels name it (`replayNames`). */
export interface PlayName {
  readonly play: PlayNumber;
  readonly name: string;
}

export interface PanelContext {
  /** What the settings give a new video's playfield clips (the Skin & gameplay reset goes back to it). */
  readonly seed: Readonly<PlayfieldSeed>;
  readonly state: StudioState;
  readonly facts: PlaysFacts;
  /** The project's frame length, ms. */
  readonly frameMs: number;
  /** The playhead as it was when the panel was drawn, video ms (what its values are read at). */
  readonly playhead: number;
  /** The playhead now: what a click or an edit acts at (the panel is not drawn again for every move). */
  playheadNow(): number;
  /** Moves the playhead to video time `ms`. */
  seek(ms: number): void;
  /** Starts playing from the playhead (nothing when it plays). */
  play(): void;
  /** The timeline's keyframe controls: the keyframe selected and its curve editor. */
  readonly keys: KeyController;
  /** How files of the library are chosen and shown. */
  readonly files: FileChooser;
  /** What the style picker has folded. */
  readonly styleFolds: StyleFolds;
  /** The boxes the elements are drawn in now, by look key (the playfield's under `playfield`), reference pixels. */
  readonly boxes: ReadonlyMap<string, LayoutRect>;
  /** The play's scene data, once the preview has it; null before (the cards' tiles show a made-up play then). */
  readonly sceneData: SceneData | null;
  /** The second play's, in a video of two. */
  readonly secondSceneData: SceneData | null;
  /** The play's scene data ranked among the board `query` names (what a card with that Data draws); null before. */
  sceneDataFor(query: Readonly<BoardQuery>): SceneData | null;
  /** Called while drawing; asks nothing once the data is there or an ask failed. */
  wantScenes(): void;
  scenesLoad(): ScenesLoad;
  /** The Style section's line when the preview could not draw one of `clips`; null when it did. */
  undrawnLine(clips: readonly (ElementClip | SceneClip)[]): string | null;
  /** Every row of the board of `play` that `query` names (listed or left off), best first; null while it is not known. */
  boardRows(query: Readonly<BoardQuery>, play: PlayNumber): readonly BoardRowEntry[] | null;
  /**
   * The order the board `query` names is in fact ranked by (not always the one asked for: scores
   * without pp are ranked by score); null while the board is not known.
   */
  boardOrder(query: Readonly<BoardQuery>, play: PlayNumber): LeaderboardOrder | null;
  /**
   * The place the play has where it ends on the board `query` names, 1 for the first (what the
   * plus button says of a row it added); null while it is not known.
   */
  playEndPlace(query: Readonly<BoardQuery>, play: PlayNumber): number | null;
  /**
   * Makes the row the plus button of a leaderboard of `play` adds, named `id` inside the
   * leaderboard: one that starts with the values the play ends on. Null while they are not known.
   */
  newRow(play: PlayNumber): ((id: string) => AddedRow) | null;
  /** Changes whenever scores of a leaderboard arrive (what `boardRows` lists is another). */
  readonly boardsVersion: number;
  /** The rows selected in the Rows list. */
  readonly rowSelection: RowSelection;
  /** The list built last for the Rows section (kept while what it shows is the same). */
  readonly rowsList: RowsListCache;
  /** The mods picked for the next leaderboard combination (kept while the panel is drawn again). */
  readonly modsDraft: ModsDraft;
  /** The year the plays-per-month grid shows. */
  readonly monthYear: ShownYear;
  /** The rows the leaderboard clip draws now, with their places (see `drawnRows`); null when it draws none. */
  drawnRows(clip: Readonly<ElementClip>): readonly DrawnRow[] | null;
  /** How the rows' pictures are found. */
  readonly rowPictures: RowPictures;
  /** The acronyms of the replay's mods (a leaderboard's "Same as replay"). */
  readonly replayMods: readonly string[];
  /** The acronyms of the mods the play's Mods element draws (Classic is left out of a stable play). */
  readonly drawnMods: readonly string[];
  /** The replays of the video in the order of their numbers; none for Auto. */
  readonly playNames: readonly PlayName[];
  readonly opponent: ChangeableOpponent | null;
  /** Brings the timeline's row of the track or group `id` into view (a member listed in the panel). */
  reveal(id: string): void;
  /** Shows the Mixer tab of the timeline panel. */
  openMixer(): void;
  readonly websiteLine: WebsiteLineOf;
  /** What the video draws of the osu! website, by the play it is of. */
  videoSections(): SectionNeeds[];
  /** What a leaderboard nobody chose a source for lists. */
  readonly unsetScoresFrom: UnsetScoresFrom;
  /** `Keep as it is` and `Update now` of the project's website data. */
  readonly keeper: WebsiteKeep;
  /** The library's files were read again or changed: reads them and draws what shows them. */
  refreshFiles(): void;
}

/** Where the pictures of a leaderboard's rows are (the website's, by the player's id). */
export interface RowPictures {
  /** Another one whenever the pictures known change. */
  readonly key: unknown;
  readonly play: PlayPlayer;
  /** The address of the website's picture of the player `userId`; null when there is none. */
  avatarUrl(userId: number | null): string | null;
}
