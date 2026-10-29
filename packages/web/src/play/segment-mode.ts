/**
 * The player's segments mode (T): choosing the parts of the play that go into the video and what
 * plays between them. It puts the editor on the timeline (`SegmentTimeline`), its tools above it
 * (in, out, split, delete, snapping, undo and redo), the transition popover on the chips
 * (`TransitionPopover`), the output panel beside the picture (`OutputPanel`), and plays the
 * previews of a transition or of the whole video (`ProgramPreview`). Normal playback still shows
 * the whole play; while the mode is on, a skipped part is shown greyed out.
 *
 * The segments live as long as the playback; `settings` gives the program they make, for an
 * export.
 */

import { DEFAULT_TRANSITION, buildProgram } from '@ord/core';
import type {
  PlayExtent,
  ProcessedBeatmap,
  ProgramSettings,
  ProgramTimeline,
  Segment,
} from '@ord/core';
import { el } from '../dom.ts';
import type { SegmentAction } from '../keys/shortcuts.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { icon } from '../ui/icons.ts';
import { createSwitch } from '../ui/switch.ts';
import { tipKeyAttrs } from '../ui/tooltip.ts';
import type { TipKey } from '../ui/tooltip.ts';
import type { ToastKind } from '../ui/toast.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import { OutputPanel, SCENE_NAMES } from './output-panel.ts';
import type { PreviewSpeed } from './output-panel.ts';
import type { PlayerPanel } from './player-panel.ts';
import type { ControlledSession, FrameOverride } from './playback-controller.ts';
import { ProgramPreview } from './program-preview.ts';
import { SegmentEditorState, segmentIndexAt, segmentLetter } from './segment-edit.ts';
import type { EditResult, SegmentState } from './segment-edit.ts';
import { segmentKey } from './segment-keys.ts';
import { SegmentTimeline } from './segment-timeline.ts';
import type { SnapTarget } from './segment-timeline.ts';
import { MARKER_LABELS } from '../playback/timeline-markers.ts';
import type { MarkersContent } from './timeline-markers-view.ts';
import { TransitionPopover } from './transition-popover.ts';
import { played, transitionLabel } from './transition-labels.ts';

/** What the mode uses of the playback controller. */
export interface SegmentController {
  readonly current: {
    readonly session: ControlledSession;
    readonly renderer: { setHudShown(shown: boolean): void };
  } | null;
  readonly hudHidden: boolean;
  readonly speed: number;
  seekTo(time: number): void;
  scrubStart(): void;
  scrub(time: number): void;
  scrubEnd(): void;
  setOverride(override: FrameOverride<ControlledSession> | null): void;
  endOverride(): void;
}

export interface SegmentModeConfig {
  /** The playback screen, marked `data-segments` while the mode is on; the panel goes in it. */
  readonly screen: HTMLElement;
  /** The element the picture is in. */
  readonly stage: HTMLElement;
  readonly panel: PlayerPanel;
  readonly controller: SegmentController;
  readonly range: TimelineRange;
  readonly play: PlayExtent;
  readonly beatmap: ProcessedBeatmap;
  readonly markers: MarkersContent;
  /** The program's other choices: the intro, the outro, the failure screen, the HUD's default. */
  readonly program: Omit<ProgramSettings, 'segments'>;
  /** The segments to start from (those of the playback this one replaces); null for none. */
  readonly initial: SegmentState | null;
  setMuted(muted: boolean): void;
  ensureAudio(): void;
  /** Whether the window is full screen (the player's Esc then leaves it first). */
  isFullScreen(): boolean;
  toast(message: string, kind?: ToastKind): void;
}

/** A transition's preview shows this much of each segment around it, video ms. */
const TRANSITION_PREVIEW_MS = 1800;

export class SegmentMode {
  private readonly config: SegmentModeConfig;
  private readonly state: SegmentEditorState;
  private readonly timeline: SegmentTimeline;
  private readonly popover: TransitionPopover;
  private readonly output: OutputPanel;
  private readonly preview: ProgramPreview;
  private readonly button: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly deleteButton: HTMLButtonElement;
  private readonly skippedTag: HTMLElement;
  private readonly lifetime = new AbortController();
  private on = false;
  private snap = true;
  private previewSpeed: PreviewSpeed = 4;

