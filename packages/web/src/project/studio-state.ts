/**
 * The state of the studio, without its DOM: the project being edited with its undo history, the
 * edit in progress (a drag shows live and becomes one step of the history when it ends, or is
 * taken back with Esc), and what is selected (an element of the layout; clips, tracks, a gap or a
 * transition of the time line). Everything that changes the project goes through here, so that
 * every edit can be undone and the views are told. Edits of the time line are `TimelineEdit`s
 * applied by `applyEdit`; a refused one leaves the project as it was and says why in the status
 * line.
 */

import { applyEdit, clipEnd, layoutAfterClipsLeft, reconcileElementClips } from '@ord/core/edit';
import type {
  AudioClip,
  EditContext,
  EditResult,
  EditTimeline,
  TimelineEdit,
  VideoClip,
} from '@ord/core/edit';
import { EditHistory } from './history.ts';
import { timelineWithCardBackgrounds } from './project.ts';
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
  if ('op' in input) return applyEdit(base.timeline, base.layout, input, context);
  let first: (EditResult & { ok: true }) | null = null;
  let timeline = base.timeline;
  for (const edit of input) {
    const next = applyEdit(timeline, base.layout, edit, context);
    if (!next.ok) return next;
    timeline = next.timeline;
    first ??= next;
  }
  return first === null ? { ok: false, reason: 'Nothing to change' } : { ...first, timeline };
}

export class StudioState {
  /** The project while an edit is in progress; null otherwise. */
  private draft: { project: StudioProject; label: string | null } | null = null;
  private selectedElement: string | null = null;
  private selection: TimelineSelection = NO_SELECTION;
  /** Which of the two was selected last: what Del acts on. */
  private last: 'element' | 'clip' = 'element';
  private message: string | null = null;
  /** How many edits were refused and how many drags or edits ended: panels draw again on each. */
  private refusals = 0;
  private endings = 0;
  private marks: InOut;
  private stored: StoredLoudness | null;
  private readonly listeners = new Set<(change: StudioChange) => void>();
  private context: EditContextSource;

  private history: EditHistory<StudioProject>;

  constructor(initial: StudioProject, context: EditContextSource) {
    this.history = new EditHistory(initial);
    this.marks = initial.inOut;
    this.stored = initial.loudness;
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
    this.stored = project.loudness;
    this.dropMissingSelection();
    this.notify('project');
  }

