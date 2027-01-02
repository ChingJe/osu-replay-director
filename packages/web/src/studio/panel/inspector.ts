/**
 * The studio's inspector: what is selected and how to change it. A clip of the time line is the
 * only thing with a panel of its own: whether it plays, where it lies, what is its own (a card's
 * length and style, a play's range, an element clip's style, options and file), its transform
 * and keyframes. Every change is one step of the studio's history.
 */

import { watchNarrow } from '../../ui/narrow-panel.ts';
import { framedSitesVersion } from '../../render/pack/framed-sites.ts';
import type {
  AddedRow,
  BoardQuery,
  BoardRowEntry,
  LayoutRect,
  LeaderboardOrder,
  SceneData,
} from '@ord/core';
import { clipPlaces, lookKey, isWholeLink, shapeOf } from '@ord/core/edit';
import type { ElementClip, PlayNumber, PlaysFacts, PlayfieldSeed, SceneClip } from '@ord/core/edit';
import { assetsVersion } from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import { keepingOpenMenu } from '../../ui/dropdown.ts';
import { linksOf } from '../../project/style-links.ts';
import { currentStyles, installedPacks } from '../../render/pack/installed-packs.ts';
import { notDrawnAt } from '../../render/pack/undrawn.ts';
import type { Undrawn } from '../../render/pack/undrawn.ts';
import type { StyleFolds } from '../style/style-fold.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { isScrubbing } from '../../ui/number-scrub.ts';
import type { WebsiteStatus } from '../../project/website-status.ts';
import type { ChangeableOpponent } from '../control/other-play.ts';
import type { WebsiteKeep } from '../control/website-keep.ts';
import { HeldLines, websiteLine } from '../../ui/website-line.ts';
import { holdWhilePressed } from '../../ui/press-hold.ts';
import { keepingFocus } from '../../ui/keep-focus.ts';
import { keepingInvalid } from '../../ui/keep-invalid.ts';
import type { PressHold } from '../../ui/press-hold.ts';
import type { KeyController } from '../timeline/key-controller.ts';
import { elementClipOf } from '../timeline/key-model.ts';
import { clipPanel } from './clip-panel.ts';
import { clipsShowingPlace, placeHints } from './player-data.ts';
import type { PanelContext, PlayName, RowPictures } from './context.ts';
import type { ScenesLoad } from '../preview/scene-asks.ts';
import { ROWS_HOST, drawRows, listedBoardKey } from './board-rows.ts';
import type { RowSelection } from './row-selection.ts';
import { drawnRows } from '../../render/pack/board-row-sites.ts';
import { ShownYear } from './month-grid.ts';
import { ModsDraft } from './mods-draft.ts';
import { RowsListCache, keptScroll } from './rows-list-cache.ts';
import { keepTyping } from './keep-typing.ts';
import { projectPanel } from './project-panel.ts';
import { gapPanel, multiPanel, trackPanel } from './selection-panels.ts';
import { transitionPanel } from './transition-panel.ts';

