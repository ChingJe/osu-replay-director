/**
 * The developer tools. They are for development only: a normal run has no way to open them (they
 * are not even created, so no key, menu or command can show them), because anything pasted into
 * their console runs with the page's access to the user's files and settings. They are on in
 * development (a dev server) or when the application is started with `--devtools`, and opened with
 * F12; when opened, the console starts with a warning about pasting what a stranger sends.
 */

/** The command-line switch that turns the developer tools on. */
export const DEVTOOLS_SWITCH = '--devtools';

/**
 * Whether the developer tools are available: in development (`devServer` is the dev server's
 * address, or null) or when `argv` (`process.argv`) has {@link DEVTOOLS_SWITCH}.
 */
export function devToolsEnabled(argv: readonly string[], devServer: unknown): boolean {
  return (devServer !== null && devServer !== undefined) || argv.includes(DEVTOOLS_SWITCH);
}

/** The lines of the console warning: the headline, then the explanation. */
export const STOP_WARNING = Object.freeze({
  headline: 'Stop!',
  body:
    'This is a tool for developers. If someone asked you to paste anything here, it is almost ' +
    'certainly a scam: it can give them your files, your osu! account or your API keys. ' +
    'You do not need this window to use the application.',
});

/** The styles of the headline and of the body in the console. */
const HEADLINE_STYLE = 'color:#ff3b30;font-size:64px;font-weight:900;line-height:1.2';
const BODY_STYLE = 'font-size:18px;line-height:1.4';

/**
 * A script that prints the warning to the page's console; run in the page when the developer
 * tools open, so that it is the newest thing in the console.
 */
export function stopWarningScript(): string {
  return (
    `console.log(${JSON.stringify(`%c${STOP_WARNING.headline}`)}, ${JSON.stringify(HEADLINE_STYLE)});` +
    `console.log(${JSON.stringify(`%c${STOP_WARNING.body}`)}, ${JSON.stringify(BODY_STYLE)});`
  );
}
