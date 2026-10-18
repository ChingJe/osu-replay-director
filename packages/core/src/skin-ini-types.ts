/**
 * Parsed `skin.ini` contents as carried by {@link SkinManifest}.
 *
 * This is a deliberately small placeholder: it only names the fields every
 * consumer can rely on today. The full shape (colours, fonts, version and the
 * remaining `[General]` options) is defined together with the `skin.ini`
 * parser and replaces this declaration when that parser is added.
 *
 * @see SkinManifest in ./api.ts
 */
export interface SkinIni {
  general: {
    name: string;
    author: string;
  };
}