export interface InspectorConfig {
  readonly state: StudioState;
  /** What the settings give a new video's playfield clips (the Skin & gameplay reset goes back to it). */
  seed(): Readonly<PlayfieldSeed>;
  facts(): PlaysFacts;
  frameMs(): number;
  /** How pictures are chosen for the elements the user adds. */
  readonly files: FileChooser;
  /** What the style picker has folded. */
  readonly styleFolds: StyleFolds;
  /** The acronyms of the replay's mods. */
  replayMods(): readonly string[];
  /** The mods the play's Mods element draws (see `drawnMods`). */
  drawnMods(): readonly string[];
  playNames(): readonly PlayName[];
  readonly opponent: ChangeableOpponent | null;
  /** Every row of the board `query` names (listed or left off), best first; null while it is not known. */
  boardRows(query: Readonly<BoardQuery>, play: PlayNumber): readonly BoardRowEntry[] | null;
  /** The order the board `query` names is in fact ranked by; null while it is not known. */
  boardOrder(query: Readonly<BoardQuery>, play: PlayNumber): LeaderboardOrder | null;
  /** The place the play has where it ends on the board `query` names (see `PanelContext.playEndPlace`). */
  playEndPlace(query: Readonly<BoardQuery>, play: PlayNumber): number | null;
  /** Makes the row a leaderboard's plus button adds (see `PanelContext.newRow`); null while the play is not known. */
  newRow(play: PlayNumber): ((id: string) => AddedRow) | null;
  /** Changes whenever what the boards are made of changes (an answer arrived). */
  boardsVersion(): number;
  /** The rows selected in the Rows list, shared with the monitor. */
  readonly rowSelection: RowSelection;
  /** Where the pictures of a leaderboard's rows are. */
  rowPictures(): RowPictures;
  /** The boxes the elements are drawn in now (see `PlanInput.resolvedRects`). */
  boxes(): ReadonlyMap<string, LayoutRect>;
  /** The play's scene data, once the preview has it. */
  sceneData(): SceneData | null;
  secondSceneData(): SceneData | null;
  /** The play's scene data ranked among the board `query` names. */
  sceneDataFor(query: Readonly<BoardQuery>): SceneData | null;
  wantScenes(): void;
  scenesLoad(): ScenesLoad;
  /** What the preview could not draw of a clip (`UndrawnLog.of`). */
  undrawnOf(clip: Readonly<ElementClip | SceneClip>): Undrawn | undefined;
  /** The playhead, video ms. */
  playhead(): number;
  /** Moves the playhead to video time `ms`. */
  seek(ms: number): void;
  /** Starts playing from the playhead (nothing when it plays). */
  play(): void;
  /** The timeline's keyframe controls (the curve editor lives in the panel). */
  keys(): KeyController;
  /** Brings the timeline's row of the track or group `id` into view. */
  reveal(id: string): void;
  /** Reads the library's files again and draws what shows them. */
  refreshFiles(): void;
  /** Shows the Mixer tab of the timeline panel. */
  openMixer(): void;
  readonly website: WebsiteStatus;
  readonly keeper: WebsiteKeep;
}

