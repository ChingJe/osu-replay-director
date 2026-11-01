/**
 * The state of the studio, without its DOM: the project being edited with its undo history, the
 * edit in progress (a drag shows live and becomes one step of the history when it ends, or is
 * taken back with Esc), and what is selected (an element of the layout; clips, tracks or a group
 * of the time line). Everything that changes the project goes through here, so that every edit
 * can be undone and the views are told. Edits of the time line are `TimelineEdit`s applied by
 * `applyEdit`; a refused one leaves the project as it was and says why in the status line.
 */

import { applyEdit, reconcileElementClips } from '@ord/core/edit';
import type { EditContext, EditTimeline, TimelineEdit } from '@ord/core/edit';
import { EditHistory } from './history.ts';
import type { InOut, StudioProject } from './project.ts';

/** What the views are told: the project changed, only the selection did, or the status line. */
export type StudioChange = 'project' | 'selection' | 'status';

/** What an edit of the time line came to. */
export type EditOutcome = { ok: true; label: string } | { ok: false; reason: string };

/** What is selected on the time line. */
export interface TimelineSelection {
  /** The clips selected (the last was selected last). */
  readonly clips: readonly string[];
  /** The tracks whose headers are selected. */
  readonly tracks: readonly string[];
  /** The group whose row is selected; null for none. */
  readonly group: string | null;
  /** The unit of a group row selected: its clips. Null for none. */
  readonly unit: readonly string[] | null;
}

const NO_SELECTION: TimelineSelection = { clips: [], tracks: [], group: null, unit: null };

/** What the state asks of its owner to edit the time line (the play, the frame rate…). */
export type EditContextSource = () => EditContext;

export class StudioState {
  /** The project while an edit is in progress; null otherwise. */
  private draft: { project: StudioProject; label: string | null } | null = null;
  private selectedElement: string | null = null;
  private selection: TimelineSelection = NO_SELECTION;
  /** Which of the two was selected last: what Del acts on. */
  private last: 'element' | 'clip' = 'element';
  private message: string | null = null;
  private marks: InOut;
  private readonly listeners = new Set<(change: StudioChange) => void>();
  private context: EditContextSource;

  private history: EditHistory<StudioProject>;

  constructor(initial: StudioProject, context: EditContextSource) {
    this.history = new EditHistory(initial);
    this.marks = initial.inOut;
    this.context = context;
  }

  /**
   * Starts again from `project`, without the history (a kept project fitted to the play it
   * belongs to: undoing back to one the play cannot make would break the studio).
   */
  reset(project: StudioProject): void {
    this.draft = null;
    this.history = new EditHistory(project);
    this.marks = project.inOut;
    this.dropMissingSelection();
    this.notify('project');
  }

  /** Edits read the play's facts and the frame length from `context` from now on (a playback reloaded). */
  rebase(context: EditContextSource): void {
    this.context = context;
  }

  /** The edit context now (the play's facts, the frame length, the drawn boxes). */
  editContext(): EditContext {
    return this.context();
  }

  /** The project with the marks it has now (they are no step of the history). */
  private withMarks(project: StudioProject): StudioProject {
    return project.inOut === this.marks ? project : { ...project, inOut: this.marks };
  }

  /** Whether the element or the clip selected was selected last (null: neither is). */
  get lastSelected(): 'element' | 'clip' | null {
    const clip = this.selection.clips.length > 0;
    if (this.last === 'clip' && clip) return 'clip';
    if (this.selectedElement !== null) return 'element';
    return clip ? 'clip' : null;
  }

  /** The project as shown: with the edit in progress, if any. */
  get project(): StudioProject {
    return this.withMarks(this.draft?.project ?? this.history.current);
  }

  get layout(): StudioProject['layout'] {
    return this.project.layout;
  }

  get timeline(): EditTimeline {
    return this.project.timeline;
  }

  /** The project as last committed (what is saved). */
  get committed(): StudioProject {
    return this.withMarks(this.history.current);
  }

  /** Every project an undo or redo can bring back (and the one shown). */
  get projects(): StudioProject[] {
    return [...this.history.states, ...(this.draft === null ? [] : [this.draft.project])];
  }

  get dragging(): boolean {
    return this.draft !== null;
  }

  get element(): string | null {
    return this.selectedElement;
  }

  /** The clip selected last; null for none. */
  get clip(): string | null {
    return this.selection.clips.at(-1) ?? null;
  }

  get selected(): TimelineSelection {
    return this.selection;
  }

  /** The line the status bar shows (what the last edit did, or why it was refused). */
  get status(): string | null {
    return this.message;
  }

