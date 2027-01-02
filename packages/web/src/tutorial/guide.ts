import { focusWithin } from './focus-target.ts';
import type { PlaybackFacts } from '../play/playback-types.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { LibraryFacts } from '../shell/screen/library-types.ts';
import { onPracticeExport } from '../ui/practice-lock.ts';
import type { Coach, CoachView } from './coach.ts';
import { choosingFile } from '../ui/asset-chooser.ts';
import { boxOf, elementsOf } from './targets.ts';
import type { Facts, Screen, Step, Tour } from './tour.ts';
import { keepTour, openable } from './tour-state.ts';
import type { Place, StepStart, TourState } from './tour-state.ts';

export interface GuideHost {
  /** What the screen shows; null when there is none. */
  facts(): LibraryFacts | PlaybackFacts | null;
  /** Where the page is now, paused. */
  place(): Place | null;
  /** The layout preset new projects start from. */
  layout(): SelectedLayoutPreset | null;
  /** Makes the practice anew and opens it as the last step of `state` began. */
  again(state: TourState): void;
  leave(): void;
  showTutorials(): void;
}

/** How long what a step points at may be away (a panel drawn again) before the card says so, ms. */
const LOST_AFTER_MS = 500;
/** How long a press has to change something before the frames flash, ms. */
const PRESS_SETTLES_MS = 250;

const AWAY: Readonly<Record<Screen, string>> = {
  library: 'This step is in the library.',
  player: 'This step is on the playback screen.',
  studio: 'This step is in the studio.',
};

const MORE = 'More tutorials are in `Settings › Tutorials`.';

function dialogOnTop(): { readonly name: string; readonly moving: boolean } | null {
  const dialog = [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1);
  if (dialog === undefined) return null;
  const moving = dialog.getAnimations().some(({ playState }) => playState === 'running');
  return { name: dialog.dataset.dialog ?? '', moving };
}

function openList(): string | null {
  const foldedOut = document.querySelector<HTMLElement>('[data-list]');
  if (foldedOut !== null) return foldedOut.dataset.list!;
  const open = document.querySelector('[data-select] [aria-expanded="true"]');
  return open?.closest<HTMLElement>('[data-select]')?.dataset.select ?? null;
}

export class Guide {
  readonly #tour: Tour;
  readonly #host: GuideHost;
  readonly #coach: Coach;
  readonly #lifetime = new AbortController();
  #starts: readonly StepStart[];
  #index: number;
  /** The facts when the step began; null until the first screen is ready. */
  #then: Facts | null = null;
  #now: Facts | null = null;
  #exports = 0;
  #finished = false;
  #seenAt = 0;
  #byKeys = false;
  #focusNext = false;
  /** A mouse button is down: what a drag does so far is not done yet. */
  #holding = false;