/** Whether the lists `a` and `b` hold the same things (compared with `===`). */
function same(a: readonly unknown[] | null, b: readonly unknown[]): boolean {
  return a !== null && a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * What the panel was drawn for, as a test reads it from the page: the ids of the selected clips,
 * or the kind of the other things selected.
 */
function shownKey(selected: StudioState['selected']): string {
  if (selected.transition !== null) return 'transition';
  if (selected.gap !== null) return 'gap';
  if (selected.clips.length > 0) return selected.clips.join(',');
  if (selected.tracks.length > 0) return 'tracks';
  return 'project';
}

/** What the panel shows that is not in the project: where it is scrolled and which rows are picked. */
export interface InspectorView {
  readonly top: number;
  /** Where the Rows list is scrolled to. */
  readonly rows: number;
  readonly picked: ReturnType<RowSelection['snapshot']>;
}

export class Inspector {
  readonly element: HTMLElement;
  private readonly body: HTMLElement;
  private readonly config: InspectorConfig;
  /** What the panel was last drawn for. */
  private shown: readonly unknown[] | null = null;
  /** Holds the drawing back while a button of the panel is pressed. */
  private readonly press: PressHold;

  constructor(config: InspectorConfig) {
    this.config = config;
    this.body = el('div', { class: 'studio-panel__body', attrs: { 'data-studio': 'inspector' } });
    this.element = el('section', { class: 'studio-panel studio-insp' }, [
      el('div', { class: 'studio-panel__head' }, [
        el('span', { class: 'studio-panel__title', text: 'Inspector' }),
      ]),
      this.body,
    ]);
    watchNarrow(this.element);
    this.press = holdWhilePressed(this.body, () => this.update());
    // What arrived while a field was typed in is drawn when it is left. In a task of its own: at
    // `focusout` the focus has not reached the field or button it goes to.
    this.body.addEventListener('focusout', () => setTimeout(() => this.update()));
    // A row picked on the monitor or in the list: the panel shows its fields.
    config.rowSelection.subscribe(() => this.update());
  }

  /**
   * Marks the panel as showing an older state than the studio's: the studio draws its panels on
   * the next frame after a change, and until then the fields on the page are the previous ones.
   * Nothing in the studio reads this; it lets a test wait for the frame that draws the panel.
   */
  setStale(stale: boolean): void {
    if (stale) this.body.dataset.stale = '';
    else delete this.body.dataset.stale;
  }

  /** How far the panel and its Rows list are scrolled. */
  captureView(): InspectorView {
    return {
      top: this.body.scrollTop,
      rows: this.body.querySelector('.studio-rows')?.scrollTop ?? 0,
      picked: this.config.rowSelection.snapshot(),
    };
  }

  /** Draws the panel for the selection and scrolls it (and the Rows list) to where `view` was. */
  restoreView(view: InspectorView): void {
    // Rows picked for clips that are no longer the ones selected are not given back.
    if (view.picked.clips.join(',') === this.config.state.selected.clips.join(',')) {
      this.config.rowSelection.restore(view.picked);
    }
    this.update();
    this.body.scrollTop = view.top;
    const list = this.body.querySelector('.studio-rows');
    if (list !== null) list.scrollTop = view.rows;
  }

  /** Draws it again even when what it shows did not change (the files' names became known). */
  redraw(): void {
    this.shown = null;
    // Not held back by an open list: what made it draw again (a skin answered, files arrived)
    // is carried over by `keepingOpenMenu`.
    if (!isScrubbing() && !this.press.held()) this.refresh();
  }

  /** The things the panel is drawn from: it is drawn again when one of them is another. */
  private inputs(): unknown[] {
    const { state } = this.config;
    // The playhead matters where values are read at it: the transform of a clip.
    const valued = state.clip !== null;
    // Where the elements are drawn changes what Position and Size show (a skin loads, a style changes).
    const boxes = this.config.boxes();
    const drawn = valued ? boxes.get(this.drawnKey()) : undefined;
    return [
      state.settled,
      state.selected,
      state.timeline,
      state.project.inOut,
      valued ? Math.round(this.config.playhead() / this.config.frameMs()) : null,
      this.config.keys().selection,
      drawn?.x,
      drawn?.y,
      drawn?.width,
      drawn?.height,
      assetsVersion(),
      installedPacks(),
      // The folders watched for the project: the rows under the picker follow what they hold.
      linksOf(state)?.version ?? 0,
      // The rows selected in the Rows list.
      this.config.rowSelection.rowsFor(state.selected.clips),
      this.monthYear.yearFor(state.selected.clips),
      // The play's scene data, which the best scores of a results card are listed from.
      this.config.sceneData(),
      this.config.secondSceneData(),
      // `sceneData()` stays the same object when only a card's own board changes: without this
      // the Place hint goes stale.
      placeHints(this.placeClips(), shapeOf(state.timeline), this.config).join(),
      // The frames the clips draw their framed pictures in (a view is made or let go of).
      framedSitesVersion(),
      // The project panel's Skip intro.
      state.committed.skipIntro,
      // What new projects start with, which the reset of Skin & gameplay goes back to.
      JSON.stringify(this.config.seed()),
      // The button of a line about the website's data is off while it is asked again.
      this.config.website.retrying,
      this.config.website.unsetScoresFrom,
      // The project panel's Website data.
      state.selected.clips.length === 0 ? this.config.keeper.face : null,
      this.styledClips()
        .map((clip) => this.undrawnLine([clip]) ?? '')
        .join(),
      // A Player section's tips say whether the data is on its way. Last: see `refresh`.
      this.config.scenesLoad(),
    ];
  }

  private styled: {
    readonly of: readonly unknown[];
    readonly clips: readonly (ElementClip | SceneClip)[];
  } | null = null;

  private styledClips(): readonly (ElementClip | SceneClip)[] {
    const { timeline, selected } = this.config.state;
    const of = [timeline, selected];
    if (this.styled === null || !same(this.styled.of, of)) {
      const places = clipPlaces(timeline);
      const clips = selected.clips.flatMap((id) => {
        const clip = places.get(id)?.clip;
        return clip?.kind === 'element' || clip?.kind === 'scene' ? [clip] : [];
      });
      this.styled = { of, clips };
    }
    return this.styled.clips;
  }

  private placed: {
    readonly of: readonly unknown[];
    readonly clips: readonly (ElementClip | SceneClip)[];
  } | null = null;

  private placeClips(): readonly (ElementClip | SceneClip)[] {
    const shape = shapeOf(this.config.state.timeline);
    const of = [this.styledClips(), currentStyles(), shape];
    if (this.placed === null || !same(this.placed.of, of)) {
      this.placed = { of, clips: clipsShowingPlace(this.styledClips(), shape) };
    }
    return this.placed.clips;
  }

  /** The line about the first moment the preview could not draw one of `clips`; null: it drew all. */
  private undrawnLine(clips: readonly (ElementClip | SceneClip)[]): string | null {
    const [first] = clips
      .flatMap((clip) => this.config.undrawnOf(clip) ?? [])
      .sort((a, b) => a.atMs - b.atMs);
    return first === undefined ? null : notDrawnAt(first);
  }

  /** Draws it again for the state as it is (not while one of its fields is being typed in). */
  update(): void {
    // A field being dragged is not drawn over: it would end the drag. A press is held by `press`.
    if (isScrubbing() || this.press.held()) return;
    // The panel is drawn again every few frames as the playhead moves, and the items of a list
    // that is open would be made anew each time: a press on one that a drawing falls in the middle
    // of is lost, because the item it began on is gone when the pointer is let go. Nothing of
    // `shown` changes meanwhile, so the first update after the list closes draws what was missed
    // (a choice closes the list before it is made, so its own drawing follows).
    if (this.body.querySelector('.menu--listbox.is-open') !== null) return;
    this.refresh();
  }

  /** Draws it again when what it is drawn from is other than it was (see `update`). */
  private refresh(): void {
    const shown = this.inputs();
    // A field being typed in keeps its text: nothing is drawn while what it shows is the same,
    // and when it is drawn again for another change (a field committed just before, drawn on
    // the next frame), the field is given back what was typed (see `keepTyping`).
    const active = document.activeElement;
    const typing =
      (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
      this.body.contains(active) &&
      active.type !== 'range'
        ? active
        : null;
    // Not at every answer of the website: a panel drawn again loses the tip the pointer rests for.
    // A line that changes while a field is typed in is drawn once the field is left.
    const outdated = this.lines.outdated(this.config.website.version);
    if (same(this.shown, shown) && !(outdated && typing === null)) {
      this.drawRowsAgain(typing);
      return;
    }
    // Anything else waits until the field is left: `shown` stays what the panel was drawn from.
    if (typing !== null && this.shown !== null && same(this.shown.slice(0, 5), shown.slice(0, 5))) {
      this.drawRowsAgain(typing);
      return;
    }
    this.shown = shown;
    // Its text goes to the field drawn in its place, not to the project: losing the focus because
    // it is taken out of the page is no commit.
    if (typing !== null) typing.dataset.replaced = '';
    keepingFocus(this.body, () => this.draw(typing !== null));
    // A Player section drawn without the play's data asks for it: the panel shows that ask.
    this.shown = [...shown.slice(0, -1), this.config.scenesLoad()];
    if (typing !== null) keepTyping(typing, this.body);
  }

  /** The look key of the selected element clip, `playfield` for another clip. */
  private drawnKey(): string {
    const { state } = this.config;
    const clip = state.clip === null ? undefined : elementClipOf(state.timeline, state.clip);
    return clip === undefined ? 'playfield' : lookKey(clip);
  }

  /** What the timeline's panels read of the studio now. */
  private context(typing = false): PanelContext {
    const { state } = this.config;
    return {
      state,
      seed: this.config.seed(),
      facts: this.config.facts(),
      frameMs: this.config.frameMs(),
      playhead: this.config.playhead(),
      playheadNow: () => this.config.playhead(),
      seek: (ms) => this.config.seek(ms),
      play: () => this.config.play(),
      keys: this.config.keys(),
      files: this.config.files,
      styleFolds: this.config.styleFolds,
      replayMods: this.config.replayMods(),
      drawnMods: this.config.drawnMods(),
      playNames: this.config.playNames(),
      opponent: this.config.opponent,
      boardRows: (query, play) => this.config.boardRows(query, play),
      boardOrder: (query, play) => this.config.boardOrder(query, play),
      playEndPlace: (query, play) => this.config.playEndPlace(query, play),
      newRow: (play) => this.config.newRow(play),
      boardsVersion: this.config.boardsVersion(),
      rowSelection: this.config.rowSelection,
      rowsList: this.rowsList,
      modsDraft: this.modsDraft,
      monthYear: this.monthYear,
      drawnRows: (clip) => drawnRows(lookKey(clip)),
      rowPictures: this.config.rowPictures(),
      boxes: this.config.boxes(),
      sceneData: this.config.sceneData(),
      secondSceneData: this.config.secondSceneData(),
      sceneDataFor: (query) => this.config.sceneDataFor(query),
      wantScenes: () => this.config.wantScenes(),
      scenesLoad: () => this.config.scenesLoad(),
      undrawnLine: (clips) => this.undrawnLine(clips),
      reveal: (id) => this.config.reveal(id),
      refreshFiles: () => this.config.refreshFiles(),
      openMixer: () => this.config.openMixer(),
      websiteLine: (place, needs) => {
        const { website } = this.config;
        const slot = `${place} ${state.selected.clips.join()}`;
        const hint = this.lines.take(slot, () => website.hint(needs()), typing);
        return hint === null ? null : websiteLine(place, hint, website);
      },
      videoSections: () => this.config.website.videoSections(state.timeline),
      unsetScoresFrom: this.config.website.unsetScoresFrom,
      keeper: this.config.keeper,
    };
  }

  /** The lines about the website's data, held still while a field is typed in. */
  private readonly lines = new HeldLines();

  /** The Rows list built last (see `RowsListCache`). */
  private readonly rowsList = new RowsListCache();
  /** The mods picked for the next leaderboard combination (see `ModsDraft`). */
  private readonly modsDraft = new ModsDraft();
  private readonly monthYear = new ShownYear(() => this.update());
  /** The rows that were selected when the panel was last drawn (a change scrolls the list to them). */
  private pickedRows: readonly unknown[] | null = null;

  /** What `boardsVersion` was when the Rows section was last drawn. */
  private rowsVersion = -1;
  /** What the selected leaderboard drew when the Rows section was last drawn (see `drawnRowsKey`). */
  private rowsDrawn: string | null = null;

  /**
   * What the Rows section on the page reads of the board drawn now (see `listedBoardKey`): the
   * board of the first leaderboard it lists, not of the clip selected last.
   */
  private drawnRowsNow(): string | null {
    const host = this.body.querySelector<HTMLElement>(`.${ROWS_HOST}`);
    if (host === null) return null;
    const ids = (host.dataset.clips ?? '').split(',');
    return listedBoardKey(this.config.state.timeline, ids, (clip) => drawnRows(lookKey(clip)));
  }

  /**
   * The scores of a leaderboard arrived, or its board was drawn after the panel was (it is made
   * again after a change of its rows, and the places of the list are the ones it draws): the Rows
   * section is drawn again, and nothing else of the panel (the combination being built in the
   * Data section, say, is kept).
   */
  private drawRowsAgain(typing: HTMLInputElement | HTMLTextAreaElement | null): void {
    const version = this.config.boardsVersion();
    const drawn = this.drawnRowsNow();
    if (version === this.rowsVersion && drawn === this.rowsDrawn) return;
    this.rowsVersion = version;
    this.rowsDrawn = drawn;
    const host = this.body.querySelector<HTMLElement>(`.${ROWS_HOST}`);
    if (host === null) return;
    const { timeline } = this.config.state;
    const clips = (host.dataset.clips ?? '')
      .split(',')
      .map((id) => elementClipOf(timeline, id))
      .filter((clip): clip is ElementClip => clip !== undefined);
    const scrolled = host.querySelector('.studio-rows')?.scrollTop ?? 0;
    // A field of the section being typed in keeps its text and focus, as in a full redraw.
    const held = typing !== null && host.contains(typing) ? typing : null;
    if (held !== null) held.dataset.replaced = '';
    // A list the user has open in a row of the section stays open (see `keepingOpenMenu`).
    const rows = drawRows(this.context(), clips);
    const replace = (): void => keepingOpenMenu(host, () => host.replaceChildren(...rows));
    keepingFocus(host, () => keepingInvalid(this.body, this.fieldsOf(), replace));
    const list = host.querySelector('.studio-rows');
    if (list !== null) list.scrollTop = scrolled;
    if (held !== null) keepTyping(held, this.body);
  }

  /** The selection the panel was drawn for (another one starts the leaderboard builder over). */
  private drawnFor: unknown = null;
  /** The selected things and the rows picked in them: what the fields of the panel are of. */
  private fieldsOf(): string {
    const { selected } = this.config.state;
    return JSON.stringify([shownKey(selected), this.config.rowSelection.rowsFor(selected.clips)]);
  }

  private draw(typing: boolean): void {
    this.lines.start(this.config.website.version);
    const { state } = this.config;
    const selected = state.selected;
    // Picks made for one selection are not given back when it is selected again later (a clip
    // deleted and brought back by an undo, a text clip selected in between).
    if (selected !== this.drawnFor) this.modsDraft.clear();
    this.drawnFor = selected;
    const ctx = this.context(typing);
    let rows: HTMLElement[];
    if (selected.transition !== null) rows = transitionPanel(ctx);
    else if (selected.gap !== null) rows = gapPanel(ctx);
    else if (selected.clips.length === 1 || isWholeLink(state.timeline, selected.clips)) {
      // A clicked link is selected whole; the inspector shows the clip that was clicked (the last).
      rows = clipPanel(ctx, selected.clips[selected.clips.length - 1]!);
    } else if (selected.clips.length > 1) rows = multiPanel(ctx, selected.clips);
    else if (selected.tracks.length > 0) rows = trackPanel(ctx, selected.tracks);
    else rows = projectPanel(ctx);
    // The Rows list keeps where it was scrolled to while it is the list of the same clips; a
    // row that was selected since (from the monitor, say) is scrolled into view.
    this.rowsVersion = this.config.boardsVersion();
    const key = shownKey(state.selected);
    const scrolled = this.body.querySelector('.studio-rows')?.scrollTop ?? 0;
    const before = this.body.dataset.shows;
    // A list the user has open (a select, a menu) stays open when its row is drawn again.
    const replace = (): void =>
      keepingOpenMenu(this.body, () => this.body.replaceChildren(...rows));
    keepingInvalid(this.body, this.fieldsOf(), replace);
    // What the list just put on the page was made from.
    this.rowsDrawn = this.drawnRowsNow();
    this.body.dataset.shows = key;
    const list = this.body.querySelector<HTMLElement>('.studio-rows');
    if (list === null) return;
    list.scrollTop = keptScroll(before, key, scrolled);
    const picked = this.config.rowSelection.rowsFor(state.selected.clips);
    if (picked !== this.pickedRows) {
      this.pickedRows = picked;
      const goTo = this.config.rowSelection.goesTo(state.selected.clips);
      const row = [...list.children].find((line) => (line as HTMLElement).dataset.row === goTo);
      row?.scrollIntoView({ block: 'nearest' });
    }
  }
}
