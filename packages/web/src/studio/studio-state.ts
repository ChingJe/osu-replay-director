/**
 * The state of the studio, without its DOM: the project being edited with its undo history, the
 * edit in progress (a drag shows live and becomes one step of the history when it ends, or is
 * taken back with Esc), and what is selected (an element of the layout, a clip of the time
 * line). Everything that changes the project goes through here, so that every edit can be undone
 * and the views are told.
 */

import { pruneSpans } from '@ord/core';
import type { Timeline, VideoLayout } from '@ord/core';
import { EditHistory } from './history.ts';
import type { StudioProject } from './project.ts';

/** What the views are told: the project changed (`project`) or only the selection did. */
export type StudioChange = 'project' | 'selection';

export class StudioState {
  /** The project while an edit is in progress; null otherwise. */
  private draft: StudioProject | null = null;
  private selectedElement: string | null = null;
  private selectedClip: string | null = null;
  /** Which of the two was selected last: what Del acts on. */
  private last: 'element' | 'clip' = 'element';
  private readonly listeners = new Set<(change: StudioChange) => void>();

  private history: EditHistory<StudioProject>;

  constructor(initial: StudioProject) {
    this.history = new EditHistory(initial);
  }

  /**
   * Starts again from `project`, without the history (a kept project fitted to the play it
   * belongs to: undoing back to one the program cannot be made of would break the studio).
   */
  reset(project: StudioProject): void {
    this.draft = null;
    this.history = new EditHistory(project);
    this.dropMissingSelection();
    this.notify('project');
  }

  /** Whether the element or the clip selected was selected last (null: neither is). */
  get lastSelected(): 'element' | 'clip' | null {
    if (this.last === 'clip' && this.selectedClip !== null) return 'clip';
    if (this.selectedElement !== null) return 'element';
    return this.selectedClip === null ? null : 'clip';
  }

  /** The project as shown: with the edit in progress, if any. */
  get project(): StudioProject {
    return this.draft ?? this.history.current;
  }

  get layout(): VideoLayout {
    return this.project.layout;
  }

  get timeline(): Timeline {
    return this.project.timeline;
  }

  /** The project as last committed (what is saved). */
  get committed(): StudioProject {
    return this.history.current;
  }

  /** Every project an undo or redo can bring back (and the one shown). */
  get projects(): StudioProject[] {
    return [...this.history.states, ...(this.draft === null ? [] : [this.draft])];
  }

  get dragging(): boolean {
    return this.draft !== null;
  }

  get element(): string | null {
    return this.selectedElement;
  }

  get clip(): string | null {
    return this.selectedClip;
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

  /** Selects the element `id` (null: none); the clip selection stays. */
  selectElement(id: string | null): void {
    if (id !== null) this.last = 'element';
    if (id === this.selectedElement) return;
    this.selectedElement = id;
    this.notify('selection');
  }

  /** Selects the clip `id` of the time line (null: none). */
  selectClip(id: string | null): void {
    if (id !== null) this.last = 'clip';
    if (id === this.selectedClip) return;
    this.selectedClip = id;
    this.notify('selection');
  }

  /**
   * The project with `change` made to it: its look marked as changed from its preset (or from
   * the default look) unless `look` is false (an edit of the time line only), and the time line's spans kept to the elements and scenes of the
   * layout.
   */
  private changed(
    base: StudioProject,
    change: Partial<StudioProject>,
    look: boolean,
  ): StudioProject {
    const next = { ...base, ...change };
    if (look && change.edited === undefined) next.edited = true;
    if (change.layout !== undefined || change.timeline !== undefined) {
      next.timeline = pruneSpans(next.timeline, next.layout.elements);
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
    this.draft = this.changed(this.history.current, change, look);
    this.notify('project');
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
    if (made(draft) === made(this.history.current)) {
      this.notify('project');
      return;
    }
    this.history.push(draft, label);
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
    if (
      this.selectedClip !== null &&
      !timeline.clips.some((clip) => clip.id === this.selectedClip)
    ) {
      this.selectedClip = null;
    }
  }
}
