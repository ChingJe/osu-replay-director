// A normal run does not even create the developer tools: anything pasted into their console runs
// with the page's access to the user's files and settings.

export const DEVTOOLS_SWITCH = '--devtools';

export function devToolsEnabled(argv: readonly string[], devServer: unknown): boolean {
  return (devServer !== null && devServer !== undefined) || argv.includes(DEVTOOLS_SWITCH);
}

export const STOP_WARNING = Object.freeze({
  headline: 'Stop!',
  body:
    'This is a tool for developers. If someone asked you to paste anything here, it is almost ' +
    'certainly a scam: it can give them your files, your osu! account or your API keys. ' +
    'You do not need this window to use the application.',
});

const HEADLINE_STYLE = 'color:#ff3b30;font-size:64px;font-weight:900;line-height:1.2';
const BODY_STYLE = 'font-size:18px;line-height:1.4';

export function stopWarningScript(): string {
  return (
    `console.log(${JSON.stringify(`%c${STOP_WARNING.headline}`)}, ${JSON.stringify(HEADLINE_STYLE)});` +
    `console.log(${JSON.stringify(`%c${STOP_WARNING.body}`)}, ${JSON.stringify(BODY_STYLE)});`
  );
}
