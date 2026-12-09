/**
 * Text templates: the one syntax of every text the user writes with values of the play in it:
 * video file names, the text of scene and custom text elements, thumbnail text and the YouTube
 * title and description. A template is plain text with tokens written `{name}`:
 *
 * - **Short tokens** ({@link TEXT_TOKENS}, `{player}`, `{acc}`…) hold the bare value, without
 *   a unit, so that templates add their own (`{acc}%`, `{pp}pp`), as file name templates always
 *   have.
 * - **Field tokens** have a dot (`{play.accuracy}`): the scenes' fields, written with their unit
 *   and format (`98.42%`); the caller resolves them (see {@link TemplateOptions.field}).
 *
 * Outside file names, `{{` and `}}` write a literal brace. A `{…}` group that is not a token of
 * the purpose stays in the text as written and is reported, so that previews can warn about it.
 */

/** Where a template is used; it decides the tokens available and whether braces escape. */
export const TEXT_PURPOSES = ['fileName', 'scene', 'thumbnail', 'youtube'] as const;
export type TextPurpose = (typeof TEXT_PURPOSES)[number];

const ALL_PURPOSES = TEXT_PURPOSES;
const NOT_FILE_NAMES = ['scene', 'thumbnail', 'youtube'] as const;
const THUMBNAIL_AND_YOUTUBE = ['thumbnail', 'youtube'] as const;

export interface TextTokenInfo {
  readonly name: string;
  /** What the value is, in English, for the token lists of the settings and editors. */
  readonly description: string;
  readonly purposes: readonly TextPurpose[];
}

/**
 * Every short token, in the order the editors list them. File names keep exactly the tokens
 * they have always had (`FILE_NAME_TOKENS`); the others are for the texts of the video and the
 * publishing helpers.
 */
export const TEXT_TOKENS = [
  { name: 'player', description: 'Player name ("Auto" for Auto)', purposes: ALL_PURPOSES },
  { name: 'artist', description: "The song's artist", purposes: ALL_PURPOSES },
  { name: 'title', description: "The song's title", purposes: ALL_PURPOSES },
  { name: 'diff', description: 'Difficulty name', purposes: ALL_PURPOSES },
  { name: 'mapper', description: "The difficulty's creator", purposes: NOT_FILE_NAMES },
  {
    name: 'stars',
    description: 'Star rating under the mods, rounded down to two decimals',
    purposes: NOT_FILE_NAMES,
  },
  {
    name: 'mods',
    description: 'Mod acronyms run together (HDDT), NM without any',
    purposes: ALL_PURPOSES,
  },
  { name: 'acc', description: 'Accuracy, two decimals, without %', purposes: ALL_PURPOSES },
  {
    name: 'pp',
    description: 'pp, rounded, without pp; empty when unknown',
    purposes: ALL_PURPOSES,
  },
  { name: 'combo', description: 'Highest combo of the play', purposes: NOT_FILE_NAMES },
  { name: 'maxcombo', description: "The beatmap's maximum combo", purposes: NOT_FILE_NAMES },
  { name: 'misses', description: 'Number of misses', purposes: NOT_FILE_NAMES },
  {
    name: 'rank',
    description: "Place on the beatmap's leaderboard, without # (12); empty without the osu! API",
    purposes: NOT_FILE_NAMES,
  },
  {
    name: 'fcpp',
    description: 'pp of the play as a full combo, rounded; empty when unknown',
    purposes: THUMBNAIL_AND_YOUTUBE,
  },
  {
    name: 'sliderbreaks',
    description: 'Number of slider breaks (combo broken with no missed object)',
    purposes: THUMBNAIL_AND_YOUTUBE,
  },
  {
    name: 'bpm',
    description: "The beatmap's main BPM at the play's speed, rounded",
    purposes: THUMBNAIL_AND_YOUTUBE,
  },
  {
    name: 'country',
    description: "The player's country code (NO, JP…); empty without the osu! API",
    purposes: THUMBNAIL_AND_YOUTUBE,
  },
  {
    name: 'status',
    description: '#1, NEW TOP PLAY, FC, FAILED or the misses (2 MISSES)',
    purposes: NOT_FILE_NAMES,
  },
  { name: 'grade', description: 'Grade letter (SS, S, A…)', purposes: NOT_FILE_NAMES },
  {
    name: 'skin',
    description: "The skin's name (in the video's text: the skin drawn at that moment)",
    purposes: NOT_FILE_NAMES,
  },
  {
    name: 'date',
    description: "Date of the play, YYYY-MM-DD (the export's for Auto)",
    purposes: ALL_PURPOSES,
  },
  {
    name: 'caption',
    description:
      'The sentence at the bottom of a thumbnail: place, mods and result, with {…} for the accent colour',
    purposes: ['thumbnail'],
  },
  {
    name: 'range',
    description: 'The part of the video written, 0m12s-0m45s; empty for the whole video',
    purposes: ['fileName'],
  },
  {
    name: 'beatmap_url',
    description: "The difficulty's page on the osu! website; empty when it has none",
    purposes: NOT_FILE_NAMES,
  },
] as const satisfies readonly TextTokenInfo[];
export type TextToken = (typeof TEXT_TOKENS)[number]['name'];

/** The value of each short token for one play; a token without a value writes nothing. */
export type TextValues = Readonly<Partial<Record<TextToken, string>>>;

