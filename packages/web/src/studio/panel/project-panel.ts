/** The property panel when nothing is selected: the project's skin and gameplay look, and its master mix. */

import { timelineEnd } from '@ord/core/edit';
import type { MasterBus } from '@ord/core/edit';
import { formatLength } from '../../ui/time-format.ts';
import { formatDb } from '../mixer/mixer-model.ts';
import type { PanelContext } from './context.ts';
import { button, head, infoRow, section, withFocusTip, withTip } from './parts.ts';
import { skinSection } from './skin-section.ts';

/**
 * "0.0 dB · Loudness -14 LUFS": the master volume, and the loudness the export normalises to
 * (or off). The volume is not applied while the loudness is: the target sets the final level.
 */
export function masterSummary(master: Readonly<MasterBus>): string {
  const loudness = master.normalize ? `${master.targetLufs} LUFS` : 'off';
  return `${formatDb(master.volumeDb)} dB · Loudness ${loudness}`;
}

/** The rows of the project. */
export function projectPanel(ctx: PanelContext): HTMLElement[] {
  const { timeline } = ctx.state;
  const end = timelineEnd(timeline);
  return [
    withFocusTip(
      head('Project', end <= 0 ? 'No video' : `Video ${formatLength(end)}`),
      'Select a clip, a group or a track to edit it.',
      'About the project panel',
    ),
    ...skinSection(ctx.state, ctx.defaults),
    section('Master'),
    withTip(
      infoRow(
        'Master',
        button(masterSummary(timeline.master), 'master-summary', () => ctx.openMixer(), 'ghost'),
      ),
      timeline.master.normalize
        ? 'The loudness sets the final level, so the master volume is not applied. Open the Mixer to change them.'
        : 'The master volume is applied to the whole mix. Open the Mixer to change it or to normalize the loudness.',
    ),
  ];
}
