import { afterEach, expect, it } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import { PlaceQuestions, Questions } from '../src/installs/questions.ts';

const release: (() => void)[] = [];
const hang = () => new Promise<void>((resolve) => release.push(resolve));
const all: Promise<unknown>[] = [];

afterEach(async () => {
  let settled = false;
  const end = Promise.all(all.splice(0)).then(() => (settled = true));
  await until(() => {
    for (const resolve of release.splice(0)) resolve();
    return settled;
  });
  await end;
});

it('leaves one of the file threads free, whoever asks', async () => {
  const links = new PlaceQuestions<void>();
  for (const place of ['a', 'b', 'c', 'd']) all.push(links.ask(place, hang));
  const last = [new Questions().round()(hang, undefined), new Questions().round()(hang, undefined)];
  all.push(...last);
  // Both are given up when their time is over; one of them was not asked.
  await Promise.all(last);
  expect(release).toHaveLength(3);
});

it('asks where osu! is while more links hang than there are threads', async () => {
  const links = new PlaceQuestions<void>();
  for (const place of ['a', 'b', 'c', 'd', 'e']) all.push(links.ask(place, hang));
  expect(await new Questions().round()(async () => 'an answer', 'not known')).toBe('an answer');
});
