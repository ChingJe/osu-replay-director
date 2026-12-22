/**
 * The state of the studio, without its DOM: the project being edited with its undo history, the
 * edit in progress (a drag shows live and becomes one step of the history when it ends, or is
 * taken back with Esc), and what is selected (clips, tracks, a gap or a transition of the time
 * line). Everything that changes the project goes through here, so that
 * every edit can be undone and the views are told. Edits of the time line are `TimelineEdit`s
 * applied by `applyEdit`; a refused one leaves the project as it was and says why in the status
 * line. A time line made any other way is checked like an edit's before it becomes a step, so that
 * the project never holds one it could not be opened with again.
 */

import { applyEdit, clipEnd, timelineRefusal } from '@ord/core/edit';
import type {
  AudioClip,
  EditContext,
  EditResult,
  EditTimeline,
  TimelineEdit,
  VideoClip,
} from '@ord/core/edit';
import { logToApp } from '../page-log.ts';
import { EditHistory } from './history.ts';
import type { InOut, StoredLoudness, StudioProject } from './project.ts';

/**
 * What the views are told: the project changed, only the selection did, the status line says
 * something else (`message`: only the line is drawn again), an edit was refused or a drag ended
 * (`status`: the panels show what the project has), or something the project file keeps that is
 * no edit changed (`stored`: the measured loudness).
 */
export type StudioChange = 'project' | 'selection' | 'status' | 'message' | 'stored';

/**
 * What an edit of the time line came to. `cutShort`: a speed change left a clip shorter than asked
 * (the next clip or the end of its file is in the way).
 */
export type EditOutcome =
  { ok: true; label: string; cutShort?: true } | { ok: false; reason: string };

/** A stretch of empty time on a track, selected (Delete closes it). */
export interface GapSelection {
  readonly track: string;
  readonly start: number;
  readonly end: number;
}

/** What is selected on the time line. */
export interface TimelineSelection {
  /**
   * The clips selected (the last was selected last). What the inspector and the monitor act on, and
   * what the edits of the time line take; a group row selects the clips of its tracks, so a group
   * has no selection of its own.
   */
  readonly clips: readonly string[];
  /** The tracks whose headers are selected. */
  readonly tracks: readonly string[];
  /** The gap selected; null for none. */
  readonly gap: GapSelection | null;
  /** The id of the transition selected; null for none. */
  readonly transition: string | null;
}

const NO_SELECTION: TimelineSelection = {
  clips: [],
  tracks: [],
  gap: null,
  transition: null,
};

function hasAnySelected({ clips, tracks, gap, transition }: TimelineSelection): boolean {
  return clips.length > 0 || tracks.length > 0 || gap !== null || transition !== null;
}

/** What the state asks of its owner to edit the time line (the play, the frame rate…). */
export type EditContextSource = () => EditContext;

/** One edit, or several that make one step (applied in turn, each to what the one before made). */
export type EditInput = Readonly<TimelineEdit> | readonly Readonly<TimelineEdit>[];

/**
 * Applies `input` to `base`: one edit as it is; several one after the other, a refusal of any
 * refusing all, the label that of the first.
 */
function applyInput(base: StudioProject, input: EditInput, context: EditContext): EditResult {
  if ('op' in input) return applyEdit(base.timeline, input, context);
  let first: (EditResult & { ok: true }) | null = null;
  let timeline = base.timeline;
  for (const edit of input) {
    const next = applyEdit(timeline, edit, context);
    if (!next.ok) return next;
    timeline = next.timeline;
    first ??= next;
  }
  return first === null ? { ok: false, reason: 'Nothing to change' } : { ...first, timeline };
}

const sameMarks = (a: InOut, b: InOut): boolean => a.in === b.in && a.out === b.out;

export class StudioState {
  /** The project while an edit is in progress; null otherwise. */
  private draft: { project: StudioProject; label: string | null } | null = null;
  private selection: TimelineSelection = NO_SELECTION;
  private message: string | null = null;
  /** How many edits were refused and how many drags or edits ended: panels draw again on each. */
  private refusals = 0;
  private endings = 0;
  /** The In and Out marks as last kept, and as a drag of one shows them (null while none is dragged). */
  private marks: InOut;
  private draggedMarks: InOut | null = null;
  private stored: StoredLoudness | null;
  private readonly listeners = new Set<(change: StudioChange) => void>();
  private context: EditContextSource;

