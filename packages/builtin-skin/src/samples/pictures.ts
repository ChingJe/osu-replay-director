// The pictures of the practice data: a background for each beatmap, the sample player's profile
// picture and two pictures to put on a player card. Plain shapes, drawn by the rasteriser.
import { disc, hex, ring, roundRect, strokes, Surface, union } from '../raster.ts';
import type { Colour, Sdf } from '../raster.ts';
import { Seeded } from './music.ts';

export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

const picture = (surface: Surface): Picture => ({
  width: surface.width,
  height: surface.height,
  rgba: surface.toRgba8(),
});

const rect = (left: number, top: number, width: number, height: number): Sdf =>
  roundRect(left, top, width, height, 0);

function floor(surface: Surface, colour: Colour): void {
  surface.fill(rect(-1, -1, surface.width + 2, surface.height + 2), colour);
}

function waltzBackground(): Picture {
  const s = new Surface(1280, 720);
  floor(s, hex('#141a24'));
  const random = new Seeded(31);
  for (const [cx, cy, count, colour] of [
    [380, 420, 9, hex('#3d6f9e')],
    [930, 260, 7, hex('#6a8fb8')],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const radius = 60 + i * 46 + random.next() * 12;
      s.fill(ring(cx, cy, radius, 3 + (i % 3) * 2), colour, { alpha: 0.5 - i * 0.04 });
    }
    s.fill(disc(cx, cy, 30), colour, { alpha: 0.55 });
  }
  for (let i = 0; i < 40; i++) {
    const x = random.next() * 1280;
    const y = random.next() * 720;
    s.fill(disc(x, y, 1.5 + random.next() * 2.5), hex('#c8d6e8'), { alpha: 0.35 });
  }
  return picture(s);
}

function marchBackground(): Picture {
  const s = new Surface(1280, 720);
  floor(s, hex('#1c1416'));
  const slant =
    (offset: number, width: number): Sdf =>
    (x, y) =>
      Math.abs(((x + y * 0.6 - offset) % 1600) - width / 2) - width / 2;
  for (let i = 0; i < 7; i++) {
    const colour = i % 3 === 1 ? hex('#d9894a') : hex('#7a2f3b');
    s.fill(slant(120 + i * 190, 46 + (i % 2) * 30), colour, { alpha: i % 3 === 1 ? 0.7 : 0.45 });
  }
  const chevron = (cx: number, cy: number): Sdf =>
    strokes(
      [
        [
          [cx - 60, cy - 40],
          [cx, cy + 20],
          [cx + 60, cy - 40],
        ],
      ],
      14,
    );
  s.fill(union(chevron(1040, 470), chevron(1040, 540), chevron(1040, 610)), hex('#f2d2a9'), {
    alpha: 0.8,
  });
  return picture(s);
}

function profilePicture(): Picture {
  const s = new Surface(256, 256);
  floor(s, hex('#2a6f73'));
  s.fill(disc(128, 104, 46), hex('#e8efe9'));
  s.fill(roundRect(52, 166, 152, 130, 60), hex('#e8efe9'));
  return picture(s);
}

function mountains(): Picture {
  const s = new Surface(640, 480);
  floor(s, hex('#1e2a3a'));
  s.fill(disc(470, 150, 64), hex('#f0c05a'));
  const peak =
    (cx: number, base: number, half: number, height: number): Sdf =>
    (x, y) => {
      const top = base - height * Math.max(0, 1 - Math.abs(x - cx) / half);
      return top - y;
    };
  s.fill(peak(200, 480, 300, 300), hex('#3c5570'));
  s.fill(peak(470, 480, 260, 220), hex('#2d4258'));
  s.fill(peak(330, 480, 400, 120), hex('#22334a'));
  return picture(s);
}

function waves(): Picture {
  const s = new Surface(640, 480);
  floor(s, hex('#10232b'));
  for (let i = 0; i < 9; i++) {
    const baseline = 60 + i * 50;
    const wave: Sdf = (x, y) =>
      Math.abs(y - (baseline + 14 * Math.sin(x / 48 + i * 0.9))) - 5 + (i % 2);
    s.fill(wave, i % 3 === 0 ? hex('#7fd1c2') : hex('#2f7f86'), { alpha: 0.85 });
  }
  return picture(s);
}

export function samplePictures(): {
  waltz: Picture;
  march: Picture;
  profile: Picture;
  mountains: Picture;
  waves: Picture;
} {
  return {
    waltz: waltzBackground(),
    march: marchBackground(),
    profile: profilePicture(),
    mountains: mountains(),
    waves: waves(),
  };
}