export interface TemplateOptions {
  purpose: TextPurpose;
  /**
   * The text of a field token (its name without braces, `play.accuracy`): null when the field's
   * data is missing, undefined when there is no such field. Without it, field tokens are
   * unknown.
   */
  field?: (name: string) => string | null | undefined;
  /**
   * A short token without a value stays as written and is reported with the unknown tokens,
   * instead of writing nothing: for texts whose values come only from fields (the scenes' text,
   * which always kept the braces it did not fill).
   */
  keepTokensWithoutValue?: boolean;
}

export interface FormattedText {
  text: string;
  /** `{…}` groups that are not tokens of the purpose, in order (left in the text as written). */
  unknownTokens: string[];
  /** Field tokens whose data is missing, in order (they write nothing). */
  missingFields: string[];
}

function tokenOf(name: string, purpose: TextPurpose): TextToken | null {
  const token = TEXT_TOKENS.find((entry) => entry.name === name);
  return token !== undefined && (token.purposes as readonly TextPurpose[]).includes(purpose)
    ? token.name
    : null;
}

/** The tokens a purpose offers, in the editors' order. */
export function tokensFor(purpose: TextPurpose): TextToken[] {
  return TEXT_TOKENS.filter((token) =>
    (token.purposes as readonly TextPurpose[]).includes(purpose),
  ).map((token) => token.name);
}

/** The scanner `formatTemplate` reads a template with: a fresh one, for it keeps a position. */
function templateSyntax(purpose: TextPurpose, sections = false): RegExp {
  // File names do not escape braces; every other purpose reads `{{` and `}}` as one brace.
  if (purpose === 'fileName') return /\{([^{}]*)\}/g;
  return sections ? /\{\{|\}\}|\{\?|\?\}|\{([^{}]*)\}/g : /\{\{|\}\}|\{([^{}]*)\}/g;
}

/**
 * Whether the optional sections of `template` (`{?` … `?}`) are written in pairs: a section that
 * is opened is closed, none is closed before it is opened. A template whose sections are not is
 * read with `{?` and `?}` as plain text.
 */
function hasSections(template: string, purpose: TextPurpose): boolean {
  if (purpose === 'fileName') return false;
  let depth = 0;
  let any = false;
  for (const match of template.matchAll(templateSyntax(purpose, true))) {
    if (match[0] === '{?') {
      depth++;
      any = true;
    } else if (match[0] === '?}' && --depth < 0) return false;
  }
  return any && depth === 0;
}

/**
 * Whether `template` has a `{…}` group that `formatTemplate` reads as a token or field (rather
 * than an escaped brace), by the same scan: in `{acc}}` the `{acc}` is a group and the last
 * brace stands alone, so it has one. An optional section counts too. A template without one
 * comes to the same text every time.
 */
export function hasTokens(template: string, purpose: TextPurpose): boolean {
  if (hasSections(template, purpose)) return true;
  for (const match of template.matchAll(templateSyntax(purpose))) {
    if (match[1] !== undefined) return true;
  }
  return false;
}

/**
 * Fills in `template` for `options.purpose`: each short token (exact case) becomes its value
 * (nothing when it has none, unless `keepTokensWithoutValue`), each field token its field's text.
 * File names do not escape braces (a name may hold them as written, as file name templates always
 * could); every other purpose reads `{{` and `}}` as one literal brace.
 *
 * Outside file names, `{?` and `?}` bracket an optional section: it is written only when every
 * token inside it has a value, so that the unit or the separator next to a value that is not
 * known goes with it (`{? {pp}pp?}` writes ` 412pp`, or nothing). Sections may hold other
 * sections; a section that is not closed, or a `?}` that opens nothing, is plain text.
 */
export function formatTemplate(
  template: string,
  values: TextValues,
  options: TemplateOptions,
): FormattedText {
  const unknownTokens: string[] = [];
  const missingFields: string[] = [];
  const sections = hasSections(template, options.purpose);
  // The text so far of each section being written, and whether a token of it had no value.
  const open: { text: string; missing: boolean }[] = [{ text: '', missing: false }];
  const write = (text: string): void => {
    open.at(-1)!.text += text;
  };
  /** What a group writes, and whether it names a value that is not there (it then ends its section). */
  const fill = (group: string, name: string): { text: string; missing: boolean } => {
    const token = tokenOf(name, options.purpose);
    if (token !== null) {
      const value = values[token];
      if (value !== undefined) return { text: value, missing: value === '' };
      if (!options.keepTokensWithoutValue) return { text: '', missing: true };
    } else if (name.includes('.') && options.field !== undefined) {
      const field = options.field(name);
      if (field === null) {
        missingFields.push(name);
        return { text: '', missing: true };
      }
      if (field !== undefined) return { text: field, missing: field === '' };
    }
    // A group that is not a token, or a token without a value that stays as written.
    unknownTokens.push(group);
    return { text: group, missing: token !== null };
  };
  let end = 0;
  for (const match of template.matchAll(templateSyntax(options.purpose, sections))) {
    write(template.slice(end, match.index));
    end = match.index + match[0].length;
    const [group, name] = match;
    if (name !== undefined) {
      const filled = fill(group, name);
      write(filled.text);
      if (filled.missing) open.at(-1)!.missing = true;
    } else if (group === '{?') {
      open.push({ text: '', missing: false });
    } else if (group === '?}') {
      const done = open.pop()!;
      if (!done.missing) write(done.text);
    } else {
      write(group[0]!);
    }
  }
  write(template.slice(end));
  return { text: open[0]!.text, unknownTokens, missingFields };
}
