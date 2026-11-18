import { builtinManifest, starPoints, widgetText } from './shared.ts';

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
            tint: 'stars.colour',
          }),
        },
      ],
    },
  ],
});
