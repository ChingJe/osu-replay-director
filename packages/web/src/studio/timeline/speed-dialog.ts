/**
 * The Speed/Duration dialog of a video's or a sound-file's clip (right-click, Ctrl+R): the
 * speed in percent and the length, chained (changing one changes the other) or apart (the speed
 * changes and the clip keeps its length, showing more or less of its file), and, for sound,
 * whether the pitch stays. The dialog applies nothing until OK; its warning comes from running the
 * edit on a copy, so it says what the edit itself will do (a clip cut short by the next clip or by
 * the end of its file, a refusal).
 */

import {
  applyEdit,
  clipEnd,
  clipPlaces,
  CLIP_SPEED_LIMITS,
  hasSpeed,
  noSpeedReason,
  speedOf,
} from '@ord/core/edit';
import type { AudioClip, EditTimeline, SpeedClip, TimelineEdit, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { openDialog } from '../../ui/dialog.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { clipName, elementNames } from './labels.ts';

/** What the toast says when a speed change left a clip shorter than asked. */
export const CUT_SHORT_TOAST = 'The clip ends where the next clip or its file ends';

/** `1:05.250`: a length as the dialog's field shows it. */
export function formatPrecise(ms: number): string {
  const total = Math.round(Math.max(0, ms));
  const minutes = Math.floor(total / 60_000);
  const rest = total - minutes * 60_000;
  return `${minutes}:${String(Math.floor(rest / 1000)).padStart(2, '0')}.${String(rest % 1000).padStart(3, '0')}`;
}

/** The ms of `1:05.250`, `65.25` or `1:02:03`; NaN when the text is no time. */
export function parsePrecise(text: string): number {
  const match = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:\.\d+)?)$/.exec(text.trim());
  if (match === null) return Number.NaN;
  const [, hours, minutes, seconds] = match;
  return ((Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * 60 + Number(seconds)) * 1000;
}

/** Why the speed of the selected clips cannot be set; null when it can. */
export function speedBlock(state: StudioState): string | null {
  const places = clipPlaces(state.timeline);
  const clips = state.selected.clips.map((id) => places.get(id)?.clip);
  if (clips.length === 0) return 'Select a clip first';
  for (const clip of clips) {
    if (clip === undefined) return 'Select a clip first';
    const why = noSpeedReason(state.layout, clip);
    if (why !== null) return why;
  }
  return null;
}

/** The result of `edit` on a copy of the project: the clip `id` as it would be, and whether it is cut short. */
function trial(
  state: StudioState,
  edit: TimelineEdit,
  id: string,
): { clip: VideoClip | AudioClip | undefined; cutShort: boolean; problem: string | null } {
  const result = applyEdit(state.timeline, state.layout, edit, state.editContext());
  if (!result.ok) return { clip: undefined, cutShort: false, problem: result.reason };
  const clip = clipPlaces(result.timeline as EditTimeline).get(id)?.clip;
  return { clip, cutShort: result.cutShort === true, problem: null };
}

/**
 * Opens the dialog for the selected clips (the first is the one shown). `alone`: only the
 * selected clips change, not what they are linked to. Says why in the status line when the speed
 * cannot be set.
 */
