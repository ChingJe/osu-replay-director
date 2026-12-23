/** The property panel when nothing is selected: the project's intro skip, and its master mix. */

import { timelineEnd } from '@ord/core/edit';
import { createSwitch } from '../../ui/switch.ts';
import { formRow } from '../../ui/options-form.ts';
import type { MasterBus } from '@ord/core/edit';
import { tipWhenClipped } from '../../ui/clipped-tip.ts';
import { formatLength } from '../../ui/time-format.ts';
import { formatDb } from '../mixer/mixer-model.ts';
import type { PanelContext } from './context.ts';
import { button, head, infoRow, section, withFocusTip, withTip } from './parts.ts';

/**
 * "0.0 dB · Loudness -14 LUFS": the master volume, and the loudness the export normalises to
 * (or off). The volume is not applied while the loudness is: the target sets the final level.
 */
export function masterSummary(master: Readonly<MasterBus>): string {
  const loudness = master.normalize ? `${master.targetLufs} LUFS` : 'off';
  return `${formatDb(master.volumeDb)} dB · Loudness ${loudness}`;
}

/** The button that opens the Mixer, with the master's summary (cut short in a narrow panel). */
function masterButton(ctx: PanelContext, master: Readonly<MasterBus>): HTMLElement {
  const text = masterSummary(master);
  const node = button(text, 'master-summary', () => ctx.openMixer(), 'ghost');
  tipWhenClipped(node, text);
  return node;
}

/** The Skip intro row: where the replay starts is the project's, a step of its history. */
function skipIntroRow(ctx: PanelContext): HTMLElement {
  const { state } = ctx;
  const line = formRow(
    'Skip intro',
    createSwitch({
      label: 'Skip intro',
      stateText: { on: '', off: '' },
      name: 'project-skipIntro',
      checked: state.committed.skipIntro,
      onChange: (skipIntro) => state.commit({ skipIntro }, 'Skip intro'),
    }),
    'project:skipIntro',
  );
  line.classList.add('studio-row--switch');
  return withTip(
    line,
    'Starts the gameplay where the skip button would go, when the beatmap has an intro to skip.',
  );
}

/** The website's data of the project: nothing while there is nothing to say of it. */
function websiteRows(ctx: PanelContext): HTMLElement[] {
  const line = ctx.websiteLine('project', ctx.videoNeeds());
  return line === null ? [] : [section('Website data'), line];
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
    skipIntroRow(ctx),
    ...websiteRows(ctx),
    section('Master'),
    withTip(
      infoRow('Master', masterButton(ctx, timeline.master)),
      timeline.master.normalize
        ? 'The loudness sets the final level, so the master volume is not applied. Open the Mixer to change them.'
        : 'The master volume is applied to the whole mix. Open the Mixer to change it or to normalize the loudness.',
    ),
  ];
}
