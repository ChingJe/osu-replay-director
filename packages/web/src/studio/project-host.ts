/**
 * The project of a replay (or difficulty) on the player screen, through reloads of the playback.
 * Its look (layout, theme, scenes) is known before the playback loads, which the renderer needs
 * to be made (a new project reads the layout preset it starts from first, `ready`); its time line needs the play's facts, so the studio's state (`StudioState`) is made
 * when the playback has loaded (`attach`): from the stored project fitted to the play, or a new
 * one laid out by the rules. A reloaded playback (another skin, intro skipped) fits the same
 * state to the facts it has now. The project is kept as a file of the library (`project-files.ts`)
 * from its first change on, or when it is asked to be kept (`keep`): a play only watched leaves
 * no file, and what it would export is the time line the rules lay out again.
 */

import { parseProjectKey } from '@ord/core';
import type { ProjectMeta } from '@ord/core';
import type { EditContext, PlayFacts, TimelineRules } from '@ord/core/edit';
import type { ProjectVideo } from '../playback/video-look.ts';
import type { ReplayInfo } from '@ord/core';
import { playerLabel } from '../library/replay-model.ts';
import { openProject, projectKey, projectOf } from './project.ts';
import { call } from '../ipc.ts';
import {
  flushProjects,
  holdProjectWrites,
  loadStoredProject,
  saveProject,
} from './project-files.ts';
import type { OpenedProject, SceneDefaults, TimelineOrigin } from './project.ts';
import { StudioState } from './studio-state.ts';

/**
 * The project of a play: its key (the play's own unless a copy was asked for) and what the
 * project list shows of it, read at every save.
 */
export function projectOfPlay(play: {
  readonly replay: ReplayInfo | null;
  readonly beatmapMd5: string;
  readonly title: string;
  readonly projectKey?: string | undefined;
}): { key: string; describe: () => ProjectMeta } {
  const key =
    play.projectKey ??
    (play.replay === null ? projectKey.auto(play.beatmapMd5) : projectKey.replay(play.replay.id));
  const copy = parseProjectKey(key)?.copy ?? null;
  return {
    key,
    describe: () => ({
      title: copy === null ? play.title : `${play.title} (copy ${copy})`,
      subtitle: play.replay === null ? 'Auto' : `Replay by ${playerLabel(play.replay)}`,
      beatmapMd5: play.beatmapMd5,
    }),
  };
}

/** What `attach` found of the project's time line. */
export interface Attached {
  readonly state: StudioState;
  readonly origin: TimelineOrigin;
  /** What laying the look's tracks on a new time line could not do as they have it. */
  readonly notes: readonly string[];
}

/** Gives a new project the look of the layout preset it starts from (see `startNewProject`). */
export type Begin = (opened: OpenedProject) => Promise<OpenedProject>;

export class ProjectHost {
  readonly key: string;
  private opened: OpenedProject;
  private readonly begin: Begin;
  private starting: Promise<void> | null = null;
  /** When the file the play had at opening was written; null when it had none. */
  private storedModifiedAt: number | null = null;
  private current: StudioState | null = null;
  /** Whether the state is being fitted to the play again: that is not a change to keep. */
  private fitting = false;
  private context: (() => Omit<EditContext, 'facts' | 'frameMs'>) | null = null;
  private readonly rules: () => Readonly<TimelineRules>;
  private readonly frameLength: () => number;
  private readonly scenes: SceneDefaults;
  private readonly describe: () => ProjectMeta;

  /**
   * `describe` gives what the project list shows of the project (read at every save). The stored
   * project is read when the look is first asked for ({@link ready}).
   */
  constructor(
    key: string,
    scenes: SceneDefaults,
    rules: () => Readonly<TimelineRules>,
    frameMs: () => number,
    begin: Begin,
    describe: () => ProjectMeta,
  ) {
    this.begin = begin;
    this.describe = describe;
    this.scenes = scenes;
    this.rules = rules;
    this.frameLength = frameMs;
    this.key = key;
    this.opened = openProject(scenes);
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
    const stored = await loadStoredProject(this.key);
    const damaged = stored.status === 'damaged';
    this.storedModifiedAt = stored.status === 'ok' ? stored.modifiedAt : null;
    let opened = openProject(this.scenes, stored.status === 'ok' ? stored.project : null);
    if (stored.status === 'ok' && opened.kept === null) {
      // The file is there but its look cannot be used: it is set aside before a new project is
      // written over it.
      const { fileName } = await call('projects.setAside', { key: this.key });
      opened = {
        ...opened,
        notice: `The saved project of this play could not be used, so it starts afresh${fileName === null ? '' : ` (the old file was kept as ${fileName})`}`,
      };
    }
    this.opened = await this.begin(
      damaged
        ? {
            ...opened,
            notice:
              'The saved project of this play could not be read (the file was kept beside it), so it starts afresh',
          }
        : opened,
    );
  }

  /** The look the video is drawn with: the state's project once there is one. */
  get video(): ProjectVideo {
    if (this.current !== null) return this.current.project;
    return { ...this.opened.look, timeline: null };
  }

  /** The project's name as the project list shows it. */
  get name(): string {
    return this.describe().title;
  }

  /** When the file the play had at opening was written; null when it had none (a draft). */
  get storedAt(): number | null {
    return this.storedModifiedAt;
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
      defaultCardTransition: this.rules().cardTransition,
    });
    if (this.current === null) {
      const { project, origin, notes } = projectOf(this.opened, this.rules(), facts);
      const state = new StudioState(project, edit);
      state.subscribe((change) => {
        if (change === 'project' && !state.dragging && !this.fitting) this.write(state);
      });
      this.current = state;
      // A time line made again replaces one that could not be used: that file is set aside first.
      if (origin === 'rebuilt') {
        holdProjectWrites(() => call('projects.setAside', { key: this.key }));
      }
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
    if (origin !== 'kept') {
      this.fitting = true;
      try {
        state.reset(project);
      } finally {
        this.fitting = false;
      }
    }
    return { state, origin, notes };
  }

  /**
   * Writes the project as it is now, though it was not changed (it is exported as a file), and
   * resolves when the write has been tried. Nothing before the playback has loaded.
   */
  keep(): Promise<void> {
    if (this.current === null) return Promise.resolve();
    this.write(this.current);
    return flushProjects();
  }

  /** The project as the studio has it now, as plain data (what a file of it would hold), with its key and what the list shows of it; null before the playback has loaded. */
  snapshot(): { key: string; meta: ProjectMeta; project: unknown } | null {
    if (this.current === null) return null;
    return {
      key: this.key,
      meta: this.describe(),
      project: JSON.parse(JSON.stringify(this.current.committed)) as unknown,
    };
  }

  private write(state: StudioState): void {
    saveProject(this.key, this.describe(), state.committed);
  }
}