  constructor(tour: Tour, state: TourState, coach: Coach, host: GuideHost) {
    this.#tour = tour;
    this.#host = host;
    this.#coach = coach;
    this.#starts = state.starts;
    const last = state.starts.at(-1)?.step;
    this.#index = Math.max(
      0,
      tour.steps.findIndex((step) => step.id === last),
    );
  }

  start(): void {
    const { signal } = this.#lifetime;
    onPracticeExport(() => {
      this.#exports++;
      return !this.#finished && this.#step.id === 'export';
    });
    const listen = { capture: true, signal };
    window.addEventListener('keydown', () => (this.#byKeys = true), listen);
    window.addEventListener('pointerdown', () => (this.#byKeys = false), listen);
    const held = (event: PointerEvent): void => {
      this.#holding = event.buttons !== 0;
    };
    for (const type of ['pointerdown', 'pointerup', 'pointermove'] as const) {
      window.addEventListener(type, held, listen);
    }
    for (const type of ['pointercancel', 'blur'] as const) {
      window.addEventListener(type, () => (this.#holding = false), listen);
    }
    window.addEventListener('click', (event) => this.#pressed(event), listen);
    const frame = (): void => {
      if (signal.aborted) return;
      this.#look();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  stop(): void {
    this.#lifetime.abort();
    onPracticeExport(() => false);
    this.#coach.dispose();
  }

  get #step(): Step {
    return this.#tour.steps[this.#index]!;
  }

  #look(): void {
    const screen = this.#host.facts();
    const top = dialogOnTop();
    if (screen === null || !screen.ready || top?.moving || top?.name === 'busy') {
      this.#seenAt = performance.now();
      this.#coach.wait();
      return;
    }
    const now: Facts = {
      ...screen,
      dialog: top?.name ?? null,
      exports: this.#exports,
      list: openList(),
      choosingFile: choosingFile(),
    };
    this.#now = now;
    if (!this.#finished && !this.#holding) this.#advance(now);
    const found = this.#coach.show(this.#finished ? this.#finish() : this.#view(now));
    if (found) this.#seenAt = performance.now();
    if (!this.#focusNext || !(this.#finished ? now.dialog === null : found)) return;
    this.#focusNext = false;
    if (!this.#byKeys) return;
    if (this.#finished) this.#coach.focusButton();
    else focusWithin(this.#step.card(now, (name) => elementsOf(name).length > 0).target);
  }

  #advance(now: Facts): void {
    const { steps } = this.#tour;
    const first = this.#then === null;
    this.#then ??= now;
    let index = this.#index;
    while (index < steps.length && steps[index]!.done(now, this.#then)) {
      index++;
      this.#then = now;
    }
    if (index === steps.length) {
      this.#finished = true;
      this.#focusNext = true;
      keepTour({ ...this.#state(this.#starts), finished: true });
      return;
    }
    if (index === this.#index && !(first && this.#starts.length === 0)) return;
    this.#index = index;
    this.#focusNext = true;
    this.#seenAt = performance.now();
    this.#starts = [
      ...this.#starts,
      { step: this.#step.id, place: this.#host.place(), layout: this.#host.layout() },
    ];
    keepTour(this.#state(this.#starts));
  }

  #state(starts: readonly StepStart[]): TourState {
    return { tour: this.#tour.id, starts };
  }

  #view(now: Facts): CoachView {
    const step = this.#step;
    const before = openable(this.#tour, this.#starts.slice(0, -1));
    const view: Pick<CoachView, 'heading' | 'back' | 'buttons'> = {
      heading: `${this.#tour.name} · ${this.#index + 1} / ${this.#tour.steps.length}`,
      back:
        before.length === 0
          ? null
          : {
              label: 'Back',
              action: 'tour-back',
              look: 'ghost',
              run: () => this.#host.again(this.#state(before)),
            },
      buttons: [],
    };
    const away = (text: string): CoachView => ({
      ...view,
      paragraphs: [text],
      target: null,
      place: 'bottom-left',
      buttons: [
        {
          label: 'Take me back',
          action: 'tour-return',
          look: 'plain',
          run: () => this.#host.again(this.#state(openable(this.#tour, this.#starts))),
        },
      ],
    });
    if (now.dialog !== null && now.dialog !== step.dialog) {
      return {
        ...view,
        paragraphs: ['Close this window first.'],
        target: 'close-window',
        place: 'target',
      };
    }
    if (now.screen !== step.screen) return away(AWAY[step.screen]);
    const { text, icon, target, also, side } = step.card(
      now,
      (name) => elementsOf(name).length > 0,
    );
    if (performance.now() - this.#seenAt > LOST_AFTER_MS && boxOf(target) === null) {
      return away('What this step needs is out of sight.');
    }
    return { ...view, paragraphs: [text], icon, target, also, side, place: 'target' };
  }

  #finish(): CoachView {
    return {
      heading: this.#tour.name,
      paragraphs: [...this.#tour.finished, MORE],
      target: null,
      place: 'top-right',
      back: null,
      buttons: [
        { label: 'Done', action: 'tour-done', look: 'plain', run: () => this.#host.leave() },
        {
          label: 'Show tutorials',
          action: 'tour-list',
          look: 'primary',
          run: () => this.#host.showTutorials(),
        },
      ],
    };
  }

  #pressed(event: MouseEvent): void {
    const { target } = event;
    if (this.#finished || this.#now === null || !(target instanceof Node)) return;
    if (this.#coach.contains(target) || this.#coach.pointsAt(target)) return;
    const index = this.#index;
    const before = JSON.stringify(this.#now);
    setTimeout(() => {
      if (index === this.#index && before === JSON.stringify(this.#now)) this.#coach.flash();
    }, PRESS_SETTLES_MS);
  }
}
