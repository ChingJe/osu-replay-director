import type { ElectronApplication } from 'playwright';

/** Answers the next save dialogs with `file`, keeping the options each was shown with. */
export async function answerSaveDialog(app: ElectronApplication, file: string): Promise<void> {
  await app.evaluate(({ dialog }, target) => {
    const holder = globalThis as { __saveDialogs?: unknown[] };
    const shown = holder.__saveDialogs ?? [];
    holder.__saveDialogs = shown;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      shown.push(args[args.length - 1]);
      return { canceled: false, filePath: target };
    }) as unknown as typeof dialog.showSaveDialog;
  }, file);
}

/** The `defaultPath` of each save dialog shown since `answerSaveDialog`. */
export async function shownDefaultPaths(
  app: ElectronApplication,
): Promise<Array<string | undefined>> {
  return app.evaluate(() =>
    ((globalThis as { __saveDialogs?: Array<{ defaultPath?: string }> }).__saveDialogs ?? []).map(
      (options) => options.defaultPath,
    ),
  );
}
