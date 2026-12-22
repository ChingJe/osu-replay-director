/**
 * What a timeline action of a key or a button does: the tool, split, delete, enable, nudge, snap,
 * link, group, collapse and zoom actions, and starting or ending the video at the playhead, each
 * handed to the edit that makes it (`actions.ts`, `video-ends.ts`) or to the part of the timeline
 * that owns the state it changes.
 */

import { onFrame } from './axis.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import type { StudioState } from '../../project/studio-state.ts';
import {
  cutAllTracks,
  deleteSelection,
  groupSelection,
  nudgeSelection,
  splitSelection,
  toggleCollapse,
  toggleEnabled,
  toggleLink,
  ungroupSelection,
} from './actions.ts';
import type { PanelView } from './panel-tabs.ts';
import { videoEndHere } from './video-ends.ts';

/** What the actions need of the timeline: its state, and the parts that hold the view's own state. */
export interface ActionHost {
  readonly state: StudioState;
  /** The tab the panel shows. */
  readonly view: PanelView;
  /** The playhead, video ms. */
  readonly playhead: number;
  frameMs(): number;
  /** Moves the playhead to video time `ms`. */
  seek(ms: number): void;
  setRazor(on: boolean): void;
  toggleSnap(): void;
  zoom(mode: 'in' | 'out' | 'fit'): void;
  /** Deletes the keyframes or the curve points selected; false when none is. */
  deleteSelectedKeys(): boolean;
  /** The new group's name is typed at once. */
  startRenaming(id: string): void;
}

/** Runs `action`; false when the timeline does not handle it. */
export function runAction(host: ActionHost, action: TimelineAction, alone: boolean): boolean {
  const { state } = host;
  // The Mixer tab hides the clips: their keys (Delete, split, nudge…) must not act on them unseen.
  if (host.view === 'mixer') {
    state.say('The timeline’s keys work on the Timeline tab');
    return true;
  }
  switch (action.type) {
    case 'tool':
      host.setRazor(action.tool === 'razor');
      return true;
    case 'split':
      splitSelection(state, onFrame(host.playhead, host.frameMs()), alone);
      return true;
    case 'splitAll':
      cutAllTracks(state, onFrame(host.playhead, host.frameMs()));
      return true;
    case 'videoEnd':
      videoEndHere(host, action.which, host.playhead);
      return true;
    case 'delete': {
      const transition = state.selected.transition;
      if (transition !== null) {
        if (state.edit({ op: 'removeTransition', transition }).ok) state.select({});
        return true;
      }
      if (host.deleteSelectedKeys()) return true;
      const gap = state.selected.gap;
      if (gap !== null) state.edit({ op: 'closeGap', track: gap.track, at: gap.start });
      else deleteSelection(state, action.ripple, alone);
      return true;
    }
    case 'toggleEnabled':
      toggleEnabled(state, alone);
      return true;
    case 'nudge':
      nudgeSelection(state, action.frames, alone);
      return true;
    case 'snap':
      host.toggleSnap();
      return true;
    case 'link':
      toggleLink(state);
      return true;
    case 'group': {
      const id = groupSelection(state);
      if (id !== null) host.startRenaming(id);
      return true;
    }
    case 'ungroup':
      ungroupSelection(state);
      return true;
    case 'collapse':
      toggleCollapse(state);
      return true;
    case 'zoom':
      host.zoom(action.mode);
      return true;
    default:
      return false;
  }
}
