import { describe, expect, it } from 'vitest';
import { goesInside } from '../src/shell/screen/move-target.ts';

describe('where the move dialog says the library goes', () => {
  it('tells the new folder inside the picked one, however the picked path is written', () => {
    expect(goesInside('/games', '/games/osu-replay-director')).toBe(true);
    expect(goesInside('/games/', '/games/osu-replay-director')).toBe(true);
    expect(goesInside('/games/./x/..', '/games/osu-replay-director')).toBe(true);
    expect(goesInside('D:\\Games\\', 'D:\\Games\\osu-replay-director')).toBe(true);
    expect(goesInside('D:/Games', 'D:\\Games\\osu-replay-director')).toBe(true);
    // A picked folder of that very name, which held other things.
    expect(goesInside('/x/osu-replay-director', '/x/osu-replay-director/osu-replay-director')).toBe(
      true,
    );
  });

  it('does not for the picked folder itself, written another way', () => {
    expect(goesInside('/games/', '/games')).toBe(false);
    expect(goesInside('/x/osu-replay-director/', '/x/osu-replay-director')).toBe(false);
    expect(goesInside('D:\\Games\\osu-replay-director\\', 'D:\\Games\\osu-replay-director')).toBe(
      false,
    );
  });
});
