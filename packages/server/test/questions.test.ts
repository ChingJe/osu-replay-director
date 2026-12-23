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
  const songs = new PlaceQuestions<void>(1);
  const osu = new Questions().round();
  for (const place of ['a', 'b', 'c', 'd']) all.push(links.ask(place, hang));
  all.push(songs.ask('a', hang), osu(hang, undefined));
  await until(() => release.length >= 3);
  // The question to osu! is given up when its time is over, without having been asked.
  await all.at(-1);
  expect(release).toHaveLength(3);
});

it('answers one while others hang that are asked fewer at a time', async () => {
  const links = new PlaceQuestions<string | void>();
  const songs = new PlaceQuestions<void>(1);
  const osu = new Questions().round();
  for (const place of ['a', 'b', 'c']) all.push(songs.ask(place, hang));
  all.push(osu(hang, undefined));
  await until(() => release.length === 2);
  expect(await links.ask('a', async () => 'an answer')).toBe('an answer');
  expect([songs.isAsked('a'), songs.isAsked('b')]).toEqual([true, false]);
});
