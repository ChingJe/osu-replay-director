import type { StudioLayout } from '../workspace/panel-layout.ts';
import type { PlatformAreasHost } from './monitor-header.ts';

type KeptAreas = Pick<
  StudioLayout,
  'platformAreas' | 'coveredArea' | 'customAreas' | 'setPlatformAreas' | 'setCustomAreas'
>;

export function platformAreasHost(layout: KeptAreas, draw: () => void): PlatformAreasHost {
  return {
    get: () => layout.platformAreas,
    covered: () => layout.coveredArea,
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
