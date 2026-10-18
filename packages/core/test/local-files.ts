/**
 * The real-world test data the core tests use; see `test-support/local-data.ts`
 * for where it is looked for and how missing files are handled.
 */
import {
  LOCAL_OSK_REAL_SKIN,
  LOCAL_OSK_REAL_SKIN_DESCRIPTION,
  LOCAL_OSZ_REAL_MAP,
  LOCAL_OSZ_REAL_MAP_DESCRIPTION,
  describeWithLocalData,
} from '../../../test-support/local-data.ts';

export const REAL_MAP_OSZ = LOCAL_OSZ_REAL_MAP;
export const REAL_SKIN_OSK = LOCAL_OSK_REAL_SKIN;

/** `describe` for suites that need the local real map `.osz`. */
export function describeWithRealMap(name: string, suite: () => void): void {
  describeWithLocalData(
    name,
    [LOCAL_OSZ_REAL_MAP],
    LOCAL_OSZ_REAL_MAP_DESCRIPTION,
    suite,
  );
}

/** `describe` for suites that need the the local real skin `.osk`. */
export function describeWithRealSkin(name: string, suite: () => void): void {
  describeWithLocalData(
    name,
    [LOCAL_OSK_REAL_SKIN],
    LOCAL_OSK_REAL_SKIN_DESCRIPTION,
    suite,
  );
}
