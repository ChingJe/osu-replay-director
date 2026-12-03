/**
 * The tracks of the default look (every element in the classic theme), made once for tests that
 * build a time line. Tests must not change it: copy what they edit.
 */
import { CLASSIC_THEME } from '../packages/core/src/theme/theme.ts';
import { defaultPresetTracks } from '../packages/core/src/layout-presets/builtin-layout-presets.ts';

export const DEFAULT_PRESET_TRACKS = defaultPresetTracks(CLASSIC_THEME);
