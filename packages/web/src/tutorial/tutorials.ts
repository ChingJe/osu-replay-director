import type { Prefs } from '../prefs/prefs.ts';
import type { TutorialProgress } from '../prefs/tutorial-prefs.ts';
import type { TutorialEntry } from '../settings/settings-context.ts';
import { openSettings } from '../settings/settings-screen.ts';
import type { MountedLibrary } from '../shell/screen/library-types.ts';
import { showToast } from '../ui/toast.ts';
import { FIRST_VIDEO } from './first-video.ts';
import { offerCard } from './offer.ts';
import type { Tour } from './tour.ts';
import { forgetTour, keptTour, stoppedAt, toKeep } from './tour-state.ts';
import type { StepStart, TourState } from './tour-state.ts';
import { TOURS } from './tours.ts';

export interface TutorialsHost {
  prefs(): Prefs;
  setPrefs(prefs: Prefs): void;
  /** Starts a practice that `state` goes on in; resolves with why it did not. */
  practise(state: TourState): Promise<string | null>;
  /** The library when it is the screen shown, with nothing over the page. */
  library(): MountedLibrary | null;
}

/** The tutorials outside a practice: which were done, where they start, and the card that offers the first. */
export class Tutorials {
  readonly #host: TutorialsHost;
  #offerArrived = false;

  constructor(host: TutorialsHost) {
    this.#host = host;
  }

  entries(): TutorialEntry[] {
    return TOURS.map((tour) => ({
      id: tour.id,
      name: tour.name,
      steps: tour.steps.map(({ line }) => line),
      progress: this.#progressOf(tour),
    }));
  }

  start(id: string, from: 'the beginning' | 'where it stopped'): void {
    const tour = TOURS.find((one) => one.id === id);
    if (tour === undefined) return;
    const { tours } = this.#host.prefs().tutorials;
    void this.#begin(tour, from === 'the beginning' ? [] : stoppedAt(tour, tours[id]));
  }

  /** Keeps how far the tutorial that was just left came; what is returned tells the user once a screen is shown. */
  cameBack(): () => void {
    const left = keptTour();
    forgetTour();
    const tour = TOURS.find(({ id }) => id === left?.tour);
    if (left === null || tour === undefined) return () => {};
    const { starts, finished, showList } = left;
    if (finished) this.#keep(tour, 'done');
    else if (starts.at(-1)?.step !== tour.steps[0]!.id) {
      const kept = toKeep(tour, starts);
      this.#keep(tour, kept === null ? null : { starts: kept });
    }
    return () => {
      if (!finished) {
        showToast('Tutorial stopped.', 'info', {
          action: { label: 'Resume', run: () => void this.#begin(tour, starts) },
        });
      }
      if (showList) openSettings('tutorials');
    };
  }

  /** Has `library` show the card that offers the first tutorial, when it is still to be offered. */
  offerIn(library: MountedLibrary): void {
    const waiting = (): boolean =>
      this.#host.prefs().tutorials.offer && this.#host.library() === library;
    const look = (): void => {
      if (!waiting()) return;
      if (!library.facts().ready) {
        requestAnimationFrame(look);
        return;
      }
      const card = offerCard(FIRST_VIDEO.steps.length, (shows) => {
        if (shows) {
          void this.#begin(FIRST_VIDEO, []);
          return;
        }
        this.#setOffer(false);
        library.setCard(null);
        showToast('Tutorials are in Settings › Tutorials.', 'info');
      });
      card.classList.toggle('has-arrived', this.#offerArrived);
      this.#offerArrived = true;
      library.setCard(card);
    };
    look();
  }

  async #begin(tour: Tour, starts: readonly StepStart[]): Promise<void> {
    const before = this.#host.prefs().tutorials;
    this.#setOffer(false);
    if (starts.length === 0 && before.tours[tour.id] !== 'done') this.#keep(tour, null);
    const refused = await this.#host.practise({ tour: tour.id, starts });
    if (refused === null) return;
    this.#host.setPrefs({ ...this.#host.prefs(), tutorials: before });
    const library = this.#host.library();
    if (library !== null) this.offerIn(library);
    // The settings, where it may have been started, cover the slot of a top bar.
    showToast(refused, 'error', { inPage: true });
  }

  #progressOf(tour: Tour): TutorialEntry['progress'] {
    const progress = this.#host.prefs().tutorials.tours[tour.id];
    if (progress === 'done') return progress;
    const last = stoppedAt(tour, progress).at(-1)?.step;
    return last === undefined ? null : tour.steps.findIndex(({ id }) => id === last) + 1;
  }

  #keep(tour: Tour, progress: TutorialProgress | null): void {
    const prefs = this.#host.prefs();
    const { tutorials } = prefs;
    if (progress === null && tutorials.tours[tour.id] === undefined) return;
    const { [tour.id]: _before, ...others } = tutorials.tours;
    const tours = progress === null ? others : { ...others, [tour.id]: progress };
    this.#host.setPrefs({ ...prefs, tutorials: { ...tutorials, tours } });
  }

  #setOffer(offer: boolean): void {
    const prefs = this.#host.prefs();
    if (prefs.tutorials.offer === offer) return;
    this.#host.setPrefs({ ...prefs, tutorials: { ...prefs.tutorials, offer } });
  }
}
