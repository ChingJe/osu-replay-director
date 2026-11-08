/**
 * The buttons and readouts the studio puts in the timeline's toolbar: Undo, Redo, Preview, the
 * HUD-at-cuts select and the video's length.
 */

import { el } from '../dom.ts';
import { Select } from '../ui/select.ts';
import { formatTenths } from '../ui/time-format.ts';
import type { StudioTools } from './timeline/toolbar.ts';
import { timelineEnd } from '@ord/core/edit';
import type { StudioState } from '../project/studio-state.ts';
import { toolButton } from './tool-button.ts';

/** What the tools do. */
export interface StudioToolActions {
  undo(): void;
  redo(): void;
  preview(): void;
}

export interface StudioToolbarParts {
  /** What the timeline's toolbar takes. */
  readonly tools: StudioTools;
  /** The tools drawn for the state as it is (undo and redo enabled or not, the length, the HUD select). */
  update(): void;
}

export function createStudioTools(
  state: StudioState,
  actions: StudioToolActions,
): StudioToolbarParts {
  const undo = toolButton('Undo', 'Undo', 'undo', actions.undo, 'Ctrl+Z', 'rotate-ccw');
  const redo = toolButton('Redo', 'Redo', 'redo', actions.redo, 'Ctrl+Shift+Z', 'rotate-cw');
  const preview = toolButton(
    'Preview',
    'Preview the whole video',
    'preview',
    actions.preview,
    'player.preview',
    'play',
  );
  const length = el('span', { class: 'studio-length', attrs: { 'data-studio': 'length' } });
  const setHud = (value: 'continue' | 'hide'): void =>
    state.commit({ timeline: { ...state.timeline, hudContinuity: value } }, 'HUD at cuts', false);
  const hud = new Select<'continue' | 'hide'>({
    label: 'HUD across cuts',
    prefix: 'HUD at cuts',
    name: 'studio-hud',
    small: true,
    options: [
      { value: 'continue', label: 'Continues' },
      { value: 'hide', label: 'Hides' },
    ],
    value: state.timeline.hudContinuity,
    onChange: setHud,
  });
  return {
    tools: {
      undo,
      redo,
      preview,
      hud: {
        element: hud.element,
        label: () => (state.timeline.hudContinuity === 'continue' ? 'Continues' : 'Hides'),
        toggle: () => setHud(state.timeline.hudContinuity === 'continue' ? 'hide' : 'continue'),
      },
      length,
    },
    update() {
      undo.disabled = state.undoLabel === null;
      redo.disabled = state.redoLabel === null;
      undo.dataset.tip = state.undoLabel === null ? 'Nothing to undo' : `Undo: ${state.undoLabel}`;
      redo.dataset.tip = state.redoLabel === null ? 'Nothing to redo' : `Redo: ${state.redoLabel}`;
      const end = timelineEnd(state.timeline);
      length.textContent = end <= 0 ? 'No video' : `Video ${formatTenths(end)}`;
      length.dataset.problem = String(end <= 0);
      hud.setValue(state.timeline.hudContinuity);
    },
  };
}
