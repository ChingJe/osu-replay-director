/**
 * The property panel when nothing is selected: the project. A summary of how the time line is cut
 * (the cards, the failure, the music, as they are now), the HUD across cuts, the In and Out marks,
 * what the export mixes, and the keys the studio answers to.
 */

import { DEFAULT_TIMELINE_RULES, timelineEnd, timelineRulesOf } from '@ord/core/edit';
import type { CardRule, MasterBus } from '@ord/core/edit';
import { shortcutLabel } from '../../keys/shortcuts.ts';
import { Select } from '../../ui/select.ts';
import { formRow } from '../../ui/options-form.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import { formatDb } from '../mixer/mixer-model.ts';
import { trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { actions, button, head, infoRow, note, section } from './parts.ts';

/** The keys the studio answers to most, as they are now (the key preset and the rebound keys). */
function keysSummary(): string {
  const key = (id: string): string => shortcutLabel(id);
  return [
    `${key('studio.split')} split`,
    `${key('studio.delete')} delete`,
    `${key('studio.markIn')} / ${key('studio.markOut')} set In and Out`,
    `${key('studio.snap')} snap`,
    `${key('studio.link')} link`,
    `${key('studio.group')} group`,
    'Ctrl+Z undo',
    '? lists them all.',
  ].join(' · ');
}

const card = (rule: CardRule): string => (rule.enabled ? formatLength(rule.duration) : 'off');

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
  const { state } = ctx;
  const { timeline, project } = state;
  const rules = timelineRulesOf(timeline, DEFAULT_TIMELINE_RULES);
  const end = timelineEnd(timeline);
  const marks = project.inOut;
  const set = (which: 'in' | 'out'): void => {
    // The playhead as it is now: the panel is not drawn again when the playhead moves.
    const at = Math.round(ctx.playheadNow() / ctx.frameMs) * ctx.frameMs;
    const next = { ...state.project.inOut, [which]: at };
    if (next.in !== null && next.out !== null && next.in >= next.out) {
      state.say('The In point must come before the Out point');
      return;
    }
    state.setInOut(next);
  };
  const rows: HTMLElement[] = [
    head('Project', end <= 0 ? 'No video' : `Video ${formatLength(end)}`),
    infoRow(
      'Tracks',
      `${timeline.video.length} video, ${timeline.audio.length} audio, ${timeline.groups.length} ${
        timeline.groups.length === 1 ? 'group' : 'groups'
      }`,
    ),
    section('How the video is cut'),
    infoRow('Player card', card(rules.intro.playerCard)),
    infoRow('Beatmap card', card(rules.intro.beatmapCard)),
    infoRow('Results', card(rules.outro.results)),
    infoRow(
      'Failure',
      `${rules.failure.style} effect ${formatLength(rules.failure.effectMs)}, then the results`,
    ),
    infoRow(
      'Music',
      `${rules.intro.music === 'preview' ? 'preview under the cards' : 'none under the cards'}, ${rules.outro.music === 'continue' ? 'plays on under the results of a passed play' : 'stops at the results'}`,
    ),
    formRow(
      'HUD at cuts',
      new Select<'continue' | 'hide'>({
        label: 'HUD across cuts',
        name: 'project-hud',
        small: true,
        options: [
          { value: 'continue', label: 'Continues' },
          { value: 'hide', label: 'Hides' },
        ],
        value: timeline.hudContinuity,
        onChange: (value) =>
          state.commit({ timeline: { ...timeline, hudContinuity: value } }, 'HUD at cuts', false),
      }).element,
    ),
    note(
      'Select a clip, a group or a track to change them. The cards, the failure and the music are clips on the timeline.',
    ),
    section('In and Out'),
    infoRow('In', marks.in === null ? 'not set' : formatTenths(marks.in)),
    infoRow('Out', marks.out === null ? 'not set' : formatTenths(marks.out)),
    actions(
      button('Set In', 'set-in', () => set('in')),
      button('Set Out', 'set-out', () => set('out')),
      button('Clear', 'clear-marks', () => state.setInOut({ in: null, out: null }), 'ghost'),
    ),
    note('Loop plays between them; the export dialog can write only that part.'),
    section('Master'),
    infoRow(
      'Master',
      button(masterSummary(timeline.master), 'master-summary', () => ctx.openMixer(), 'ghost'),
    ),
    note(
      timeline.master.normalize
        ? 'The loudness sets the final level, so the master volume is not applied. Open the Mixer to change them.'
        : 'The master volume is applied to the whole mix. Open the Mixer to change it or to normalize the loudness.',
    ),
    section('What the export mixes'),
  ];
  timeline.audio.forEach((track, index) => {
    const group = timeline.groups.find((entry) => entry.id === track.group);
    const silent = track.muted || (group?.kind === 'audio' && group.muted);
    rows.push(
      infoRow(
        `${trackLabel('audio', index)} ${track.name}`.trim(),
        silent
          ? 'muted — not in the video'
          : `${track.clips.filter((clip) => !clip.disabled).length} clips, ${track.volumeDb.toFixed(1)} dB`,
      ),
    );
  });
  rows.push(
    note('The export mixes every track that is not muted. Solo is for the preview only.'),
    section('Keys'),
    note(keysSummary()),
  );
  return rows;
}