export function openSpeedDialog(state: StudioState, alone: boolean): void {
  const blocked = speedBlock(state);
  if (blocked !== null) {
    state.say(blocked);
    return;
  }
  const ids = [...state.selected.clips];
  const places = clipPlaces(state.timeline);
  const first = places.get(ids[0]!)!.clip;
  if (!hasSpeed(state.layout, first)) return;
  const linked = alone ? [] : state.timeline.links.filter((link) => link.clips.includes(first.id));
  const partners = linked
    .flatMap((link) => link.clips)
    .filter((id) => id !== first.id)
    .map((id) => places.get(id)?.clip)
    .filter((clip): clip is SpeedClip => clip !== undefined && hasSpeed(state.layout, clip));
  const sounds = [first, ...partners].filter(
    (clip): clip is SpeedClip & { kind: 'media' } => clip.kind === 'media',
  );
  const startSpeed = speedOf(first);
  const startLength = clipEnd(first, state.timeline.clockRate) - first.start;
  const range = startLength * startSpeed;
  let chained = true;

  const dialog = openDialog({ title: 'Speed/Duration', name: 'clip-speed', size: 'sm' });
  const field = (name: string, value: string): HTMLInputElement =>
    el('input', {
      class: 'speed-dialog__field',
      attrs: { type: 'text', value, 'data-field': name, 'aria-label': name, spellcheck: 'false' },
    });
  const speedField = field('Speed', String(+(startSpeed * 100).toFixed(2)));
  const lengthField = field('Duration', formatPrecise(startLength));
  const chain = el('button', {
    class: 'speed-dialog__chain',
    attrs: { type: 'button', 'data-chain': 'true', 'aria-pressed': 'true' },
  });
  const pitch = el('input', { attrs: { type: 'checkbox', 'data-field': 'pitch' } });
  pitch.checked = sounds[0]?.keepPitch ?? true;
  const warning = el('div', { class: 'speed-dialog__warning', attrs: { 'data-warning': 'true' } });
  const ok = el('button', {
    class: 'btn btn--primary',
    text: 'OK',
    attrs: { type: 'button', 'data-action': 'confirm' },
  });
  const cancel = el('button', {
    class: 'btn',
    text: 'Cancel',
    attrs: { type: 'button', 'data-action': 'cancel' },
  });

  const setChain = (on: boolean): void => {
    chained = on;
    chain.replaceChildren(icon(on ? 'link' : 'unlink'));
    chain.setAttribute('aria-pressed', String(on));
    chain.title = on ? 'Speed and duration are linked' : 'Speed and duration are separate';
    chain.setAttribute('aria-label', chain.title);
  };
  setChain(true);

  /** The edit the fields ask for; null (with the reason in `why`) when they are not valid. */
  const edit = (): { edit: TimelineEdit | null; why: string | null } => {
    const percent = Number(speedField.value.replace(',', '.').replace('%', ''));
    const speed = percent / 100;
    if (!(speed >= CLIP_SPEED_LIMITS.min - 1e-9 && speed <= CLIP_SPEED_LIMITS.max + 1e-9)) {
      return {
        edit: null,
        why: `Speed is from ${CLIP_SPEED_LIMITS.min * 100}% to ${CLIP_SPEED_LIMITS.max * 100}%.`,
      };
    }
    const length = parsePrecise(lengthField.value);
    if (!chained && !(length > 0)) return { edit: null, why: 'Type a duration like 0:12.500.' };
    return {
      edit: {
        op: 'setClipSpeed',
        clips: ids,
        speed,
        mode: chained ? 'chained' : { duration: length },
        ...(sounds.length > 0 ? { keepPitch: pitch.checked } : {}),
        alone,
      },
      why: null,
    };
  };

  const check = (): boolean => {
    const asked = edit();
    warning.textContent = asked.why ?? '';
    if (asked.edit === null) return false;
    const result = trial(state, asked.edit, first.id);
    if (result.problem !== null) {
      warning.textContent = result.problem;
      return false;
    }
    if (result.cutShort && result.clip !== undefined) {
      const length = clipEnd(result.clip, state.timeline.clockRate) - result.clip.start;
      warning.textContent = `Another clip or the end of the file is in the way: the clip will be cut to ${formatPrecise(length)}.`;
    }
    return true;
  };
  const refresh = (): void => {
    ok.disabled = !check();
  };

  speedField.addEventListener('input', () => {
    const speed = Number(speedField.value.replace(',', '.')) / 100;
    if (chained && speed > 0) lengthField.value = formatPrecise(range / speed);
    refresh();
  });
  lengthField.addEventListener('input', () => {
    const length = parsePrecise(lengthField.value);
    if (chained && length > 0) speedField.value = String(+((range / length) * 100).toFixed(2));
    refresh();
  });
  chain.addEventListener('click', () => {
    setChain(!chained);
    refresh();
  });
  pitch.addEventListener('change', refresh);
  cancel.addEventListener('click', () => dialog.close());
  ok.addEventListener('click', () => {
    const asked = edit();
    if (asked.edit === null) return;
    dialog.close();
    const outcome = state.edit(asked.edit);
    if (outcome.ok && outcome.cutShort === true) showToast(CUT_SHORT_TOAST, 'warning');
  });
  // Enter in a field applies, as OK does.
  for (const input of [speedField, lengthField]) {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !ok.disabled) ok.click();
    });
  }

  const who =
    state.selected.clips.length > 1
      ? `${state.selected.clips.length} clips`
      : clipName(first, elementNames(state.layout));
  dialog.body.append(
    el('div', { class: 'speed-dialog__who' }, [
      `${who}${partners.length > 0 ? ' and its linked sound' : ''}`,
    ]),
    el('div', { class: 'speed-dialog__grid' }, [
      el('span', { text: 'Speed' }),
      el('span', { class: 'speed-dialog__input' }, [speedField, el('em', { text: '%' })]),
      chain,
      el('span', { text: 'Duration' }),
      lengthField,
    ]),
    ...(sounds.length > 0
      ? [el('label', { class: 'speed-dialog__pitch' }, [pitch, ' Maintain audio pitch'])]
      : []),
    warning,
  );
  dialog.footer.append(cancel, ok);
  refresh();
  speedField.focus();
  speedField.select();
}
