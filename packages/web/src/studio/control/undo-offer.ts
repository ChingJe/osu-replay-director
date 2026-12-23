import type { ToastKind } from '../../messages.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { UNDO_OFFER_MS, showToast } from '../../ui/toast.ts';
import type { ToastOptions } from '../../ui/toast.ts';

export function offerUndo(
  state: StudioState,
  message: string,
  kind: ToastKind,
  options: Omit<ToastOptions, 'action' | 'actions'> = {},
): void {
  const made = state.undoStep;
  showToast(message, kind, {
    durationMs: UNDO_OFFER_MS,
    ...options,
    action: {
      label: 'Undo',
      // Only the step this made: after other edits Undo would take back something else.
      run: () => {
        if (state.undoStep === made) state.undo();
        else showToast('That step is not the last one any more, so Undo leaves it.', 'info');
      },
    },
  });
}