  /**
   * Replaces the project of the current step with `project` (the same project fitted to a play
   * that its last step changed), keeping the history: an undo goes back to the project as it was
   * before the step, and a redo to the fitted one.
   */
  refit(project: StudioProject): void {
    this.draft = null;
    this.history.replaceCurrent(project);
    this.marks = project.inOut;
    this.stored = project.loudness;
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

  /** The project with the marks and the measured loudness it has now (they are no step of the history). */
  private withMarks(project: StudioProject): StudioProject {
    if (project.inOut === this.marks && project.loudness === this.stored) return project;
    return { ...project, inOut: this.marks, loudness: this.stored };
  }

  /**
   * Whether the element or something of the timeline (clips, tracks, a gap or a transition) was
   * selected last (null: nothing is selected).
   */
  get lastSelected(): 'element' | 'clip' | null {
    const timeline = this.hasSelection;
    if (this.last === 'clip' && timeline) return 'clip';
    if (this.selectedElement !== null) return 'element';
    return timeline ? 'clip' : null;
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

  /** Says `message` in the status line (null clears it). */
  say(message: string | null): void {
    if (message === this.message) return;
    this.message = message;
    this.notify('message');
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

  /**
   * Selects nothing, neither an element of the layout nor anything of the time line (a click on
   * an empty place, Esc): what the inspector shows is then the project.
   */
  deselectAll(): void {
    const hadElement = this.selectedElement !== null;
    this.selectedElement = null;
    if (!hasAnySelected(this.selection)) {
      if (hadElement) this.notify('selection');
      return;
    }
    this.selection = NO_SELECTION;
    this.notify('selection');
  }

  /** Makes `selection` (what it does not name is not selected) the time line's selection. */
  select(partial: Partial<TimelineSelection>): void {
    const selection = { ...NO_SELECTION, ...partial };
    if (hasAnySelected(selection)) this.last = 'clip';
    if (JSON.stringify(selection) === JSON.stringify(this.selection)) return;
    this.selection = selection;
    this.notify('selection');
  }

  /**
   * Sets the In and Out marks (no step of the history). `live` while they are dragged: the views
   * follow but nothing is saved until `commitInOut`.
   */
  setInOut(marks: InOut, live = false): void {
    if (marks.in === this.marks.in && marks.out === this.marks.out) return;
    this.marks = marks;
    this.notify(live ? 'selection' : 'project');
  }

  /** Keeps the loudness measured for the mix of the video with the project (no step of the history). */
  setLoudness(loudness: StoredLoudness): void {
    this.stored = loudness;
    this.notify('stored');
  }

  /** Keeps the marks as they are (a drag of them ended). */
  commitInOut(): void {
    this.notify('project');
  }

  /**
   * The project with `change` made to it: its look marked as changed from its layout preset (or from the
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
      next.timeline = reconcileElementClips(
        next.timeline,
        next.layout,
        base.layout,
        this.context().facts.appears,
      );
    }
    return next;
  }

  /**
   * Makes `change` one step of the history, called `label`. With `cardScenes`, the background
   * clips under the cards are set from those scenes' card templates (what applying a layout
   * preset's look does), after the elements follow the layout.
   */
  commit(
    change: Partial<StudioProject>,
    label: string,
    look = true,
    cardScenes?: StudioProject['scenes'],
  ): void {
    this.draft = null;
    const base = this.history.current;
    const next = this.changed(base, change, look);
    if (cardScenes !== undefined) {
      next.timeline = timelineWithCardBackgrounds(next.timeline, cardScenes);
    }
    this.history.push(next, label);
    this.dropMissingSelection();
    this.notify('project');
    const note = change.layout === undefined ? null : keyedNote(base, this.history.current);
    if (note !== null) this.say(note);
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
  edit(edit: EditInput): EditOutcome {
    const base = this.history.current;
    const result = applyInput(base, edit, this.context());
    if (!result.ok) {
      this.refuse(result.reason);
      return result;
    }
    this.draft = null;
    if (!result.history) {
      this.history.mapAll((project) => ({
        ...project,
        timeline: withCollapsed(project.timeline, result.timeline),
      }));
      this.say(null);
      this.notify('project');
      return { ok: true, label: result.label };
    }
    // An element that lost its last clip is no longer in the video: the layout says so too.
    const layout = layoutAfterClipsLeft(base.layout, base.timeline, result.timeline);
    this.history.push({ ...base, layout, timeline: result.timeline }, result.label);
    this.say(result.label);
    if (result.select !== undefined) this.selectResult(result.select, result.timeline);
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

  /** Ends the edit in progress as one step called `label`; nothing when none is in progress. */
  finish(label: string): void {
    const draft = this.draft;
    this.endings++;
    if (draft === null) {
      // Nothing was shown (the drag's edits were all refused): the fields show what the project has.
      this.notify('status');
      return;
    }
    this.draft = null;
    // What the video and its thumbnail are made of: the edited flag alone is no change.
    const made = (project: StudioProject): string =>
      JSON.stringify([
        project.layout,
        project.theme,
        project.scenes,
        project.timeline,
        project.thumbnail,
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

  /** Forgets a selection the project no longer has (after an undo, a layout preset). */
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

/**
 * Says which clips keep a keyframed turn or opacity after the layout changed those of their
 * element (the layout's value goes only into properties without keyframes); null when none.
 */
function keyedNote(before: StudioProject, after: StudioProject): string | null {
  const was = new Map(before.layout.elements.map((element) => [element.id, element]));
  let kept = 0;
  for (const element of after.layout.elements) {
    const old = was.get(element.id);
    if (old === undefined) continue;
    const turned = old.rotation !== element.rotation;
    const faded = old.opacity !== element.opacity;
    if (!turned && !faded) continue;
    for (const track of after.timeline.video) {
      for (const clip of track.clips) {
        const own =
          (clip.kind === 'element' && clip.elementId === element.id) ||
          (clip.kind === 'playfield' && element.type === 'playfield');
        if (!own) continue;
        const { transform } = clip;
        if (
          (turned && transform.rotation.keys.length > 0) ||
          (faded && transform.opacity.keys.length > 0)
        ) {
          kept++;
        }
      }
    }
  }
  return kept === 0
    ? null
    : `${kept} clip${kept === 1 ? ' keeps its' : 's keep their'} keyframed turn or opacity: the layout's value does not reach it`;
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
