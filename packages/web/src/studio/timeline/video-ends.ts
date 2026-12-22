/**
 * "Start video here" and "End video here": what the timeline's toolbar, the ruler's menu and the
 * keys call them, whether they can be done at a time, and doing them.
 */

import { lockedPastEnd, videoEndsRefusal } from '@ord/core/edit';
import type { VideoEnd } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import type { IconName } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { onFrame } from './axis.ts';

interface VideoEndCommand {
  readonly which: VideoEnd;
  /** The toolbar's button (`data-studio`) and the menu's item (`data-item`). */
  readonly name: string;
  readonly button: string;
  readonly item: string;
  readonly icon: IconName;
  readonly tip: string;
  /** The row of its key (none by default). */
  readonly shortcut: string;
}

export const VIDEO_ENDS: Readonly<Record<VideoEnd, VideoEndCommand>> = {
  start: {
    which: 'start',
    name: 'start-here',
    button: 'Start here',
    item: 'Start video here',
    icon: 'start-here',
    tip: 'Start the video at the playhead',
    shortcut: 'studio.startVideoHere',
  },
  end: {
    which: 'end',
    name: 'end-here',
    button: 'End here',
    item: 'End video here',
    icon: 'end-here',
    tip: 'End the video at the playhead (moves the Results card here)',
    shortcut: 'studio.endVideoHere',
  },
};

/** What the commands need of the timeline. */
export interface VideoEndsHost {
  readonly state: StudioState;
  readonly playhead: number;
  frameMs(): number;
  /** Moves the playhead to video time `ms`. */
  seek(ms: number): void;
}

/**
 * Starts or ends the video at the frame of video time `ms`. When the start is taken away the
 * playhead stays at its moment of the play, or goes to the first one left.
 */
export function videoEndHere(host: VideoEndsHost, which: VideoEnd, ms: number): void {
  const { state, playhead } = host;
  const at = onFrame(ms, host.frameMs());
  const plays = state.timeline.video.flatMap((track) =>
    track.clips.filter((clip) => clip.kind === 'playfield'),
  );
  const start = Math.min(...plays.map((clip) => clip.start));
  if (!state.edit({ op: which === 'start' ? 'startVideoAt' : 'endVideoAt', at }).ok) return;
  if (which === 'start' && playhead > start) host.seek(Math.max(start, playhead - (at - start)));
  const locked = lockedPastEnd(state.timeline);
  if (locked.length > 0) {
    const tracks = locked.length === 1 ? 'A locked track runs' : 'Locked tracks run';
    showToast(`${tracks} past the end of the video: ${locked.join(', ')}`, 'warning');
  }
}

/** The two buttons say why they do nothing with the playhead at video time `ms`. */
export function updateVideoEnds(
  buttons: ReadonlyMap<string, HTMLButtonElement>,
  state: StudioState,
  ms: number,
  frameMs: number,
): void {
  for (const { which, name, tip } of Object.values(VIDEO_ENDS)) {
    const button = buttons.get(name)!;
    const refusal = videoEndsRefusal(state.timeline, onFrame(ms, frameMs), which, frameMs);
    const says = refusal ?? tip;
    if (button.dataset.tip === says) continue;
    button.dataset.tip = says;
    if (refusal === null) button.removeAttribute('aria-disabled');
    else button.setAttribute('aria-disabled', 'true');
  }
}

/** The menu of the ruler at video time `ms`: the two commands, for that time. */
export function rulerMenu(host: VideoEndsHost, ms: number): DropdownItem[] {
  const frameMs = host.frameMs();
  return Object.values(VIDEO_ENDS).map(({ which, name, item, icon }) => {
    const refusal = videoEndsRefusal(host.state.timeline, onFrame(ms, frameMs), which, frameMs);
    return {
      name,
      label: item,
      icon,
      run: () => videoEndHere(host, which, ms),
      ...(refusal === null ? {} : { disabled: true, tip: refusal }),
    };
  });
}
