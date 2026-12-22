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
import { toastIfCutShort } from './cut-short.ts';
import { clipName } from './labels.ts';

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

/** The speed typed as `150`, `150 %` or `33,3`, as a ratio; NaN when the text is no number. */
export function parseSpeed(text: string): number {
  const typed = text.replace('%', '').replace(',', '.').trim();
  return typed === '' ? Number.NaN : Number(typed) / 100;
}

/** A speed as the dialog's field shows it: percent with two decimals. */
const percentText = (speed: number): string => String(+(speed * 100).toFixed(2));

/**
 * The speed the dialog's fields ask for. The Speed field shows two decimals only; the speed is
 * exact when it comes from the clip or from a length typed, so that the clip gets that very length.
 */
export class AskedSpeed {
  private exact: number;
  private readonly range: number;
  private readonly own: number;

  /** `range`: how much of its file the clip shows, ms; `speed`: its speed now. */
  constructor(range: number, speed: number) {
    this.range = range;
    this.own = speed;
    this.exact = speed;
  }

  /** The speed as a ratio; null when it is none a clip can have. */
  get ratio(): number | null {
    const { min, max } = CLIP_SPEED_LIMITS;
    // A length the dialog wrote for a speed at a limit gives a speed a hair past it.
    const shown = Number(percentText(this.exact)) / 100;
    return shown >= min && shown <= max ? Math.min(max, Math.max(min, this.exact)) : null;
  }

  /** The Speed field was typed in; gives what Duration shows for it, null to leave that field. */
  typeSpeed(text: string): string | null {
    this.exact = parseSpeed(text);
    return this.exact > 0 ? formatPrecise(this.range / this.exact) : null;
  }

  /** Duration was typed in while chained to Speed; gives what Speed shows, null to leave it. */
  typeLength(text: string): string | null {
    const length = parsePrecise(text);
    if (!(length > 0)) return null;
    // A length on the frame grid is seldom a whole number of ms: typed back as the field shows it,
    // it means the speed it was shown for, not one a hair beside it.
    const shown = [this.own, 1].find(
      (speed) => Math.abs(parsePrecise(formatPrecise(this.range / speed)) - length) < 1e-6,
    );
    this.exact = shown ?? this.range / length;
    return percentText(this.exact);
  }
}

/** Why the speed of the selected clips cannot be set; null when it can. */
export function speedBlock(state: StudioState): string | null {
  const places = clipPlaces(state.timeline);
  const clips = state.selected.clips.map((id) => places.get(id)?.clip);
  if (clips.length === 0) return 'Select a clip first';
  for (const clip of clips) {
    if (clip === undefined) return 'Select a clip first';
    const why = noSpeedReason(clip);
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
  const result = applyEdit(state.timeline, edit, state.editContext());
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
  if (!hasSpeed(first)) return;
  const linked = alone ? [] : state.timeline.links.filter((link) => link.clips.includes(first.id));
  const partners = linked
    .flatMap((link) => link.clips)
    .filter((id) => id !== first.id)
    .map((id) => places.get(id)?.clip)
    .filter((clip): clip is SpeedClip => clip !== undefined && hasSpeed(clip));
  const sounds = [first, ...partners].filter(
    (clip): clip is SpeedClip & { kind: 'media' } => clip.kind === 'media',
  );
  const startSpeed = speedOf(first);
  const startLength = clipEnd(first, state.timeline.clockRate) - first.start;
  const asked = new AskedSpeed(startLength * startSpeed, startSpeed);
  let chained = true;

  const dialog = openDialog({ title: 'Speed/Duration', name: 'clip-speed', size: 'sm' });
  const field = (name: string, value: string): HTMLInputElement =>
    el('input', {
      class: 'speed-dialog__field',
      attrs: { type: 'text', value, 'data-field': name, 'aria-label': name, spellcheck: 'false' },
    });
  const speedField = field('Speed', percentText(startSpeed));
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
    const speed = asked.ratio;
    if (speed === null) {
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
    const wanted = edit();
    warning.textContent = wanted.why ?? '';
    if (wanted.edit === null) return false;
    const result = trial(state, wanted.edit, first.id);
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
    const length = asked.typeSpeed(speedField.value);
    if (chained && length !== null) lengthField.value = length;
    refresh();
  });
  lengthField.addEventListener('input', () => {
    const speed = chained ? asked.typeLength(lengthField.value) : null;
    if (speed !== null) speedField.value = speed;
    refresh();
  });
  chain.addEventListener('click', () => {
    setChain(!chained);
    refresh();
  });
  pitch.addEventListener('change', refresh);
  cancel.addEventListener('click', () => dialog.close());
  ok.addEventListener('click', () => {
    const wanted = edit();
    if (wanted.edit === null) return;
    dialog.close();
    toastIfCutShort(state.edit(wanted.edit));
  });
  // Enter in a field applies, as OK does.
  for (const input of [speedField, lengthField]) {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !ok.disabled) ok.click();
    });
  }

  const who =
    state.selected.clips.length > 1 ? `${state.selected.clips.length} clips` : clipName(first);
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