  get undoLabel(): string | null {
    return this.history.undoLabel;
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

  /** Says `message` in the status line (null clears it). */
  say(message: string | null): void {
    if (message === this.message) return;
    this.message = message;
    this.notify('status');
  }

  /** Selects the element `id` (null: none); the clip selection stays. */
  selectElement(id: string | null): void {
    if (id !== null) this.last = 'element';
    if (id === this.selectedElement) return;
    this.selectedElement = id;
    this.notify('selection');
  }

  /** Selects the clip `id` of the time line alone (null: none). */
  selectClip(id: string | null): void {
    this.select(id === null ? NO_SELECTION : { ...NO_SELECTION, clips: [id] });
  }

  /** Makes `selection` the time line's selection. */
  select(selection: TimelineSelection): void {
    if (selection.clips.length > 0) this.last = 'clip';
    if (JSON.stringify(selection) === JSON.stringify(this.selection)) return;
    this.selection = selection;
    this.notify('selection');
  }

  /** Sets the In and Out marks (no step of the history). */
  setInOut(marks: InOut): void {
    if (marks.in === this.marks.in && marks.out === this.marks.out) return;
    this.marks = marks;
    this.notify('project');
  }

  /**
   * The project with `change` made to it: its look marked as changed from its preset (or from the
   * default look) unless `look` is false (an edit of the time line only), and the time line's
   * element clips brought to a layout that changed.
   */
  private changed(
    base: StudioProject,
    change: Partial<StudioProject>,
    look: boolean,
  ): StudioProject {
    const next = { ...base, ...change };
    if (look && change.edited === undefined) next.edited = true;
    if (change.layout !== undefined && change.timeline === undefined) {
      next.timeline = reconcileElementClips(next.timeline, next.layout, base.layout);
    }
    return next;
  }

  /** Makes `change` one step of the history, called `label`. */
  commit(change: Partial<StudioProject>, label: string, look = true): void {
    this.draft = null;
    this.history.push(this.changed(this.history.current, change, look), label);
    this.dropMissingSelection();
    this.notify('project');
  }

  /** Shows `change` as an edit in progress (from the committed project, not the last preview). */
  preview(change: Partial<StudioProject>, look = true): void {
    this.draft = { project: this.changed(this.history.current, change, look), label: null };
    this.notify('project');
  }

  /**
   * Applies `edit` as one step of the history. A refusal changes nothing and is said in the status
   * line. An edit that only collapses or expands a group is no step (and is kept through undo).
   */
  edit(edit: Readonly<TimelineEdit>): EditOutcome {
    const base = this.history.current;
    const result = applyEdit(base.timeline, base.layout, edit, this.context());
    this.draft = null;
    if (!result.ok) {
      this.say(result.reason);
      this.notify('project');
      return result;
    }
    if (!result.history) {
      this.history.mapAll((project) => ({
        ...project,
        timeline: withCollapsed(project.timeline, result.timeline),
      }));
      this.say(null);
      this.notify('project');
      return { ok: true, label: result.label };
    }
    this.history.push({ ...base, timeline: result.timeline }, result.label);
    this.say(result.label);
    if (result.select !== undefined) this.select({ ...NO_SELECTION, clips: result.select });
    this.dropMissingSelection();
    this.notify('project');
    return { ok: true, label: result.label };
  }

  /**
   * Shows `edit` as an edit in progress (a drag), from the committed project; a refusal keeps the
   * last result shown, says why in the status line, and is returned.
   */
  previewEdit(edit: Readonly<TimelineEdit>): EditOutcome {
    const base = this.history.current;
    const result = applyEdit(base.timeline, base.layout, edit, this.context());
    if (!result.ok) {
      this.say(result.reason);
      return result;
    }
    this.draft = { project: { ...base, timeline: result.timeline }, label: result.label };
    this.say(result.label);
    this.notify('project');
    return { ok: true, label: result.label };
  }

  /** Ends the edit in progress as one step called `label`; nothing when none is in progress. */
  finish(label: string): void {
    const draft = this.draft;
    if (draft === null) return;
    this.draft = null;
    // What the video and its thumbnail are made of: the edited flag alone is no change.
    const made = (project: StudioProject): string =>
      JSON.stringify([
        project.layout,
        project.theme,
        project.scenes,
        project.timeline,
        project.thumbnail,
        project.thumbnailSource,
        project.youtube,
      ]);
    if (made(draft.project) === made(this.history.current)) {
      this.notify('project');
      return;
    }
    this.history.push(draft.project, draft.label ?? label);
    this.dropMissingSelection();
    this.notify('project');
  }

  /** Takes back the edit in progress (Esc); returns whether there was one. */
  cancel(): boolean {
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
      this.notify('project');
    }
    return label;
  }

  /** Forgets a selection the project no longer has (after an undo, a preset). */
  private dropMissingSelection(): void {
    const { layout, timeline } = this.history.current;
    if (
      this.selectedElement !== null &&
      !layout.elements.some((element) => element.id === this.selectedElement)
    ) {
      this.selectedElement = null;
    }
    const tracks = [...timeline.video, ...timeline.audio];
    const clips = new Set(tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
    const trackIds = new Set(tracks.map((track) => track.id));
    const groups = new Set(timeline.groups.map((group) => group.id));
    const selection = this.selection;
    const next: TimelineSelection = {
      clips: selection.clips.filter((id) => clips.has(id)),
      tracks: selection.tracks.filter((id) => trackIds.has(id)),
      group: selection.group !== null && groups.has(selection.group) ? selection.group : null,
      unit:
        selection.unit === null || selection.unit.some((id) => !clips.has(id))
          ? null
          : selection.unit,
    };
    if (JSON.stringify(next) !== JSON.stringify(selection)) this.selection = next;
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
