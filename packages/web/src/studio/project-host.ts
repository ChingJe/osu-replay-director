/**
 * The project of a replay (or difficulty) on the player screen, through reloads of the playback.
 * Its look (layout, theme, scenes) is known before the playback loads, which the renderer needs
 * to be made (a new project reads the style profile it starts from first, `ready`); its time line needs the play's facts, so the studio's state (`StudioState`) is made
 * when the playback has loaded (`attach`): from the stored project fitted to the play, or a new
 * one laid out by the rules. A reloaded playback (another skin, intro skipped) fits the same
 * state to the facts it has now. Every change is kept in the page's storage.
 */

import type { EditContext, PlayFacts, TimelineRules } from '@ord/core/edit';
import type { ProjectVideo } from '../playback/video-look.ts';
import { openProject, projectOf, projectKey, saveProject } from './project.ts';
import type { OpenedProject, SceneDefaults, TimelineOrigin } from './project.ts';
import { StudioState } from './studio-state.ts';

/** What `attach` found of the project's time line. */
export interface Attached {
  readonly state: StudioState;
  readonly origin: TimelineOrigin;
  /** What laying the look's tracks on a new time line could not do as they have it. */
  readonly notes: readonly string[];
}

/** Gives a new project the look of the preset it starts from (see `startNewProject`). */
export type Begin = (opened: OpenedProject) => Promise<OpenedProject>;

export class ProjectHost {
  private readonly key: string;
  private opened: OpenedProject;
  private readonly begin: Begin;
  private starting: Promise<void> | null = null;
  private current: StudioState | null = null;
  private context: (() => Omit<EditContext, 'facts' | 'frameMs'>) | null = null;
  private readonly rules: () => Readonly<TimelineRules>;
  private readonly frameLength: () => number;

  constructor(
    target: { readonly setId: string; readonly filename: string },
    replayId: string | null,
    scenes: SceneDefaults,
    rules: () => Readonly<TimelineRules>,
    frameMs: () => number,
    begin: Begin,
  ) {
    this.begin = begin;
    this.rules = rules;
    this.frameLength = frameMs;
    this.key =
      replayId === null
        ? projectKey.auto(target.setId, target.filename)
        : projectKey.replay(replayId);
    this.opened = openProject(this.key, scenes);
  }

  /**
   * Resolves once the project's look is known: at once for a stored project, after the style
   * profile it starts from has been read for a new one. Asked for before the playback loads.
   */
  ready(): Promise<void> {
    this.starting ??= this.begin(this.opened).then((opened) => {
      this.opened = opened;
    });
    return this.starting;
  }

  /** The look the video is drawn with: the state's project once there is one. */
  get video(): ProjectVideo {
    if (this.current !== null) return this.current.project;
    return { ...this.opened.look, timeline: null };
  }

  /** The project's frame length now, ms. */
  frameMs(): number {
    return this.frameLength();
  }

  /** The state, once the playback has loaded; null before. */
  get state(): StudioState | null {
    return this.current;
  }

  /**
   * The state for a play with `facts`. A first time it is made from the stored project (or a new
   * one); later the state is kept and its time line fitted to the facts, history cleared when
   * that changed anything. `context` gives what edits need of the page (the drawn boxes, the
   * lengths of files), read at every edit.
   */
  attach(
    facts: Readonly<PlayFacts>,
    context: () => Omit<EditContext, 'facts' | 'frameMs'>,
  ): Attached {
    this.context = context;
    const edit = (): EditContext => ({
      ...this.context!(),
      facts,
      frameMs: this.frameLength(),
      defaultTransition: this.rules().transition,
    });
    if (this.current === null) {
      const { project, origin, notes } = projectOf(this.opened, this.rules(), facts);
      const state = new StudioState(project, edit);
      state.subscribe((change) => {
        if (change === 'project' && !state.dragging) saveProject(this.key, state.committed);
      });
      this.current = state;
      // A time line made new or fitted is kept at once, so that it is the one exported later.
      if (origin !== 'kept') saveProject(this.key, state.committed);
      return { state, origin, notes };
    }
    const state = this.current;
    const { project, origin, notes } = projectOf(
      {
        look: state.committed,
        rules: null,
        tracks: null,
        notice: null,
        kept: {
          timeline: state.committed.timeline,
          inOut: state.committed.inOut,
          thumbnailSource: state.committed.thumbnailSource,
        },
        thumbnailSource: state.committed.thumbnailSource,
      },
      this.rules(),
      facts,
    );
    state.rebase(edit);
    if (origin !== 'kept') state.reset(project);
    return { state, origin, notes };
  }
}
