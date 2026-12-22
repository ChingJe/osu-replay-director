/**
 * The strips of the mixer's audio tracks: the name, M and S, the fader with its meter and the level
 * typed in a box, and, on a track that has game sound, the three stem faders (Music, Hitsounds,
 * Effects) with the line that says which clips they act on. A strip draws what the time line says
 * and edits it through the studio state (one step per gesture).
 */

import type { AudioTrack, EditTimeline } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { attachScrub } from '../../ui/number-scrub.ts';
import { Fader } from './fader.ts';
import { Meter } from './meter.ts';
import {
  STEM_SCALE,
  TRACK_SCALE,
  formatDb,
  gameClips,
  parseDb,
  scopeText,
  spread,
  stemChange,
  stemTargets,
} from './mixer-model.ts';

/** The stems the faders edit, with their field in a clip's `stems`. */
const STEM_FADERS = [
  ['musicDb', 'Music', 'Music'],
  ['hitsoundsDb', 'Hitsounds', 'Hitsounds'],
  ['effectsDb', 'Effects', 'Effects'],
] as const;

export interface StripHost {
  readonly state: StudioState;
  solo(): ReadonlySet<string>;
  toggleSolo(track: string): void;
}

/** What a level box edits: the same as the fader over it. */
export interface LevelBoxConfig {
  /** The level now, dB. */
  value(): number;
  /** Shows a level while the box is dragged. */
  live(db: number): void;
  /** The drag ended: one step of the history. */
  end(): void;
  /** The drag was taken back (Esc). */
  cancel(): void;
  /** A level was typed. */
  set(db: number): void;
}

/** A box a level is typed in (Enter or leaving it sets it) or dragged in, as the inspector's number fields are. */
export function levelBox(
  name: string,
  label: string,
  config: LevelBoxConfig,
): { element: HTMLElement; show(text: string, disabled: boolean): void } {
  const input = el('input', {
    class: 'mx-db',
    attrs: { type: 'text', spellcheck: 'false', 'aria-label': label, 'data-field': name },
  });
  input.addEventListener('change', () => {
    const db = parseDb(input.value);
    if (db !== null) config.set(db);
    input.blur();
  });
  input.addEventListener('keydown', (event) => {
    // The studio's keys are not for a field being typed in.
    event.stopPropagation();
    if (event.key === 'Enter') input.blur();
  });
  attachScrub(
    input,
    {
      perPixel: 0.1,
      min: TRACK_SCALE.min,
      max: TRACK_SCALE.max,
      decimals: 1,
      read: () => config.value(),
      live: (db) => config.live(db),
      end: () => config.end(),
      cancel: () => config.cancel(),
    },
    (db) => config.set(db),
  );
  return {
    element: input,
    show: (text, disabled) => {
      input.disabled = disabled;
      if (document.activeElement !== input) input.value = text;
    },
  };
}

/** One audio track's strip. */
export class TrackStrip {
  readonly element: HTMLElement;
  readonly meter: Meter;
  /** Every fader of the strip (the track's and the stems'): the mixer fits them to its height. */
  readonly faders: Fader[] = [];
  private readonly host: StripHost;
  readonly id: string;
  private readonly fader: Fader;
  private readonly box: ReturnType<typeof levelBox>;
  private readonly mute: HTMLButtonElement;
  private readonly soloButton: HTMLButtonElement;
  private readonly name: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly stems: {
    stem: (typeof STEM_FADERS)[number][0];
    fader: Fader;
    value: HTMLElement;
    holder: HTMLElement;
  }[] = [];
  private readonly scope: HTMLElement | null = null;
  private readonly game: boolean;