  private history: EditHistory<StudioProject>;
  /**
   * Stands for the project the state holds: it is a new object whenever another project is put in,
   * so that what was made for the one before can tell it is not for this one.
   */
  private whose: object = {};
  /** The screen the project was open in was left for good. */
  private left = false;

  constructor(initial: StudioProject, context: EditContextSource) {
    this.history = new EditHistory(initial);
    this.marks = initial.inOut;
    this.stored = initial.loudness;
    this.context = context;
  }

  /**
   * Starts again from `project`, without the history (a kept project fitted to the play it
   * belongs to: undoing back to one the play cannot make would break the studio). Unless
   * `sameProject` says it is the same project, it is taken to be another one (see {@link lineage}).
   */
  reset(project: StudioProject, sameProject = false): void {
    if (!sameProject) this.whose = {};
    this.draft = null;
    this.history = new EditHistory(project);
    this.marks = project.inOut;
    this.draggedMarks = null;
    this.stored = project.loudness;
    this.dropMissingSelection();
    // What the line said was about a step of the history that is gone.
    this.say(null);
    this.notify('project');
  }

  /**
   * Replaces the project of the current step with `project` (the same project fitted to a play
   * that its last step changed), keeping the history: an undo goes back to the project as it was
   * before the step, and a redo to the fitted one. `project` is one `projectOf` made or has the
   * time line the state has: it is not checked.
   */
  refit(project: StudioProject): void {
    this.draft = null;
    this.history.replaceCurrent(project);
    this.marks = project.inOut;
    this.draggedMarks = null;
    this.stored = project.loudness;
    this.dropMissingSelection();
    this.notify('project');
  }

  /** Names the project the state holds now; another object once another project is put in. */
  get lineage(): object {
    return this.whose;
  }

  /** The screen is left for good: work still under way changes nothing (see `LaterEdit`). */
  close(): void {
    this.left = true;
  }

  get closed(): boolean {
    return this.left;
  }

  /** The step the history is at now, by identity: it is the same object whatever is undone or redone after. */
  get step(): object {
    return this.history.step;
  }

  /**
   * Replaces the project of `step` by `fit` of it, wherever that step is in the history (a step
   * that is not the current one: it was undone while the play it changed loaded). Nothing is shown
   * or written for it. False when a new edit has dropped the step.
   */
  refitStep(step: object, fit: (project: StudioProject) => StudioProject): boolean {
    return this.history.replaceStep(step, fit);
  }

  /** Edits read the play's facts and the frame length from `context` from now on (a playback reloaded). */
  rebase(context: EditContextSource): void {
    this.context = context;
  }

  /** The edit context now (the play's facts, the frame length, the drawn boxes). */
  editContext(): EditContext {
    return this.context();
  }

  /** The project with the marks `inOut` and the measured loudness it has now (they are no step of the history). */
  private withMarks(project: StudioProject, inOut: InOut): StudioProject {
    if (project.inOut === inOut && project.loudness === this.stored) return project;
    return { ...project, inOut, loudness: this.stored };
  }

  /** The project as shown: with the edit in progress and the mark that is dragged, if any. */
  get project(): StudioProject {
    return this.withMarks(
      this.draft?.project ?? this.history.current,
      this.draggedMarks ?? this.marks,
    );
  }

  get timeline(): EditTimeline {
    return this.project.timeline;
  }

  /** The project as last committed (what is saved): nothing that is dragged is in it. */
  get committed(): StudioProject {
    return this.withMarks(this.history.current, this.marks);
  }

  /** Every project an undo or redo can bring back (and the one shown). */
  get projects(): StudioProject[] {
    return [...this.history.states, ...(this.draft === null ? [] : [this.draft.project])];
  }

  get dragging(): boolean {
    return this.draft !== null;
  }

  /** The clip selected last; null for none. */
  get clip(): string | null {
    return this.selection.clips.at(-1) ?? null;
  }

  get selected(): TimelineSelection {
    return this.selection;
  }

  /** Whether anything of the timeline is selected (clips, tracks, a gap or a transition). */
  get hasSelection(): boolean {
    return hasAnySelected(this.selection);
  }

  /** The line the status bar shows (what the last edit did, or why it was refused). */
  get status(): string | null {
    return this.message;
  }

