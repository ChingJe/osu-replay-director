import { el } from '../dom.ts';
import './offer.css';

/** The card that offers the tutorial of `steps` steps to who starts the application for the first time. */
export function offerCard(steps: number, answer: (shows: boolean) => void): HTMLElement {
  const button = (label: string, look: string, action: string, shows: boolean): HTMLElement => {
    const made = el('button', {
      class: `btn btn--lg btn--${look}`,
      text: label,
      attrs: { type: 'button', 'data-action': action },
    });
    made.addEventListener('click', () => answer(shows));
    return made;
  };
  return el('section', { class: 'tour-offer', attrs: { 'aria-labelledby': 'tour-offer-title' } }, [
    el('h2', { text: 'New here?', attrs: { id: 'tour-offer-title' } }),
    el('p', {
      text: `Go from a replay to a video in ${steps} steps, with sample data. Nothing of yours is touched.`,
    }),
    el('div', { class: 'tour-offer__foot' }, [
      button('Show me', 'primary', 'tour-offer-start', true),
      button('Not now', 'ghost', 'tour-offer-decline', false),
    ]),
  ]);
}
