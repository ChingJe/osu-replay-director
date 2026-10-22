/**
 * The settings screen (the settings-profiles demo, its settings half; style profiles come with
 * milestone 3). A full-page view with the categories on the left, a search box over all of them
 * (`/` focuses it; matches are highlighted), and each setting with its "?" help:
 *
 * - **General**: the version and platform, the library and cache folders (open buttons).
 * - **osu! folders**: stable and lazer (status, Browse…, Rescan, Open), read-only note (the
 *   `sources.*` channels; replaces the gear menu's folders dialog).
 * - **Library**: its location (Change…, Open, Reset; the move dialog) and disk usage with "Clear
 *   temporary files" and "Clear API cache" (`library.location`, `storage.*`).
 * - **osu! API**: the three-step wizard (create the OAuth application on the website, paste the
 *   client id and the secret (masked, with show), test), then the connected view (client id,
 *   where the secret is kept, requests in the last minute of 30, Test again, Disconnect)
 *   (`osuApi.*`).
 * - **Appearance**: the theme and layout options (the existing appearance dialog's content).
 * - **Playback**: default skin, default Auto cursor, hide 300s, background dim, cursor size,
 *   audio offset, the three volumes (`Prefs.skinId`, `auto`, `showHit300`, `playback`, `volume`).
 * - **Video export**: encoder (built-in / FFmpeg), codec or ffmpeg's path and encoder (with its
 *   detection and "Test encoders"), resolution, frame rate, quality, motion blur and its frames
 *   (with the render-time estimate), audio codec, loudness normalisation, output folder, file
 *   name template with its tokens and live preview (`Prefs.export`, `ffmpeg.*`, `formatFileName`).
 * - **Keyboard shortcuts**: each screen's table; a single-key row can be rebound (click, press;
 *   Esc cancels; a conflict offers swap or keep both) and reset (`Prefs.shortcuts`).
 * - **Privacy**: what leaves the computer (only the optional osu! API) and what stays.
 *
 * Changes apply at once and are saved with the prefs; there is no Save button.
 */

/** The categories, in order. */
export const SETTINGS_CATEGORIES = [
  'general',
  'folders',
  'library',
  'api',
  'appearance',
  'playback',
  'video',
  'shortcuts',
  'privacy',
] as const;
export type SettingsCategory = (typeof SETTINGS_CATEGORIES)[number];

/** Opens the settings at `category` (General when absent); `close` returns to where the user was. */
export function openSettings(category?: SettingsCategory): void {
  void category;
  throw new Error('not implemented');
}
