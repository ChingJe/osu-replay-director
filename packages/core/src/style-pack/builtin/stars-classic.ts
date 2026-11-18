import { builtinManifest, widgetText } from './shared.ts';

/** The points of a five-pointed star of `radius` around (0, 0), the first at the top. */
function starPoints(radius: number): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.45;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push([r * Math.cos(angle), r * Math.sin(angle)]);
  }
  return points;
}

/** The star rating so far: a star and the rating, both in the rating's colour. */
export const STARS_CLASSIC = builtinManifest({
  styleId: 'stars.classic',
  type: 'stars',
  name: 'Classic',
  description: 'The star rating of the beatmap in the colour of its difficulty.',
  box: { width: 130, height: 36 },
  place: { x: 24, y: 206 },
  root: [
    {
      type: 'group',
      id: 'known',
      visible: 'stars != null',
      width: 'box.width',
      height: 'box.height',
      children: [
        {
          type: 'polygon',
          id: 'star',
          x: 12,
          y: 18,
          fill: 'stars.colour',
          points: starPoints(11),
        },
        {
          ...widgetText({
            id: 'value',
            text: '{fixed(floor(max(0, stars ?? 0) * 100 + 0.0000001) / 100, 2)}',
            x: 30,
            y: 18,
            size: 26,
            weight: 600,
            colour: 'stars.colour',
          }),
        },
      ],
    },
  ],
});
