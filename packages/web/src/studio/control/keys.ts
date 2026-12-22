/**
 * The keys of the studio: what a key press does while the studio is open, in the order the
 * studio takes them (a dialog or a control that uses the key first, Esc, the workspaces, the
 * zoomed monitor, the timeline's keys, the studio's own actions), and Esc itself.
 */

import { matchTimelineKey } from '../../keys/shortcuts.ts';
import type { StudioAction } from '../../keys/shortcuts.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import { dialogHasKeys, popupOrControlUsesKey } from '../../keys/control-keys.ts';
import { studioKey } from './actions.ts';
import type { MonitorNudge } from '../monitor/monitor-nudge.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** What the studio's keys act on. */
export interface StudioKeysHost {
  /** Whether the studio is open. */
  isOpen(): boolean;
  readonly state: StudioState;
  readonly nudging: MonitorNudge;
  readonly workspaces: {
    readonly thumbnail: boolean;
    key(event: KeyboardEvent): boolean;
    escape(): void;
  };
  readonly zoom: { key(event: KeyboardEvent): boolean };
  readonly monitor: { readonly focused: boolean; cancel(): boolean };
  readonly timeline: {
    readonly dragging: boolean;
    readonly razorOn: boolean;
    cancel(): boolean;
    setRazor(on: boolean): void;
  };
  readonly preview: { readonly playing: boolean; pause(): void };
  act(action: StudioAction): void;
  runTimeline(action: TimelineAction, alone: boolean): void;
}

export class StudioKeys {
  private readonly h: StudioKeysHost;

  constructor(host: StudioKeysHost) {
    this.h = host;
  }

  key(event: KeyboardEvent): void {
    const target = event.target as Element | null;
    if (dialogHasKeys(target)) return;
    if (popupOrControlUsesKey(target, event.key)) {
      // The control acts on the key itself. Over the thumbnail, the player's own shortcuts on
      // the window must not act on it too: the playback under the workspace is paused and
      // hidden (Space on a button would start it, an arrow on a checkbox seek it). A field
      // typed into and a slider keep every key they use from them (a digit would set the
      // playback speed, an arrow jump a second and leave the slider where it was).
      // Shortcuts with Ctrl, Meta or Alt (export…) are not the field's: they go on.
      const entering =
        target?.matches?.('input, textarea') === true &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey;
      if (this.h.isOpen() && (this.h.workspaces.thumbnail || entering)) event.stopPropagation();
      return;
    }
    if (event.code === 'Escape' && this.escape()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (this.h.isOpen() && this.h.workspaces.key(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Space held over a zoomed monitor pans it.
    if (this.h.isOpen() && this.h.zoom.key(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const action = studioKey(event);
    // The arrows move the clips selected while the monitor has the keyboard (and some are
    // selected); anywhere else in the studio they are the timeline's keys: a frame, five with
    // Shift, an edit point. They are never the player's jumps there.
    const nudging =
      action?.type === 'nudge' && this.h.monitor.focused && this.h.state.selected.clips.length > 0;
    const timelineKey =
      this.h.isOpen() && !this.h.workspaces.thumbnail && !nudging ? matchTimelineKey(event) : null;
    if (timelineKey !== null && (action === null || action.type === 'nudge')) {
      this.h.nudging.end();
      if (this.h.state.dragging || this.h.timeline.dragging) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (
        event.repeat &&
        timelineKey.action.type !== 'frame' &&
        timelineKey.action.type !== 'nudge'
      ) {
        // Not left to the player's keys, which may have the same one.
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.h.runTimeline(timelineKey.action, timelineKey.alone);
      return;
    }
    if (action === null) return;
    if (action.type !== 'toggle' && (!this.h.isOpen() || this.h.workspaces.thumbnail)) return;
    // A nudge key that is not one of the timeline's has no other meaning in the studio.
    if (action.type === 'nudge' && !nudging) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (action.type === 'nudge' && this.h.nudging.active) {
      event.preventDefault();
      event.stopPropagation();
      this.h.act(action);
      return;
    }
    // Any other key ends a run of moves first.
    this.h.nudging.end();
    // While something is dragged, keys would change the project under the drag.
    if (this.h.state.dragging || this.h.timeline.dragging) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (
      event.repeat &&
      action.type !== 'undo' &&
      action.type !== 'redo' &&
      action.type !== 'nudge'
    ) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Delete acts on the timeline's clips.
    if (action.type === 'delete') {
      const timeline = matchTimelineKey(event);
      if (timeline !== null) {
        event.preventDefault();
        event.stopPropagation();
        this.h.runTimeline(timeline.action, timeline.alone);
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.h.act(action);
  }

  /**
   * Esc in the studio: cancels a drag, pauses the preview, drops the selection. With nothing to
   * cancel it does nothing, so that a press too many loses no work: it neither closes the studio
   * (E does) nor goes back to the library as the player's Esc does, and it never leaves
   * fullscreen (F11 does). Returns whether the key is taken from the player.
   */
  private escape(): boolean {
    if (this.h.isOpen() && this.h.workspaces.thumbnail) {
      this.h.workspaces.escape();
      return true;
    }
    if (this.h.nudging.cancel()) return true;
    if (this.h.monitor.cancel() || this.h.timeline.cancel()) return true;
    if (this.h.preview.playing) {
      this.h.preview.pause();
      return true;
    }
    if (!this.h.isOpen()) return false;
    const { state } = this.h;
    if (this.h.timeline.razorOn) {
      this.h.timeline.setRazor(false);
      return true;
    }
    if (state.hasSelection) {
      state.deselectAll();
      return true;
    }
    return true;
  }
}