  constructor(host: StripHost, track: Readonly<AudioTrack>, game: boolean, hue: number | null) {
    this.host = host;
    this.id = track.id;
    this.game = game;
    const { state } = host;
    this.name = el('span', { class: 'mx-strip__name' });
    this.sub = el('span', { class: 'mx-strip__sub' });
    this.mute = el('button', {
      class: 'mx-ms mx-ms--m',
      text: 'M',
      attrs: {
        type: 'button',
        'data-mixer-act': 'mute',
        'aria-label': 'Mute: left out of the preview and the export',
        'data-tip': 'Mute: left out of the preview and the export',
      },
    });
    this.soloButton = el('button', {
      class: 'mx-ms mx-ms--s',
      text: 'S',
      attrs: {
        type: 'button',
        'data-mixer-act': 'solo',
        'aria-label': 'Solo: preview only, the export ignores it',
        'data-tip': 'Solo: preview only, the export ignores it',
      },
    });
    this.mute.addEventListener('click', () => {
      const now = this.track();
      if (now !== undefined) {
        state.edit({ op: 'setTrack', track: this.id, patch: { muted: !now.muted } });
      }
    });
    this.soloButton.addEventListener('click', () => host.toggleSolo(this.id));
    const value = (): number => this.track()?.volumeDb ?? 0;
    const live = (db: number): void => {
      state.previewEdit({ op: 'setTrack', track: this.id, patch: { volumeDb: db } });
    };
    const end = (): void => state.finish('Volume of the track');
    this.fader = new Fader({
      name: `track-${track.id}`,
      label: 'Track volume',
      value: () => spread([value()]),
      live,
      end,
      reset: () => {
        state.edit({ op: 'setTrack', track: this.id, patch: { volumeDb: 0 } });
      },
    });
    this.faders.push(this.fader);
    this.meter = new Meter(`track-${track.id}`, 'Level of the track');
    this.box = levelBox(`mixer-track-${track.id}`, 'Track volume in dB', {
      value,
      live,
      end,
      cancel: () => void state.cancel(),
      set: (db) => {
        state.edit({ op: 'setTrack', track: this.id, patch: { volumeDb: db } });
      },
    });
    const column = el('div', { class: 'mx-col' }, [
      el('div', { class: 'mx-ms-row' }, [this.mute, this.soloButton]),
      el('div', { class: 'mx-fm' }, [this.fader.element, this.meter.element]),
      this.box.element,
    ]);
    const body = el('div', { class: 'mx-strip__body' }, [column]);
    if (game) {
      const stems = el('div', { class: 'mx-stems' }, [
        el('div', { class: 'mx-stems__title', text: 'Game sound' }),
      ]);
      const group = el('div', { class: 'mx-stems__group' });
      for (const [stem, label, short] of STEM_FADERS) {
        const fader = new Fader({
          name: `stem-${track.id}-${stem}`,
          label: `${label} of the game sound`,
          mini: true,
          scale: STEM_SCALE,
          // A locked track's clips are not edited: the faders say so and do not try.
          disabled: () => this.track()?.locked === true,
          value: () => spread(this.targets().list.map((clip) => clip.stems[stem])),
          live: (db, gesture) => {
            const ids = this.targets().list.map((clip) => clip.id);
            if (ids.length === 0) return;
            // Alt keeps the differences between the clips: the drag moves each by the same dB.
            state.previewEdit({
              op: 'setStems',
              clips: ids,
              key: stem,
              ...stemChange(db, gesture),
            });
          },
          end: () => {
            state.finish(`${label} of the game sound`);
          },
          reset: () => {
            const ids = this.targets().list.map((clip) => clip.id);
            if (ids.length > 0) {
              state.edit({ op: 'setStems', clips: ids, key: stem, mode: 'set', value: 0 });
            }
          },
        });
        const value = el('span', { class: 'mx-stem__value', attrs: { 'data-stem-value': stem } });
        const holder = el('div', { class: 'mx-stem', attrs: { 'data-stem': stem } }, [
          el('span', { class: 'mx-stem__name', text: short, attrs: { title: label } }),
          fader.element,
          value,
        ]);
        group.append(holder);
        this.stems.push({ stem, fader, value, holder });
        this.faders.push(fader);
      }
      this.scope = el('div', { class: 'mx-stems__scope', attrs: { 'data-stem-scope': '' } });
      stems.append(group, this.scope);
      body.append(stems);
    }
    this.element = el(
      'div',
      {
        class: `mx-strip${game ? ' mx-strip--game' : ''}`,
        attrs: { 'data-mixer-track': track.id },
      },
      [
        el('div', { class: 'mx-strip__head' }, [
          el('div', { class: 'mx-strip__line' }, [
            el('span', { class: 'mx-strip__tn', attrs: { 'data-mixer-label': '' } }),
            this.name,
          ]),
          this.sub,
        ]),
        body,
      ],
    );
    if (hue !== null) this.element.style.setProperty('--group-hue', String(hue));
    this.element.toggleAttribute('data-grouped', hue !== null);
  }

  private track(): Readonly<AudioTrack> | undefined {
    return this.host.state.timeline.audio.find((entry) => entry.id === this.id);
  }

  /** The game sound clips the stem faders act on now. */
  private targets() {
    const { state } = this.host;
    return stemTargets(state.timeline, state.selected.clips, this.id);
  }

  /** Draws the strip's numbers, buttons and faders for the project now. */
  update(timeline: Readonly<EditTimeline>, label: string, groupName: string | null): void {
    const track = timeline.audio.find((entry) => entry.id === this.id);
    if (track === undefined) return;
    const solo = this.host.solo();
    this.element.querySelector('[data-mixer-label]')!.textContent = label;
    this.name.textContent = track.name === '' ? label : track.name;
    this.sub.textContent = groupName ?? (this.game ? 'Game sound' : 'Audio');
    this.mute.classList.toggle('mx-ms--on', track.muted);
    this.mute.setAttribute('aria-pressed', String(track.muted));
    this.soloButton.classList.toggle('mx-ms--on', solo.has(this.id));
    this.soloButton.setAttribute('aria-pressed', String(solo.has(this.id)));
    this.element.classList.toggle('mx-strip--dim', solo.size > 0 && !solo.has(this.id));
    this.element.classList.toggle('mx-strip--muted', track.muted);
    this.box.show(formatDb(track.volumeDb), false);
    this.fader.update();
    if (this.scope !== null) {
      const targets = this.targets();
      this.scope.replaceChildren(
        el('span', { text: targets.list.length === 0 ? 'No game sound clips' : 'Edits ' }),
        targets.list.length === 0 ? '' : el('b', { text: scopeText(targets, label) }),
      );
      for (const entry of this.stems) {
        const values = spread(targets.list.map((clip) => clip.stems[entry.stem]));
        entry.fader.update();
        if (track.locked)
          entry.holder.dataset.tip = 'The track is locked: unlock it to change the levels';
        else delete entry.holder.dataset.tip;
        entry.value.textContent = values.mixed ? 'mixed' : formatDb(values.value);
        entry.value.classList.toggle('mx-stem__value--mixed', values.mixed);
      }
    }
  }
}

/** Whether the audio track `trackId` has game sound clips (it gets the stem faders). */
export function hasGameSound(timeline: Readonly<EditTimeline>, trackId: string): boolean {
  return gameClips(timeline, trackId).length > 0;
}
