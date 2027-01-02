import type { StudioFacts } from '../studio/studio-facts.ts';
import { studioOf } from './tour.ts';
import type { Facts } from './tour.ts';

type Look = StudioFacts['elements'][number];

/** Whether `what` of an element is not as it was. */
export function changed(now: Facts, then: Facts, what: (one: Look) => unknown): boolean {
  const before = new Map(studioOf(then)?.elements.map((one) => [one.id, one]));
  const elements = studioOf(now)?.elements ?? [];
  return elements.some((one) => {
    const was = before.get(one.id);
    return was !== undefined && what(was) !== what(one);
  });
}

const every = (): boolean => true;

/** Whether one element is selected, alone or with the clips linked to it, and it `fits`. */
export function oneSelected(facts: Facts, fits: (one: Look) => boolean = every): boolean {
  const studio = studioOf(facts);
  const [one, ...more] = studio?.elements.filter(({ id }) => studio.selected.includes(id)) ?? [];
  return one !== undefined && more.length === 0 && fits(one);
}

/** Whether every element that `fits` is selected, and they are several. */
export function allSelected(facts: Facts, fits: (one: Look) => boolean = every): boolean {
  const studio = studioOf(facts);
  if (studio === null) return false;
  const wanted = studio.elements.filter(fits);
  const selected = new Set(studio.selected);
  return wanted.length > 1 && wanted.every(({ id }) => selected.has(id));
}