  constructor(config: SegmentModeConfig) {
    this.config = config;
    const { range, play } = config;
    this.state = new SegmentEditorState(
      { start: play.start, end: Math.min(range.end, play.end) },
      config.initial ?? { segments: [], hudContinuity: config.program.hudContinuity },
    );
    this.timeline = new SegmentTimeline(
      {
        range,
        state: this.state,
        clockRate: play.clockRate,
        snapTargets: this.fixedSnapTargets(),
        snapEnabled: () => this.snap,
        playhead: () => this.time(),
        seek: (time) => config.controller.seekTo(time),
        scrub: {
          scrubStart: () => config.controller.scrubStart(),
          scrub: (time) => config.controller.scrub(time),
          scrubEnd: () => config.controller.scrubEnd(),
        },
        changed: (result) => this.changed(result),
        openTransition: (index, chip) => this.popover.toggle(index, chip),
      },
      config.panel.timeline,
      config.panel.track,
    );
    this.popover = new TransitionPopover({
      state: this.state,
      clockRate: play.clockRate,
      changed: (result) => this.changed(result),
      preview: (index) => this.previewTransition(index),
      closed: () => this.timeline.setOpenChip(null),
    });
    document.body.append(this.popover.element);
    this.output = new OutputPanel({
      state: this.state,
      program: () => this.programs(),
      previewSpeed: this.previewSpeed,
      preview: () => this.previewWhole(),
      setPreviewSpeed: (speed) => {
        this.previewSpeed = speed;
      },
      changed: (result) => this.changed(result),
      showSegment: (index) => {
        this.state.select(index);
        const segment = this.state.segments[index];
        if (segment) config.controller.seekTo(segment.start);
        this.changed();
      },
      openTransition: (index) => {
        const chip = this.chip(index);
        if (chip) this.popover.toggle(index, chip);
        this.timeline.setOpenChip(this.popover.openIndex);
      },
    });
    config.screen.append(this.output.element);
    this.preview = new ProgramPreview(
      {
        stage: config.stage,
        setHudShown: (shown) =>
          config.controller.current?.renderer.setHudShown(shown && !config.controller.hudHidden),
        setMuted: (muted) => config.setMuted(muted),
        ensureAudio: () => config.ensureAudio(),
        playbackSpeed: () => config.controller.speed,
        sceneName: (clip) => SCENE_NAMES[clip.scene],
        now: () => performance.now(),
      },
      () => config.controller.endOverride(),
    );
    this.skippedTag = el('div', {
      class: 'seg-skipped-tag',
      text: 'Skipped part · not in the video',
    });
    config.stage.append(this.skippedTag);

    const tool = (
      label: string,
      kbd: TipKey,
      tip: string,
      name: string,
      action: () => void,
    ): HTMLButtonElement => {
      const button = el('button', {
        class: 'btn btn--ghost btn--sm',
        text: label,
        attrs: { type: 'button', 'data-tip': tip, ...tipKeyAttrs(kbd), 'data-segments': name },
      });
      button.addEventListener('click', action);
      return button;
    };
    this.deleteButton = tool('Delete', 'Del', 'Delete the selected segment', 'delete', () =>
      this.act('delete'),
    );
    this.undoButton = tool('↶ Undo', 'Ctrl+Z', 'Undo', 'undo', () => this.act('undo'));
    this.redoButton = tool('↷', 'Ctrl+Shift+Z', 'Redo', 'redo', () => this.act('redo'));
    const tools = el('div', { class: 'seg-tools', attrs: { 'data-segments': 'tools' } }, [
      el('span', { class: 'timeline-markers__label', text: 'Segments' }),
      tool('In', { shortcut: 'player.segmentIn' }, 'Set the in point at the playhead', 'in', () =>
        this.act('in'),
      ),
      tool(
        'Out',
        { shortcut: 'player.segmentOut' },
        'Set the out point at the playhead',
        'out',
        () => this.act('out'),
      ),
      tool(
        'Split',
        { shortcut: 'player.segmentSplit' },
        'Split the segment at the playhead',
        'split',
        () => this.act('split'),
      ),
      this.deleteButton,
      el('span', { class: 'toolbar__sep' }),
      createSwitch({
        label: 'Snap to markers, breaks, objects',
        checked: true,
        name: 'segment-snap',
        onChange: (checked) => {
          this.snap = checked;
          config.toast(checked ? 'Snapping on' : 'Snapping off');
        },
      }),
      el('span', { class: 'toolbar__sep' }),
      this.undoButton,
      this.redoButton,
    ]);
    this.button = el(
      'button',
      {
        class: 'btn btn--ghost',
        attrs: {
          type: 'button',
          'aria-pressed': 'false',
          'aria-label': 'Segments',
          'data-tip': 'Choose the parts of the replay that go into the video',
          'data-tip-shortcut': 'player.segments',
          'data-player': 'segments',
        },
      },
      [icon('scissors'), el('span', { class: 'seg-button__label', text: 'Segments' })],
    );
    this.button.addEventListener('click', () => this.toggle());
    config.panel.attachSegments({
      tools,
      chipLane: this.timeline.chipLane,
      layer: this.timeline.layer,
      ruler: this.timeline.ruler,
      button: this.button,
    });
    config.panel.onTime((time) => this.showSkipped(time));
    // On the document as the key bubbles up: after a popover or panel of the player has taken
    // the keys it handles (Esc closing it, say), and before the player's own shortcuts on the
    // window, which the mode's keys are kept from.
    document.addEventListener('keydown', (event) => this.key(event), {
      signal: this.lifetime.signal,
    });
    this.changed();
  }