  /** Changes whenever an edit was refused or one in progress ended (so that what the panels show is made true again). */
  get settled(): number {
    return this.refusals + this.endings;
  }

  /** Notes that an edit was refused for `reason`: said in the status line, and `settled` changes. */
  private refuse(reason: string): void {
    this.refusals++;
    this.message = reason;
    this.notify('status');
  }

  get undoLabel(): string | null {
    return this.history.undoLabel;
  }

  /** The step an undo would take back, by identity: it is the same object only while that step is the last one. */
  get undoStep(): object | null {
    return this.history.undoStep;
  }

  get redoLabel(): string | null {
    return this.history.redoLabel;
  }

  /** Calls `listener` on every change; returns what stops it. */
  subscribe(listener: (change: StudioChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(change: StudioChange): void {
    for (const listener of this.listeners) listener(change);
  }

  /** Says `message` in the status line (null clears it). It also clears when the selection changes. */
  say(message: string | null): void {
    if (message === this.message) return;
    this.message = message;
    this.notify('message');
  }

  /** Selects the clip `id` of the time line alone (null: none). */
  selectClip(id: string | null): void {
    this.select(id === null ? NO_SELECTION : { ...NO_SELECTION, clips: [id] });
  }

  /**
   * Selects nothing of the time line (a click on an empty place, Esc): what the inspector shows is
   * then the project.
   */
  deselectAll(): void {
    if (!hasAnySelected(this.selection)) return;
    this.selection = NO_SELECTION;
    this.say(null);
    this.notify('selection');
  }

  /** Makes `selection` (what it does not name is not selected) the time line's selection. */
  select(partial: Partial<TimelineSelection>): void {
    const selection = { ...NO_SELECTION, ...partial };
    if (JSON.stringify(selection) === JSON.stringify(this.selection)) return;
    this.selection = selection;
    // A message is about the last action; another selection ends it.
    this.say(null);
    this.notify('selection');
  }

  /** Sets the In and Out marks (no step of the history); a drag of them that is shown is taken back. */
  setInOut(marks: InOut): void {
    const shown = this.draggedMarks !== null;
    this.draggedMarks = null;
    if (!sameMarks(marks, this.marks)) {
      this.marks = marks;
      this.notify('project');
    } else if (shown) this.notify('selection');
  }

  /** Shows the marks where a drag has them: `project` has them there, `committed` where they are kept. */
  dragInOut(marks: InOut): void {
    if (sameMarks(marks, this.draggedMarks ?? this.marks)) return;
    this.draggedMarks = marks;
    this.notify('selection');
  }

  /** Keeps the loudness measured for the mix of the video with the project (no step of the history). */
  setLoudness(loudness: StoredLoudness): void {
    this.stored = loudness;
    this.notify('stored');
  }

  /** Keeps the marks where the drag of them ended; whether they are elsewhere than before it. */
  commitInOut(): boolean {
    const before = this.marks;
    this.setInOut(this.draggedMarks ?? before);
    return this.marks !== before;
  }

  /** Takes the drag of the marks back (Esc). */
  cancelInOut(): void {
    this.setInOut(this.marks);
  }

  /**
   * Why `next` cannot take the place of the current project, whose time line is known to be sound;
   * null when it can. The reason goes to the log too: what made such a time line has a bug, or did
   * not ask about a limit first.
   */
  private refusalOf(next: StudioProject, label: string): string | null {
    if (next.timeline === this.history.current.timeline) return null;
    const reason = timelineRefusal(next.timeline, this.context().styles);
    if (reason !== null) logToApp('warn', `The change "${label}" was refused.`, reason);
    return reason;
  }

  /**
   * Makes `change` one step of the history, called `label`. A time line that a project could not
   * be opened with again is refused as an edit is: nothing changes (an edit in progress is taken
   * back), and the status line says why.
   */
  commit(change: Partial<StudioProject>, label: string): EditOutcome {
    const next = { ...this.history.current, ...change };
    const shown = this.draft !== null;
    this.draft = null;
    const reason = this.refusalOf(next, label);
    if (reason !== null) {
      this.refuse(reason);
      if (shown) this.notify('project');
      return { ok: false, reason };
    }
    this.history.push(next, label);
    this.dropMissingSelection();
    this.notify('project');
    return { ok: true, label };
  }

  /** Shows `change` as an edit in progress (from the committed project, not the last preview). */
  preview(change: Partial<StudioProject>): void {
    this.draft = { project: { ...this.history.current, ...change }, label: null };
    this.notify('project');
  }

  /**
   * Replaces every project the state holds (the current one, those an undo or a redo brings back,
   * and the one a drag shows) with `change` of it: a change that is no step of the history, so an
   * undo goes back to what the person did and not to what a program made of the project since.
   * Marks and the selection stay. Nothing is told when `change` changes none of them. A project
   * that `change` gives a time line it could not be opened with again stays as it was.
   */
  rewrite(change: (project: StudioProject) => StudioProject): boolean {
    const before = this.projects;
    const sound = (project: StudioProject): StudioProject => {
      const next = change(project);
      if (next.timeline === project.timeline) return next;
      const reason = timelineRefusal(next.timeline, this.context().styles);
      if (reason === null) return next;
      logToApp('warn', 'A change of a step of the history was refused.', reason);
      return project;
    };
    this.history.mapAll(sound);
    if (this.draft !== null) this.draft = { ...this.draft, project: sound(this.draft.project) };
    const after = this.projects;
    if (after.every((project, index) => project === before[index])) return false;
    this.dropMissingSelection();
    this.notify('project');
    return true;
  }

  /**
   * Applies `edit` as one step of the history. A refusal changes nothing and is said in the status
   * line. An edit that only collapses or expands a group is no step (and is kept through undo).
   * `also` is what of the project besides the time line the same step changes; `after` changes
   * the project the edit made before it is kept, in the same step.
   */
  edit(
    edit: EditInput,
    also: Partial<StudioProject> = {},
    after?: (project: StudioProject) => StudioProject,
  ): EditOutcome {
    const base = this.history.current;
    const result = applyInput(base, edit, this.context());
    if (!result.ok) {
      this.refuse(result.reason);
      return result;
    }
    if (!result.history) {
      this.draft = null;
      this.history.mapAll((project) => ({
        ...project,
        timeline: withCollapsed(project.timeline, result.timeline),
      }));
      this.say(null);
      this.notify('project');
      return { ok: true, label: result.label };
    }
    const made = { ...base, ...also, timeline: result.timeline };
    const next = after === undefined ? made : after(made);
    const reason = next.timeline === result.timeline ? null : this.refusalOf(next, result.label);
    if (reason !== null) {
      this.refuse(reason);
      return { ok: false, reason };
    }
    this.draft = null;
    this.history.push(next, result.label);
    // Selecting what the edit made clears the line, so the edit's own label is said after it.
    if (result.select !== undefined) this.selectResult(result.select, result.timeline);
    this.say(result.label);
    this.dropMissingSelection();
    this.notify('project');
    return {
      ok: true,
      label: result.label,
      ...(result.cutShort === true ? { cutShort: true as const } : {}),
    };
  }

  /** Selects what an edit says it made or changed: ids of clips, tracks, a group or a transition. */
  private selectResult(ids: readonly string[], timeline: EditTimeline): void {
    const tracks = new Set([...timeline.video, ...timeline.audio].map((track) => track.id));
    const groups = new Set(timeline.groups.map((group) => group.id));
    const transitions = new Set(timeline.video.flatMap((t) => t.transitions.map((x) => x.id)));
    const transition = ids.find((id) => transitions.has(id)) ?? null;
    // A group has no selection of its own: the tracks of the one an edit names are selected.
    const selectedTracks = [
      ...ids.filter((id) => tracks.has(id)),
      ...timeline.video.filter((t) => t.group !== null && ids.includes(t.group)).map((t) => t.id),
      ...timeline.audio.filter((t) => t.group !== null && ids.includes(t.group)).map((t) => t.id),
    ];
    const clips = ids.filter((id) => !tracks.has(id) && !groups.has(id) && !transitions.has(id));
    if (transition !== null) this.select({ transition });
    else if (selectedTracks.length > 0) this.select({ tracks: selectedTracks });
    else this.select({ clips });
  }

  /**
   * Shows `edit` as an edit in progress (a drag), from the committed project; a refusal keeps the
   * last result shown, says why in the status line, and is returned.
   */
  previewEdit(edit: EditInput): EditOutcome {
    const base = this.history.current;
    const result = applyInput(base, edit, this.context());
    if (!result.ok) {
      // Only the line: a drag is refused again at every pointer move, and the panels are drawn
      // true to the project when the drag ends (`finish`).
      this.say(result.reason);
      return result;
    }
    this.draft = { project: { ...base, timeline: result.timeline }, label: result.label };
    this.say(result.label);
    this.notify('project');
    return {
      ok: true,
      label: result.label,
      ...(result.cutShort === true ? { cutShort: true as const } : {}),
    };
  }

  /**
   * Ends the edit in progress as one step called `label`; nothing when none is in progress, and no
   * step when its time line is refused (see `commit`).
   */
  finish(label: string): void {
    const draft = this.draft;
    this.endings++;
    if (draft === null) {
      // Nothing was shown (the drag's edits were all refused): the fields show what the project has.
      this.notify('status');
      return;
    }
    this.draft = null;
    const made = (project: StudioProject): string =>
      JSON.stringify([project.scenes, project.timeline, project.thumbnail, project.youtube]);
    if (made(draft.project) === made(this.history.current)) {
      // The drag ended on what the project has: what it showed (the step it would have been) is not true.
      this.say(null);
      this.notify('project');
      return;
    }
    const reason = this.refusalOf(draft.project, draft.label ?? label);
    if (reason === null) this.history.push(draft.project, draft.label ?? label);
    else this.refuse(reason);
    this.dropMissingSelection();
    this.notify('project');
  }

  /**
   * Takes back the edit in progress (Esc); returns whether there was one. The line, which said
   * what the edit showed (or why it was refused), says nothing.
   */
  cancel(): boolean {
    this.say(null);
    if (this.draft === null) return false;
    this.draft = null;
    this.notify('project');
    return true;
  }

  /** Undoes the last step; returns its label, or null when there is nothing to undo. */
  undo(): string | null {
    this.draft = null;
    const label = this.history.undo();
    if (label !== null) {
      this.dropMissingSelection();
      // The line said what the step did, which is undone now.
      this.say(null);
      this.notify('project');
    }
    return label;
  }

  /** Redoes the step undone last; returns its label, or null. */
  redo(): string | null {
    this.draft = null;
    const label = this.history.redo();
    if (label !== null) {
      this.dropMissingSelection();
      // Said by the step before it was undone, and not true of the project in between.
      this.say(null);
      this.notify('project');
    }
    return label;
  }

  /** Forgets a selection the project no longer has (after an undo, a layout preset). */
  private dropMissingSelection(): void {
    const { timeline } = this.history.current;
    const tracks = [...timeline.video, ...timeline.audio];
    const clips = new Set(tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
    const trackIds = new Set(tracks.map((track) => track.id));
    const selection = this.selection;
    const next: TimelineSelection = {
      clips: selection.clips.filter((id) => clips.has(id)),
      tracks: selection.tracks.filter((id) => trackIds.has(id)),
      gap: this.gapStillThere(selection.gap, timeline),
      transition:
        selection.transition !== null &&
        timeline.video.some((t) => t.transitions.some((x) => x.id === selection.transition))
          ? selection.transition
          : null,
    };
    if (JSON.stringify(next) !== JSON.stringify(selection)) this.selection = next;
  }

  /** `gap` when that stretch of the track is still empty; else null. */
  private gapStillThere(gap: GapSelection | null, timeline: EditTimeline): GapSelection | null {
    if (gap === null) return null;
    const track =
      timeline.video.find((t) => t.id === gap.track) ??
      timeline.audio.find((t) => t.id === gap.track);
    if (track === undefined) return null;
    const rate = timeline.clockRate;
    const taken = (track.clips as readonly (VideoClip | AudioClip)[]).some(
      (clip) => clip.start < gap.end - 1e-6 && clipEnd(clip, rate) > gap.start + 1e-6,
    );
    return taken ? null : gap;
  }
}

/** `timeline` with the groups' collapsed flags of `source`. */
function withCollapsed(timeline: EditTimeline, source: EditTimeline): EditTimeline {
  const flags = new Map(source.groups.map((group) => [group.id, group.collapsed]));
  return {
    ...timeline,
    groups: timeline.groups.map((group) =>
      flags.has(group.id) ? { ...group, collapsed: flags.get(group.id)! } : group,
    ),
  };
}
