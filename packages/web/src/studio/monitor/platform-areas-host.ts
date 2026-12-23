import type { StudioLayout } from '../workspace/panel-layout.ts';
import type { PlatformAreasHost } from './monitor-header.ts';

type KeptAreas = Pick<
  StudioLayout,
  'platformAreas' | 'coveredSides' | 'customAreas' | 'setPlatformAreas' | 'setCustomAreas'
>;

export function platformAreasHost(layout: KeptAreas, draw: () => void): PlatformAreasHost {
  return {
    get: () => layout.platformAreas,
    covered: () => layout.coveredSides,
    set: (platforms) => {
      layout.setPlatformAreas(platforms);
      draw();
    },
    custom: () => layout.customAreas,
    setCustom: (sides) => {
      layout.setCustomAreas(sides);
      draw();
    },
  };
}
