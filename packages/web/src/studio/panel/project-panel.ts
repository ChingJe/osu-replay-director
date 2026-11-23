/**
 * The property panel when nothing is selected: the project. A summary of how the time line is cut
 * (the cards, the failure, the music, as they are now), the In and Out marks,
 * what the export mixes, and the keys the studio answers to.
 */

import { DEFAULT_TIMELINE_RULES, timelineEnd, timelineRulesOf } from '@ord/core/edit';
import type { CardRule, MasterBus } from '@ord/core/edit';
import { shortcutLabel } from '../../keys/shortcuts.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import { formatDb } from '../mixer/mixer-model.ts';
import { trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { actions, button, head, infoRow, note, section, withFocusTip, withTip } from './parts.ts';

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
    `${key('common.shortcuts')} lists them all.`,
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
    withFocusTip(
      head('Project', end <= 0 ? 'No video' : `Video ${formatLength(end)}`),
      'Select a clip, a group or a track to edit it.',
      'About the project panel',
    ),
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
    withTip(
      section('In and Out'),
      'Loop plays between them; the export dialog can write only that part.',
    ),
    infoRow('In', marks.in === null ? 'not set' : formatTenths(marks.in)),
    infoRow('Out', marks.out === null ? 'not set' : formatTenths(marks.out)),
    actions(
      button('Set In', 'set-in', () => set('in')),
      button('Set Out', 'set-out', () => set('out')),
      button('Clear', 'clear-marks', () => state.setInOut({ in: null, out: null }), 'ghost'),
    ),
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
    withTip(
      section('What the export mixes'),
      'The export mixes every track that is not muted. Solo is for the preview only.',
    ),
  ];
  timeline.audio.forEach((track, index) => {
    rows.push(
      infoRow(
        `${trackLabel('audio', index)} ${track.name}`.trim(),
        track.muted
          ? 'muted — not in the video'
          : `${track.clips.filter((clip) => !clip.disabled).length} clips, ${track.volumeDb.toFixed(1)} dB`,
      ),
    );
  });
  rows.push(section('Keys'), note(keysSummary()));
  return rows;
}
