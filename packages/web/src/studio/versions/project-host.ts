/**
 * The project of a replay (or difficulty) on the player screen, through reloads of the playback:
 * the version of the play that was asked for, else the one it opens with, else a draft.
 * Its look is known before the playback loads (`ready`); until the project has started it is what
 * new projects start with. Its time line needs the play's facts, so the studio's state
 * (`StudioState`) is made when the playback has loaded (`attach`), and the project is kept as a
 * file of the library from its first change on, or when asked (`keep`). A play only watched
 * leaves no file. Following the file in the library is `FileFollow`'s.
 */

import {
  classicThemeWithAccent,
  freeVersionName,
  defaultVersion,
  savedByNewer,
  versionNames,
} from '@ord/core';
import type {
  BoardQuery,
  CardPlaceJudge,
  FrameShape,
  KeptWebsite,
  ProjectMeta,
  ProjectPlay,
  ReplayPlay,
} from '@ord/core';
import {
  fitTimelineToPlayWithMap,
  newPlayfieldSeed,
  storedPlayfieldSeed,
  storedShapeOf,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type {
  EditContext,
  PlayFacts,
  PlayNames,
  PlaysFacts,
  TimelineEdit,
  TimelineRules,
} from '@ord/core/edit';
import type { ProjectVideo } from '../../playback/video-look.ts';
import { everyBoard, projectBoards } from '../../playback/project-boards.ts';
import type { ProjectBoards } from '../../playback/project-boards.ts';
import { otherPlaysOf, projectLookOf, sameLook } from '../../project/load-look.ts';
import type { LoadLook, OtherPlayWanted, ProjectLook } from '../../project/load-look.ts';
import { startLookOf, startSeedOf } from '../../layout-presets/start-seed.ts';
import type { StartLook, StartLookSource } from '../../layout-presets/start-seed.ts';
import { loadPrefs, playerBackgroundDim } from '../../prefs/prefs-store.ts';
import type { AutoSettings } from '../../prefs/prefs.ts';
import { marksThrough, openProject } from '../../project/project.ts';
import { projectOf } from '../../project/project-of.ts';
import { lookOfNewComparison } from '../../layout-presets/two-plays-look.ts';
import { boxOnStyleChange, sizeKeepsAspect } from '../../render/hud/hud-styles.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { call } from '../../ipc.ts';
import { loadStoredProject, writeStatusOf } from '../../project/project-files.ts';
import { playerNames } from '../../ui/replay-names.ts';
import type { NamedReplay } from '../../ui/replay-names.ts';
import { showToast } from '../../ui/toast.ts';
import type { Beside, OpenedProject, SceneDefaults, StudioProject } from '../../project/project.ts';
import type { TimelineOrigin } from '../../project/project-of.ts';
import type { ProjectFile } from './file-host.ts';
import { OpponentName } from './opponent-name.ts';
import { projectMetaOf } from './project-meta.ts';
import type { PlayDescription } from './project-meta.ts';
import { ProjectWrites } from './project-writes.ts';
import { FileFollow } from './file-follow.ts';
import type { MadeInstead } from './made-instead.ts';
import { VersionOps, becomeDraft } from './version-ops.ts';
import type { FileIdentity } from './version-ops.ts';
import { StyleLinks } from '../../project/style-links.ts';
import { StudioState } from '../../project/studio-state.ts';
import type { EditOutcome } from '../../project/studio-state.ts';

/** What an edit needs of the page: the lengths of the files and the boxes drawn (the rest the host adds). */
export type PageEditContext = Omit<
  EditContext,
  | 'facts'
  | 'frameMs'
  | 'styles'
  | 'boxOnStyleChange'
  | 'keepsAspect'
  | 'fallbackTheme'
  | 'fallbackSkin'
>;

const NOT_OPENED = {
  damaged:
    'The saved project of this play could not be read, so it starts afresh. Its file is left as it is; if it is still syncing, open that version again once it has synced',
  newer:
    'This project was made by a newer version of osu-replay-director; update the app to open it. Its file stays as it is, and a new project was started',
} as const;

const identity = (t: number): number => t;

/** What `attach` found of the project's time line. */
export interface Attached {
  readonly state: StudioState;
  readonly origin: TimelineOrigin;
  readonly instead: MadeInstead | null;
  /** What laying the look's tracks on a new time line could not do as they have it. */
  readonly notes: readonly string[];
  /**
   * Where a video time of the time line shown before is in this one: the identity unless the rate
   * of the play changed (mods applied, or undone or redone), when it keeps the beatmap time.
   */
  readonly videoMap: (t: number) => number;
}

/** A play besides the first, as a load of the playback has it. */
export type AttachedPlay = PlaysFacts['others'][number] & {
  readonly replay: ReplayPlay;
  readonly info: NamedReplay;
};

/** What a load of the playback began from, which `attach` needs to put its play to the right step. */
export interface LoadStart {
  /** The step of the project's history when the load read the project's look (`ProjectHost.step`). */
  readonly step: object | null;
  /** The look the project wants now, read when the load has finished. */
  readonly wanted: () => LoadLook;
}

/** Gives a new project the look of the layout preset it starts from (see `startNewProject`). */
export type Begin = (opened: OpenedProject) => Promise<OpenedProject>;

export class ProjectHost {
  /** The play the project is made for. */
  readonly play: ProjectPlay;
  /** The version asked to be opened; undefined: the play's latest. */
  private readonly requested: string | undefined;
  /** Which file the project is (see `FileIdentity`). */
  private readonly ident: FileIdentity = {
    id: null,
    name: null,
    createdAt: null,
    hasFile: false,
    unusable: null,
    storedAt: null,
  };
  private opened: OpenedProject;
  private readonly begin: Begin;
  private starting: Promise<void> | null = null;
  private current: StudioState | null = null;
  private stopState: (() => void) | null = null;
  /** The skin and gameplay look the play was last attached with. */
  private attachedLook: LoadLook | null = null;
  private context: (() => PageEditContext) | null = null;
  /** The facts of the play the state is fitted to (the latest attached). */
  private facts: PlaysFacts | null = null;
  /** The second play a time line made again has; absent: the project has one play. */
  private again: Beside | undefined;
  /** The replays of the other plays loaded so far, by their hash. */
  private readonly replays = new Map<string, NamedReplay>();
  /**
   * The last time line of the project that was cut for the play loaded (its rate is the play's):
   * what the In and Out marks were set on, so that an undo or a redo to another rate can take
   * them through the fit of it.
   */
  private shown: EditTimeline | null = null;
  private readonly rules: () => Readonly<TimelineRules>;
  private readonly frameLength: () => number;
  private readonly scenes: SceneDefaults;
  private readonly describe: () => PlayDescription;
  /**
   * What a new project starts with now: what the project is reported with until it has started,
   * and the seed of a clip put on a video that has none.
   */
  private readonly newStart: StartLookSource;
  /** Whether {@link opened} is the project as it started (`begin`), not the one made before. */
  private begun = false;
  private readonly listeners = new Set<() => void>();
  private readonly startedOver = new Set<() => void>();
  /** The style folders watched for this project: what they show is what the project is drawn in. */
  readonly links = new StyleLinks(
    () => this.ident.id,
    undefined,
    (message) => showToast(message, 'error'),
  );
  /** What the studio's header knows of the project's file. */
  readonly file: ProjectFile = {
    id: () => this.ident.id,
    name: () => this.name,
    storedAt: () => this.ident.storedAt,
    onChange: (listener) => this.onChange(listener),
    save: () => this.keep(),
    versions: () => this.ops.versions(),
    saveAs: (name, id) => this.ops.saveAs(name, id),
    rename: (name) => this.ops.rename(name),
    ask: () => this.ops.ask(),
    switchTo: (id, asked) => this.ops.switchTo(id, asked),
    shape: () => this.shape,
    hasPlaysOf: (version) => this.ops.hasPlaysOf(version),
    createVertical: (start, asked) => this.ops.createVertical(start, asked),
    startHorizontal: (asked) => this.ops.startHorizontal(asked),
    stay: () => this.ops.stay(),
    play: () => {
      const { title, subtitle } = this.describe();
      return { title, subtitle };
    },
  };
  /** Saving as, renaming and switching versions. */
  private readonly ops: VersionOps;
  private readonly writes: ProjectWrites;
  /** The version's file as the library has it: renamed or deleted elsewhere. */
  private readonly follow: FileFollow;

  /**
   * `target` names the play, and the version to open (`id`; without one, the play's latest).
   * `describe` gives what the project list shows of the play (read at every save), and
   * `newStart` what a new project starts with now (without it, the settings'). The stored
   * project is read when the look is first asked for ({@link ready}).
   */
  constructor(
    target: { readonly play: ProjectPlay; readonly id?: string | undefined },
    scenes: SceneDefaults,
    rules: () => Readonly<TimelineRules>,
    frameMs: () => number,
    begin: Begin,
    describe: () => PlayDescription,
    newStart: StartLookSource = {
      seed: () => startSeedOf(loadPrefs(), null, null, null),
      look: () => startLookOf(loadPrefs(), null, null, null),
    },
  ) {
    this.newStart = newStart;
    this.begin = begin;
    this.describe = describe;
    this.scenes = scenes;
    this.rules = rules;
    this.frameLength = frameMs;
    this.play = target.play;
    this.requested = target.id;
    this.opened = openProject(scenes);
    this.writes = new ProjectWrites({
      ident: this.ident,
      busy: () => this.ops.busy,
      metaOf: (project) => this.metaOf(project),
      queued: () => {
        this.follow.orphaned = false;
        this.links.sync(true);
      },
    });
    this.ops = new VersionOps({
      play: this.play,
      ident: this.ident,
      scenes,
      rules,
      state: () => this.current,
      facts: () => this.facts,
      again: () => this.again,
      shape: () => this.shape,
      metaOf: (project) => this.metaOf(project),
      replaysOf: (timeline) => this.replaysOf(timeline),
      writeUnwritten: (state) => this.writes.writeUnwritten(state),
      created: (project) => {
        this.follow.created(this.ident.name!);
        this.writes.created(project);
      },
      beginNew: (beside) => this.beginNew(beside),
      startOver: (opened, file) => this.startOver(opened, file),
      asFitting: (run) => this.writes.asFitting(this.current!, run),
      madeFrom: (file) => {
        this.writes.begin(this.current!, file);
        this.writes.writeUnwritten(this.current!);
      },
      seeListing: (listed) => this.follow.seeListing(listed),
      gone: (id) => this.follow.markGone(id, writeStatusOf(id).edited),
      keep: () => this.keep(),
      orphaned: () => this.follow.orphaned,
      changed: (switched) => this.changed(switched),
    });
    this.follow = new FileFollow({
      play: this.play,
      ident: this.ident,
      busy: () => this.ops.busy,
      state: () => this.current,
      writeUnwritten: (state) => this.writes.writeUnwritten(state),
      queueWrite: (state) => this.writes.queueWrite(state),
      changed: () => this.changed(),
      draftName: () => freeVersionName(this.describe().title, this.follow.taken),
    });
  }

  /** Whether the screen was taken down for good (see {@link dispose}). */
  get disposed(): boolean {
    return this.isDisposed;
  }

  private isDisposed = false;

  /** Stops following the files (the screen is taken down). */
  dispose(): void {
    this.isDisposed = true;
    this.current?.close();
    this.ops.dispose();
    this.follow.dispose();
    this.links.dispose();
    this.listeners.clear();
    this.startedOver.clear();
  }

  /** Calls `listener` when the version's id, name or file state changes; returns what stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Calls `listener` when a new project was started in place of the open one: there is no state
   * until the play has loaded for it (see {@link attach}). Returns what stops it.
   */
  onStartedOver(listener: () => void): () => void {
    this.startedOver.add(listener);
    return () => this.startedOver.delete(listener);
  }

  /** Names the replay `hash`, which the project is about to have as another play. */
  knowReplay(hash: string, replay: NamedReplay): void {
    this.replays.set(hash, replay);
  }

  replayOf(hash: string): NamedReplay | undefined {
    return this.replays.get(hash);
  }

  private beginNew(beside: Beside | undefined): Promise<OpenedProject> {
    return this.begin({ ...openProject(this.scenes), ...(beside && { beside }) });
  }

  private startOver(opened: OpenedProject, file?: FileIdentity): void {
    this.stopState?.();
    this.current?.replaced();
    this.current = null;
    this.facts = null;
    this.shown = null;
    this.writes.clear();
    this.attachedLook = null;
    this.opened = opened;
    if (file === undefined) becomeDraft(this.ident);
    else Object.assign(this.ident, file);
    this.links.startOver();
    this.changed(true);
    for (const listener of this.startedOver) listener();
  }

  /** `switched`: another version was opened in place of this one (its folders are not this one's). */
  private changed(switched = false): void {
    this.links.sync(!switched);
    for (const listener of this.listeners) listener();
  }

  /**
   * Resolves once the project's look is known: after the stored project has been read, and for a
   * new one the layout preset it starts from. Asked for before the playback loads.
   */
  ready(): Promise<void> {
    // A failed start is not kept: asking again tries again.
    this.starting ??= this.start().catch((error: unknown) => {
      this.starting = null;
      throw error;
    });
    return this.starting;
  }

  private async start(): Promise<void> {
    const listed = await call('projects.list', {});
    this.follow.taken = versionNames(listed, this.play);
    const newer = this.requested === undefined && savedByNewer(listed, this.play);
    const id = newer ? null : (this.requested ?? defaultVersion(listed, this.play)?.id ?? null);
    const missing = { status: newer ? 'newer' : 'missing' } as const;
    const stored = id === null ? missing : await loadStoredProject(id);
    this.ident.storedAt = stored.status === 'ok' ? stored.modifiedAt : null;
    // A version that is not there (any more), or cannot be read, leaves a draft: it gets an id of
    // its own when it is first written.
    this.ident.id = stored.status === 'ok' ? id : null;
    this.ident.hasFile = stored.status === 'ok';
    if (stored.status === 'ok') {
      this.ident.name = stored.meta.name;
      this.ident.createdAt = stored.meta.createdAt;
    }
    let opened = openProject(this.scenes, stored.status === 'ok' ? stored.project : null);
    if (stored.status === 'ok' && opened.kept === null) {
      // The file is there but cannot be used: the version keeps its id and name.
      this.ident.unusable = {};
      opened = { ...opened, notice: null };
    }
    this.opened = await this.begin(
      stored.status === 'damaged' || stored.status === 'newer'
        ? { ...opened, notice: NOT_OPENED[stored.status] }
        : opened,
    );
    this.begun = true;
  }

  /**
   * What of the project the playback is loaded with: the look of its first drawn playfield clip
   * and its intro skip; the state's once there is one, and known before the playback loads.
   */
  get look(): ProjectLook {
    const project = this.current?.project;
    if (project !== undefined) return projectLookOf(project.timeline, project.skipIntro);
    const { seed, skipIntro } = this.opening();
    return { primary: seed.look, skipIntro };
  }

  /** The plays besides the first that the playback is loaded with, known when {@link look} is. */
  get others(): OtherPlayWanted[] {
    const { beside, seed } = this.opened;
    if (this.current === null && beside !== undefined) {
      return [{ play: 2, replay: beside.replay, look: seed.look }];
    }
    return otherPlaysOf(this.play, this.timeline);
  }

  /** The project's time line; before the playback has loaded the stored one, which is not checked yet. */
  private get timeline(): unknown {
    return this.current?.project.timeline ?? (this.begun ? this.opened.kept?.timeline : undefined);
  }

  /**
   * What the project is before the playback has loaded: the project as it started (a stored
   * project's time line is read, a new project starts with its seed), and until it has (a stored
   * project is not read yet) what new projects start with now.
   */
  private opening(): StartLook {
    if (!this.begun) return this.newStart.look();
    const { kept, seed, look } = this.opened;
    const started = kept === null ? seed : storedPlayfieldSeed(kept.timeline, seed, 1);
    return { seed: started, skipIntro: look.skipIntro, thumbnail: look.thumbnail };
  }

  /** How the project's Auto play is played, once it is read; null for a replay's (and before). */
  get auto(): AutoSettings | null {
    return (this.current?.project ?? this.opened).auto;
  }

  /** The website's data the project keeps; undefined where it follows the website. */
  get website(): KeptWebsite | undefined {
    return this.current === null ? this.opened.kept?.website : this.current.project.website;
  }

  /** The project's id; null while it is a draft with no file. */
  get id(): string | null {
    return this.ident.id;
  }

  /** The look the video is drawn with: the state's project once there is one, no time line before. */
  get video(): ProjectVideo {
    return this.current?.project ?? { timeline: null };
  }

  /** The shape of the video, known before the playback loads (see {@link look}). */
  get shape(): FrameShape {
    return storedShapeOf(this.timeline);
  }

  /**
   * The boards of the website the project's video and thumbnail currently ask for: one for each clip that
   * shows the play's place (its own Data) and one for the thumbnail, each once.
   */
  get boardQueries(): BoardQuery[] {
    return everyBoard(this.boardsFor());
  }

  /**
   * {@link boardQueries}, the clips' boards apart from the thumbnail's, without the boards of the
   * cards `drawsPlace` says draw no place.
   */
  boardsFor(drawsPlace?: CardPlaceJudge): ProjectBoards {
    const thumbnail = this.current?.project.thumbnail ?? this.opening().thumbnail;
    return projectBoards(
      this.video.timeline ?? { video: [] },
      this.shape,
      thumbnail,
      currentStyles(),
      drawsPlace,
    );
  }

  /** The name the header shows: the version's, else (a draft) the play's title. */
  get name(): string {
    return this.ident.name ?? this.describe().title;
  }

  /** When the file the play had at opening was written; null when it had none (a draft). */
  get storedAt(): number | null {
    return this.ident.storedAt;
  }

  /** The project's frame length now, ms. */
  frameMs(): number {
    return this.frameLength();
  }

  /** The state, once the playback has loaded; null before. */
  get state(): StudioState | null {
    return this.current;
  }

  /** The step of the project's history now (by identity, see `LoadStart`); null before the playback has loaded. */
  get step(): object | null {
    return this.current?.step ?? null;
  }

  /**
   * The state for a play with `facts`. A first time it is made from the stored project (or a new
   * one); later the state is kept and its time line fitted to the facts; when that changed anything the
   * history is cleared, unless the play changed because a step changed the skin or the gameplay
   * look: that step then keeps the history and takes the fitted time line with it (`loadedWith` is
   * the look the play was loaded with). `context` gives what edits need of the page (the drawn
   * boxes, the lengths of files), read at every edit.
   *
   * The play takes a while to load, and the history may have moved meanwhile (an undo, a redo, a
   * new edit). `started` says which step the load began for: that step is fitted wherever it is
   * now, and the step the project is at now only when it wants this very play. One that wants
   * another is left as it is, since the play fits the step that began the load and not it; the
   * playback is loaded again for it once this one is up (edits meanwhile read this play's facts).
   * Without `started` nothing moved: the project is at the step the load began for and wants the
   * look it loaded with.
   */
  attach(
    first: Readonly<PlayFacts>,
    context: () => PageEditContext,
    loadedWith: LoadLook,
    started: LoadStart = { step: null, wanted: () => loadedWith },
    others: readonly AttachedPlay[] = [],
  ): Attached {
    this.context = context;
    const facts: PlaysFacts = {
      first,
      others: others.map(({ play, facts }) => ({ play, facts })),
    };
    for (const { replay, info } of others) this.replays.set(replay.hash, info);
    this.again = this.besideOf(others);
    const edit = (): EditContext => ({
      ...this.context!(),
      styles: currentStyles(),
      boxOnStyleChange,
      keepsAspect: sizeKeepsAspect,
      facts,
      players: this.playersOf(this.current!.project.timeline),
      frameMs: this.frameLength(),
      // A clip put in on a time line with none that has a theme starts in the classic theme as
      // the export settings' accent has it now.
      fallbackTheme: classicThemeWithAccent(loadPrefs().export.accent),
      // A playfield or game sound clip put in on a time line with none starts with what a new
      // project starts with (the layout preset's skin part, else the settings).
      fallbackSkin: this.newStart.seed(),
    });
    if (this.current === null) {
      this.facts = facts;
      const { project, origin, notes } = projectOf(
        this.opened,
        this.rules(),
        first,
        playerBackgroundDim(),
        others,
        this.again,
      );
      const state = new StudioState(project, edit);
      this.writes.begin(state, this.opened.kept);
      const named = new OpponentName({
        id: () => this.ident.id,
        name: () => this.name,
        opponent: () => this.playersOf(state.committed.timeline)?.[1],
        versions: () => this.ops.versions(),
        rename: (name) => this.ops.rename(name, 'keep'),
      });
      this.stopState = state.subscribe((change) => {
        if (change === 'project') named.follow();
        this.noteShown(state);
        this.writes.writeUnwritten(state);
      });
      this.current = state;
      this.links.attach(state);
      this.links.sync(false);
      this.noteShown(state);
      this.attachedLook = loadedWith;
      if (origin === 'rebuilt') this.ident.unusable = {};
      const remade = origin === 'rebuilt' ? 'timeline' : 'project';
      const instead = this.ident.unusable === null ? null : remade;
      this.writes.writeUnwritten(state);
      return { state, origin, instead, notes, videoMap: identity };
    }
    const state = this.current;
    state.foundSongOffset(first.songOffsetMs);
    // The project fitted to the play, with what a time line made again needs of the project.
    const fitted = (of: StudioProject) =>
      projectOf(
        {
          look: of,
          rules: null,
          tracks: null,
          // A time line made again keeps the look of the playfields it has.
          seed: newPlayfieldSeed(of.timeline, this.newStart.seed()),
          auto: of.auto,
          notice: null,
          kept: {
            timeline: of.timeline,
            inOut: of.inOut,
            loudness: of.loudness,
            media: of.media,
            madeChanges: of.madeChanges ?? null,
            website: of.website,
            songOffsetMs: of.songOffsetMs,
          },
        },
        this.rules(),
        first,
        playerBackgroundDim(),
        facts.others,
        this.again,
      );
    // The step the load began for was undone (or has a step after it): it is fitted where it is, so
    // that a redo gives the step as it is fitted to this play. A time line made again is not put
    // in a step the user is not at.
    if (started.step !== null && started.step !== state.step) {
      state.refitStep(started.step, (earlier) => {
        const made = fitted(earlier);
        return made.origin === 'fitted' ? made.project : earlier;
      });
    }
    // The play is the one that was loaded whichever step the project is at: a step it is moved to
    // before the playback is shown (a redo while the sounds load) is edited against these facts.
    this.facts = facts;
    state.rebase(edit);
    if (!sameLook(started.wanted(), loadedWith)) {
      this.attachedLook = loadedWith;
      return { state, origin: 'kept', instead: null, notes: [], videoMap: identity };
    }
    const undone = this.keepMarksOnRate(state, facts);
    const { project, origin, notes, map } = fitted(state.committed);
    let instead: MadeInstead | null = null;
    if (origin !== 'kept') {
      // The play changed because the last step changed the skin or the gameplay look (Skip intro
      // moves where the gameplay starts): the step keeps the history and takes the fitted time
      // line with it, so that one undo gives back both. Any other change of the play starts the
      // history anew.
      const byLook = this.attachedLook === null || !sameLook(loadedWith, this.attachedLook);
      if (origin === 'rebuilt') {
        // What no file holds any more is written as the version it was to become, before the
        // history that has it is emptied.
        if (!byLook && !this.ops.busy) this.follow.keepOrphan();
        const has = this.writes.madeAgain(state);
        if (byLook) instead = 'step';
        else instead = has ? 'timeline' : 'draft';
      }
      // The refit is part of the step, so the file takes it too (no `asFitting`).
      if (byLook) state.refit(project);
      else this.writes.asFitting(state, () => state.reset(project, true));
    }
    this.attachedLook = loadedWith;
    this.noteShown(state);
    return { state, origin, instead, notes, videoMap: undone ?? map ?? identity };
  }

  /** Remembers the project's time line when it is cut for the play loaded. */
  private noteShown(state: StudioState): void {
    const { timeline } = state.committed;
    if (timeline.clockRate === this.facts?.first.play.clockRate) {
      this.shown = timeline;
    }
  }

  /**
   * An undo or a redo brought a time line of another rate than the one the marks were set on: the
   * marks go through the fit of the time line shown before to the play loaded now, so that they
   * stay on their beatmap time. They are no step of the history. Gives the map, or null when the
   * rate did not change.
   */
  private keepMarksOnRate(state: StudioState, facts: PlaysFacts): ((t: number) => number) | null {
    const was = this.shown;
    const { clockRate } = facts.first.play;
    if (was === null || was.clockRate === clockRate) return null;
    if (state.committed.timeline.clockRate !== clockRate) return null;
    try {
      const { map } = fitTimelineToPlayWithMap(was, facts);
      const marks = state.committed.inOut;
      state.setInOut(marksThrough(marks, map, timelineEnd(state.committed.timeline)));
      return map;
    } catch (error) {
      // A play the old time line cannot be fitted to: the marks stay as they are.
      if (!(error instanceof RangeError)) throw error;
      return null;
    }
  }

  /**
   * Writes the project as it is now, though it was not changed (it is exported as a file), and
   * resolves when the write has been tried. Nothing before the playback has loaded.
   */
  async keep(): Promise<void> {
    if (this.current === null) return;
    await this.writes.keep(this.current);
  }

  /**
   * The project as the studio has it now, as plain data (what a file of it would hold), with its
   * id (null for a draft) and what the list shows of it; null before the playback has loaded.
   */
  snapshot(): { id: string | null; meta: ProjectMeta; project: unknown } | null {
    if (this.current === null) return null;
    return {
      id: this.ident.id,
      meta: this.metaOf(this.current.committed),
      project: JSON.parse(JSON.stringify(this.current.committed)) as unknown,
    };
  }

  /** Applies `edit` to the project the studio has open, as an edit of the user's; null: none open. */
  editOpen(edit: TimelineEdit): EditOutcome | null {
    return this.current?.edit(edit) ?? null;
  }

  private replaysOf({ others = [] }: Readonly<EditTimeline>): NamedReplay[] {
    const second = others.map(({ replay }) => this.replays.get(replay.hash));
    return [this.describe().replay, ...second].filter((replay) => replay !== undefined);
  }

  private besideOf([other]: readonly AttachedPlay[]): Beside | undefined {
    const first = this.describe().replay;
    if (other === undefined || first === undefined) return undefined;
    const [one, two] = playerNames([first, other.info]);
    return { replay: other.replay, players: [one!, two!], look: lookOfNewComparison(), left: 1 };
  }

  private playersOf(timeline: Readonly<EditTimeline>): PlayNames | undefined {
    const [one, two] = playerNames(this.replaysOf(timeline));
    return one === undefined || two === undefined ? undefined : [one, two];
  }

  private metaOf(project: StudioProject): ProjectMeta {
    const { ident } = this;
    const described = this.describe();
    const version = {
      name: ident.name ?? freeVersionName(described.title, this.follow.taken),
      createdAt: ident.createdAt ?? Date.now(),
    };
    return projectMetaOf(project, this.play, described, version, this.replays);
  }
}
