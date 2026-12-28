/** The property panel when nothing is selected: the project's intro skip, and its master mix. */

import { timelineEnd } from '@ord/core/edit';
import { createSwitch } from '../../ui/switch.ts';
import { formRow } from '../../ui/options-form.ts';
import type { MasterBus } from '@ord/core/edit';
import { tipWhenClipped } from '../../ui/clipped-tip.ts';
import { formatLength } from '../../ui/time-format.ts';
import { websiteTime } from '../../project/website-hint.ts';
import { formatDb } from '../mixer/mixer-model.ts';
import type { PanelContext } from './context.ts';
import { replaysRows } from './play-rows.ts';
import { actions, button, head, infoRow, section, withFocusTip, withTip } from './parts.ts';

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

const KEEP_TIP =
  'The preview and every export use the data as it is now, also offline. It is saved in the project.';
const NOTHING_TIP = 'There is no website data to keep yet.';
const UPDATE_TIP = 'Asks the osu! website again and keeps the new data';

function keepRow(ctx: PanelContext): HTMLElement {
  const { keeper } = ctx;
  const nothing = !keeper.on && !keeper.available;
  const keeping = keeper.busy === 'keeping';
  const line = formRow(
    'Keep as it is',
    createSwitch({
      label: 'Keep as it is',
      stateText: { on: '', off: '' },
      name: 'project-keepWebsite',
      checked: keeper.on || keeping,
      // While it is at work it takes no new keeping, so the switch must not look as if it had.
      disabled: keeping || (!keeper.on && (keeper.busy !== null || keeper.loading || nothing)),
      onChange: (on) => keeper.setKeep(on),
    }),
    'project:keepWebsite',
  );
  line.classList.add('studio-row--switch');
  return withTip(line, nothing && !keeper.loading ? NOTHING_TIP : KEEP_TIP);
}

function updateRow(ctx: PanelContext): HTMLElement {
  const { keeper } = ctx;
  const label = keeper.busy === 'updating' ? 'Updating…' : 'Update now';
  const update = button(label, 'website-update', () => keeper.update());
  update.disabled = keeper.busy !== null || !keeper.connected;
  update.dataset.focusKey = 'project:updateWebsite';
  // The tip is the row's: a button that is off has no hover of its own.
  return withTip(actions(update), UPDATE_TIP);
}

function websiteRows(ctx: PanelContext): HTMLElement[] {
  const { keeper } = ctx;
  return [
    section('Website data'),
    keepRow(ctx),
    infoRow('Data of', keeper.dataOf === null ? '—' : websiteTime(keeper.dataOf)),
    ...(keeper.on ? [updateRow(ctx)] : []),
  ];
}

/** The rows of the project. */
export function projectPanel(ctx: PanelContext): HTMLElement[] {
  const { timeline } = ctx.state;
  const end = timelineEnd(timeline);
  const line = ctx.websiteLine('project', () => [{ section: 'project', needs: ctx.videoNeeds() }]);
  return [
    withFocusTip(
      head('Project', end <= 0 ? 'No video' : `Video ${formatLength(end)}`),
      'Select a clip, a group or a track to edit it.',
      'About the project panel',
    ),
    ...(line === null ? [] : [line]),
    skipIntroRow(ctx),
    ...replaysRows(ctx),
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
