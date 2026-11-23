/**
 * The timeline actions that belong to the studio rather than to the timeline's own edits: stepping
 * a frame, going to the ends or an edit point, playing and pausing, the In and Out marks, looping,
 * saving (and saving as, renaming), selecting and deselecting everything.
 */

import { timelineEnd } from '@ord/core/edit';
import { STUDIO_SHORTCUTS, matchShortcut } from '../keys/shortcuts.ts';
import type { KeyPress, StudioAction } from '../keys/shortcuts.ts';
import type { TimelineAction } from '../keys/timeline-keys.ts';
import type { StudioController } from './studio-config.ts';
import {
  canDelete,
  canHide,
  deleteElement,
  elementName,
  updateElement,
} from '../project/layout-edit.ts';
import type { StudioState } from '../project/studio-state.ts';
import { neighbourEditPoint, selectableClips } from './timeline/edit-points.ts';
import { openSpeedDialog } from './timeline/speed-dialog.ts';

export interface StudioActionHost {
  readonly state: StudioState;
  readonly controller: Pick<StudioController, 'pause' | 'playPause' | 'playing'>;
  /** The project's frame length, ms. */
  readonly frameMs: number;
  /** The playhead, video ms. */
  readonly videoTime: number;
  seek(ms: number): void;
  toggleLoop(): void;
  /** Fits the monitor's picture (back from a zoom). */
  fitMonitor(): void;
  /** Gives the screen to the panel under the pointer, or back. */
  maximize(): void;
  /** Switches the timeline panel between its Timeline and Mixer tabs. */
  toggleMixer(): void;
  /** Writes the project at once. */
  save(): void;
  /** Asks for a name and saves the project as a new version. */
  saveAs(): void;
  /** Asks for a new name for the version. */
  renameProject(): void;
}

/** Runs `action` when it is the studio's; false when it is for the timeline. */
export function runStudioAction(action: TimelineAction, host: StudioActionHost): boolean {
  const { state, controller, frameMs } = host;
  switch (action.type) {
    case 'frame':
      host.seek(Math.round(host.videoTime / frameMs + action.frames) * frameMs);
      return true;
    case 'goTo':
      host.seek(action.where === 'start' ? 0 : timelineEnd(state.timeline));
      return true;
    case 'editPoint': {
      const at = neighbourEditPoint(state.timeline, host.videoTime, action.direction);
      if (at !== null) host.seek(at);
      return true;
    }
    case 'selectAll':
      state.select({ clips: selectableClips(state.timeline) });
      return true;
    case 'shuttle':
      if (action.direction === 'reverse') {
        // The player cannot run backward: J steps one frame back.
        state.say('Playing backward is not available: J steps one frame back');
        host.seek(Math.max(0, host.videoTime - frameMs));
      } else if (action.direction === 'pause') controller.pause();
      else if (!controller.playing) controller.playPause();
      return true;
    case 'mark': {
      const at = Math.round(host.videoTime / frameMs) * frameMs;
      const marks = { ...state.project.inOut, [action.which]: at };
      if (marks.in !== null && marks.out !== null && marks.in >= marks.out) {
        state.say('The In point must come before the Out point');
        return true;
      }
      state.setInOut(marks);
      return true;
    }
    case 'goToMark': {
      const at = state.project.inOut[action.which];
      if (at === null) state.say(`There is no ${action.which === 'in' ? 'In' : 'Out'} point`);
      else host.seek(at);
      return true;
    }
    case 'save':
      host.save();
      return true;
    case 'saveAs':
      host.saveAs();
      return true;
    case 'renameProject':
      host.renameProject();
      return true;
    case 'deselect':
      state.deselectAll();
      return true;
    case 'clearMark':
      state.setInOut(
        action.which === 'both'
          ? { in: null, out: null }
          : { ...state.project.inOut, [action.which]: null },
      );
      return true;
    case 'loop':
      host.toggleLoop();
      return true;
    case 'maximize':
      host.maximize();
      return true;
    case 'monitorFit':
      host.fitMonitor();
      return true;
    case 'mixerTab':
      host.toggleMixer();
      return true;
    case 'speed':
      openSpeedDialog(state, false);
      return true;
    default:
      return false;
  }
}

/** The studio's action of a key press: its table's keys, and Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y. */
export function studioKey(press: KeyPress): StudioAction | null {
  if (press.ctrlKey && !press.metaKey && !press.altKey) {
    if (press.code === 'KeyZ') return { type: press.shiftKey ? 'redo' : 'undo' };
    if (press.code === 'KeyY' && !press.shiftKey) return { type: 'redo' };
    return null;
  }
  return matchShortcut(STUDIO_SHORTCUTS, press)?.action ?? null;
}

/**
 * Delete on the selected element: an element of the user's own is deleted, a built-in one is
 * hidden (nothing for one that is hidden already, or when none is selected).
 */
export function deleteSelectedElement(state: StudioState): void {
  const element = state.layout.elements.find((entry) => entry.id === state.element);
  if (element === undefined) return;
  if (canDelete(element)) {
    state.commit(
      { layout: deleteElement(state.layout, element.id) },
      `Delete ${elementName(element)}`,
    );
  } else if (canHide(element) && element.visible) {
    state.commit(
      { layout: updateElement(state.layout, element.id, { visible: false }) },
      `Hide ${elementName(element)}`,
    );
  }
}