  get active(): boolean {
    return this.on;
  }

  /** The program of the segments as they are now, with the other choices it was given. */
  settings(): ProgramSettings {
    return {
      ...this.config.program,
      hudContinuity: this.state.hudContinuity,
      segments: this.state.segments.map((segment) => ({
        ...segment,
        transition: { ...segment.transition },
      })),
    };
  }

  /** The segments and the HUD across cuts as they are now, for a playback that replaces this one. */
  saved(): SegmentState {
    return { segments: this.settings().segments, hudContinuity: this.state.hudContinuity };
  }

  toggle(): void {
    this.on = !this.on;
    this.config.screen.toggleAttribute('data-segments', this.on);
    this.button.setAttribute('aria-pressed', String(this.on));
    if (!this.on) {
      this.config.controller.endOverride();
      this.popover.close();
      this.state.clearPendingIn();
    }
    this.timeline.setActive(this.on);
    this.changed({
      changed: false,
      message: this.on
        ? 'Segments: choose the parts of the replay that go into the video'
        : 'Segments closed',
    });
  }

  destroy(): void {
    this.lifetime.abort();
    this.config.panel.onTime(null);
    this.timeline.destroy();
    this.popover.destroy();
    this.preview.destroy();
  }

  // ---- Actions ---------------------------------------------------------------------------

  private time(): number {
    return this.config.controller.current?.session.time ?? this.config.range.start;
  }

  private act(action: SegmentAction): void {
    const { state } = this;
    switch (action) {
      case 'toggle':
        this.toggle();
        return;
      case 'in':
        this.changed(state.setIn(this.time()));
        return;
      case 'out':
        this.changed(state.setOut(this.time()));
        return;
      case 'split':
        this.changed(state.split(this.time()));
        return;
      case 'delete':
        this.changed(state.remove());
        return;
      case 'preview':
        this.previewWhole();
        return;
      case 'undo':
      case 'redo': {
        const message = action === 'undo' ? state.undo() : state.redo();
        if (message !== null) this.changed({ changed: true, message });
        return;
      }
    }
  }

  /** Shows the segments as they are now, and tells the user what `result` says. */
  private changed(result?: EditResult): void {
    if (result?.message) this.config.toast(result.message);
    this.timeline.render();
    this.timeline.setOpenChip(this.popover.openIndex);
    const open = this.popover.openIndex;
    if (open !== null) this.popover.refresh(this.chip(open));
    if (this.on) this.output.render();
    const { state } = this;
    this.undoButton.disabled = state.undoLabel === null;
    this.undoButton.dataset.tip = state.undoLabel ? `Undo: ${state.undoLabel}` : 'Undo';
    this.redoButton.disabled = state.redoLabel === null;
    this.redoButton.dataset.tip = state.redoLabel ? `Redo: ${state.redoLabel}` : 'Redo';
    this.deleteButton.disabled = state.selected === null;
    this.showSkipped(this.time());
  }

  private chip(index: number): HTMLElement | null {
    return this.timeline.chipLane.querySelector<HTMLElement>(`[data-transition="${index}"]`);
  }

  private showSkipped(time: number): void {
    const { segments } = this.state;
    const skipped =
      this.on && !this.preview.running && segments.length > 0 && segmentIndexAt(segments, time) < 0;
    this.config.stage.toggleAttribute('data-skipped', skipped);
  }

  private fixedSnapTargets(): SnapTarget[] {
    const { beatmap, markers, range, play } = this.config;
    const targets: SnapTarget[] = [
      { time: play.start, label: 'Replay start' },
      { time: Math.min(range.end, this.config.play.end), label: 'Replay end' },
    ];
    for (const marker of markers.markers) {
      targets.push({ time: marker.time, label: `${MARKER_LABELS[marker.kind]} marker` });
    }
    if (markers.failTime !== null) targets.push({ time: markers.failTime, label: 'Fail' });
    for (const period of beatmap.breaks) {
      targets.push({ time: period.startTime, label: 'Break start' });
      targets.push({ time: period.endTime, label: 'Break end' });
    }
    for (const object of beatmap.hitObjects) {
      targets.push({ time: object.time, label: 'Object start' });
      if (object.endTime > object.time) targets.push({ time: object.endTime, label: 'Object end' });
    }
    return targets;
  }

  // ---- Previews --------------------------------------------------------------------------

