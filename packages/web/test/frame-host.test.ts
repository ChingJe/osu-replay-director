import { expect, it } from 'vitest';
import { frameHostOf } from '../src/studio/preview/frame-host.ts';
import type { PreviewPlayback } from '../src/studio/preview/preview-source.ts';

const sessionOf = (name: string) => ({
  widgetFeed: { of: name },
  widgetSources: { of: name },
});

it('reads the data of each play from that play, and says whose a message is', () => {
  const playback = {
    session: sessionOf('first'),
    parts: { replay: { playerName: 'Ann' } },
    others: [{ play: 2, player: 'Bo', session: sessionOf('second') }],
  } as unknown as PreviewPlayback;
  const { plays } = frameHostOf(
    { playback: () => playback } as never,
    playback,
    () => ({}) as never,
    () => false,
  );
  expect(plays.map(({ feed, sources }) => [feed, sources()]).all()).toEqual([
    [{ of: 'first' }, { of: 'first' }],
    [{ of: 'second' }, { of: 'second' }],
  ]);
  expect(plays.map(({ told }) => told('No pp.')).all()).toEqual([
    'First play (Ann): No pp.',
    'Second play (Bo): No pp.',
  ]);
});
