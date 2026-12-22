import type { MessageBoxOptions } from 'electron';
import type { ElectronApplication } from 'playwright';
import { untilValue } from './timing.ts';

interface Held {
  ordTestQuestion?: MessageBoxOptions | null;
  ordTestAnswer?: (button: number) => void;
}

/** Replaces the native message box, which automated tests cannot operate. */
export async function holdLinkQuestion(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const held = globalThis as Held;
    held.ordTestQuestion = null;
    dialog.showMessageBox = ((...args: unknown[]) => {
      held.ordTestQuestion = args.at(-1) as MessageBoxOptions;
      return new Promise((resolve) => {
        held.ordTestAnswer = (response) => resolve({ response, checkboxChecked: false });
      });
    }) as typeof dialog.showMessageBox;
  });
}

export async function linkQuestion(app: ElectronApplication): Promise<MessageBoxOptions> {
  const asked = () => app.evaluate(() => (globalThis as Held).ordTestQuestion ?? null);
  return (await untilValue(asked, (question) => question !== null))!;
}

export async function answerLinkQuestion(app: ElectronApplication, button: number): Promise<void> {
  await app.evaluate((_, response) => (globalThis as Held).ordTestAnswer!(response), button);
}