  private programs(): { edited: ProgramTimeline; whole: ProgramTimeline } {
    const settings = this.settings();
    return {
      edited: buildProgram(settings, this.config.play),
      whole: buildProgram({ ...settings, segments: [] }, this.config.play),
    };
  }

  private startPreview(
    timeline: ProgramTimeline,
    speed: number,
    label: string,
    done: string,
  ): void {
    const { controller } = this.config;
    this.popover.close();
    controller.endOverride();
    const returnTo = this.time();
    const preview = this.preview;
    const override: FrameOverride<ControlledSession> = {
      frame: (session) => preview.frame(session),
      end: () => {
        preview.end();
        this.showSkipped(this.time());
      },
    };
    controller.setOverride(override);
    preview.start({
      timeline,
      speed,
      label,
      returnTo,
      progress: (videoMs) => this.output.setProgress(videoMs),
      finished: () => this.config.toast(done),
    });
    this.showSkipped(returnTo);
  }

  private previewWhole(): void {
    const speed = this.previewSpeed;
    this.startPreview(
      this.programs().edited,
      speed,
      `Previewing the whole video at ${speed}×`,
      'Preview finished',
    );
  }

  /** Plays the transition after segment `index` with a little of the segments around it. */
  private previewTransition(index: number): void {
    const before = this.state.segments[index];
    const after = this.state.segments[index + 1];
    if (!before || !after) return;
    const { play } = this.config;
    const plays = played(before, after, play.clockRate);
    // A crossfade lasts at most as long as the shorter segment: enough of each is kept that the
    // preview's is as long as the video's.
    const shown =
      plays.kind === 'crossfade'
        ? Math.max(TRANSITION_PREVIEW_MS, plays.duration)
        : TRANSITION_PREVIEW_MS;
    const around = shown * play.clockRate;
    const parts: Segment[] = [
      { ...before, start: Math.max(before.start, before.end - around) },
      {
        start: after.start,
        end: Math.min(after.end, after.start + around),
        transition: { ...DEFAULT_TRANSITION },
      },
    ];
    const settings = this.settings();
    const timeline = buildProgram(
      {
        ...settings,
        segments: parts,
        intro: {
          ...settings.intro,
          playerCard: { ...settings.intro.playerCard, enabled: false },
          beatmapCard: { ...settings.intro.beatmapCard, enabled: false },
        },
        outro: { ...settings.outro, results: { ...settings.outro.results, enabled: false } },
        failure: { ...settings.failure, showCard: false },
      },
      play,
    );
    const label = transitionLabel(before.transition, plays);
    this.startPreview(
      timeline,
      1,
      `Previewing ${label} · ${segmentLetter(index)} → ${segmentLetter(index + 1)}`,
      'Transition preview finished',
    );
  }

  // ---- Keys ------------------------------------------------------------------------------

  private key(event: KeyboardEvent): void {
    const target = event.target as Element | null;
    // An open modal dialog (the shortcut list, say) has the keys, Esc included, whether or not
    // it keeps them from the screen behind it.
    if (target?.closest?.('dialog') || document.querySelector('dialog[open]')) return;
    // A focused control keeps the keys it uses (a slider its arrows, a field what is typed);
    // the others still work, so that T, I and O act with the focus on a slider.
    if (target?.closest?.('select, .menu') || controlUsesKey(target, event.key)) return;
    if (event.code === 'Escape' && this.escape()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const action = segmentKey(event);
    if (action === null) return;
    // While an edge or a new segment is dragged, only Esc (above) acts: an edit, an undo or
    // closing the mode would change the list under the drag, which then commits over it.
    if (this.timeline.dragging) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (action !== 'toggle' && (!this.on || this.preview.running)) return;
    if (event.repeat && action !== 'undo' && action !== 'redo') return;
    event.preventDefault();
    event.stopPropagation();
    this.act(action);
  }

  /**
   * Esc in the mode: cancels a drag, stops a preview, closes the transition popover, drops a
   * pending in point or the selection. With nothing to cancel it does nothing: it neither leaves
   * the mode (T does) nor goes back to the library as the player's Esc does, so that a press
   * too many loses no work; in fullscreen it still leaves fullscreen. Returns whether the key is
   * taken from the player.
   */
  private escape(): boolean {
    if (this.timeline.cancelDrag()) return true;
    if (this.preview.running) {
      this.config.controller.endOverride();
      return true;
    }
    if (this.popover.openIndex !== null) {
      this.popover.close();
      return true;
    }
    if (!this.on) return false;
    if (this.state.clearPendingIn()) {
      this.changed({ changed: false, message: 'In point cleared' });
      return true;
    }
    if (this.state.selected !== null) {
      this.state.select(null);
      this.changed();
      return true;
    }
    return !this.config.isFullScreen();
  }
}
