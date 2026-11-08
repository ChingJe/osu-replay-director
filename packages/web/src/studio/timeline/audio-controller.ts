/**
 * The volume points of the audio clips as a whole: which one is selected (Delete removes it) and
 * what a double-click on a clip does (adds a point there, at the level the line has, so the line
 * does not jump). Everything that changes the project is an edit through the studio state.
 */

import { clipDuration, clipPlaces } from '@ord/core/edit';
import type { AudioClip } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { onFrame } from './axis.ts';
import { lineDbAt, pointTimeAt } from './audio-model.ts';
import type { PointSelection } from './audio-view.ts';

/** What the controller needs of the timeline. */
export interface AudioControllerHost {
  readonly state: StudioState;
  frameMs(): number;
  /** The video time at a pointer's x. */
  timeAt(clientX: number): number;
  /** Draws the timeline again. */
  render(): void;
}

export class AudioController {
  /** The volume point selected; null for none. */
  selection: PointSelection | null = null;
  private readonly host: AudioControllerHost;

  constructor(host: AudioControllerHost) {
    this.host = host;
  }

  /** Selects the point a node stands for (and its clip). */
  select(node: HTMLElement): PointSelection {
    const selection = { clip: node.dataset.pointClip!, point: node.dataset.point! };
    this.selection = selection;
    this.host.state.select({ clips: [selection.clip] });
    this.host.render();
    return selection;
  }

  /** Forgets the selected point (a press somewhere else). */
  clear(): void {
    if (this.selection === null) return;
    this.selection = null;
    this.host.render();
  }

  /** Drops a selection the project no longer has. */
  refresh(): void {
    const selection = this.selection;
    if (selection === null) return;
    const clip = clipPlaces(this.host.state.timeline).get(selection.clip)?.clip as
      AudioClip | undefined;
    if (clip === undefined || !clip.volume.some((point) => point.id === selection.point)) {
      this.selection = null;
    }
  }

  /** A double-click on an audio clip's strip: adds a point there; false when it is not on one. */
  doubleClick(event: MouseEvent): boolean {
    // By position: the first press may have drawn the timeline again (the event's target is then the grid).
    const stack = document.elementsFromPoint(event.clientX, event.clientY);
    if (stack.some((item) => item.matches('.tl-fade, .tl-vpoint, .tl-edge'))) return false;
    const node = stack.find((item): item is HTMLElement => item.matches('.tl-clip[data-kind]'));
    if (node === undefined || node.closest('[data-lane-kind="audio"]') === null) return false;
    const { state } = this.host;
    const { timeline } = state;
    const clip = clipPlaces(timeline).get(node.dataset.clip!)?.clip as AudioClip | undefined;
    if (clip === undefined || !('volume' in clip)) return false;
    const time = onFrame(this.host.timeAt(event.clientX), this.host.frameMs());
    const rel = Math.min(clipDuration(clip, timeline.clockRate), Math.max(0, time - clip.start));
    const at = pointTimeAt(clip, rel, timeline.clockRate);
    const outcome = state.edit({
      op: 'volumePoint',
      clip: clip.id,
      action: { kind: 'add', at, db: lineDbAt(clip.volume, at) },
    });
    if (!outcome.ok) return true;
    const after = clipPlaces(state.timeline).get(clip.id)?.clip as AudioClip | undefined;
    const added = after?.volume.find((point) => Math.abs(point.at - at) < 1e-6);
    this.selection = added === undefined ? null : { clip: clip.id, point: added.id };
    this.host.render();
    return true;
  }

  /** Deletes the selected point (Delete); false when none is selected. */
  deleteSelected(): boolean {
    const selection = this.selection;
    if (selection === null) return false;
    this.host.state.edit({
      op: 'volumePoint',
      clip: selection.clip,
      action: { kind: 'remove', point: selection.point },
    });
    this.selection = null;
    this.host.render();
    return true;
  }
}
