import type { MessageBoxOptions } from 'electron';
import { linkTexts } from '@ord/server';
import type { LinkQuestion } from '@ord/server';

const NO_BUTTONS: Readonly<Record<LinkQuestion['no'], string>> = {
  default: 'No, open the default library',
  quit: 'No, quit',
  stay: 'No, keep the library that is open',
};

export function linkQuestionBox({ links, no }: LinkQuestion): MessageBoxOptions {
  const one = links.length === 1;
  const title = one ? 'A folder of your library is a link' : 'Folders of your library are links';
  return {
    type: 'question',
    title,
    message: `${linkTexts(links).join('\n')} The app saves, changes and deletes files there. ${one ? 'Is that folder' : 'Are those folders'} only for this app?`,
    detail: `Answer No if ${one ? 'it belongs' : 'one of them belongs'} to osu! or to another program.`,
    buttons: ['Yes, open the library', NO_BUTTONS[no]],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
}

/** `show` answers the number of the button. */
export async function askLinks(
  question: LinkQuestion,
  show: (box: MessageBoxOptions) => Promise<number>,
  quit: () => void,
): Promise<boolean> {
  const yes = (await show(linkQuestionBox(question))) === 0;
  if (!yes && question.no === 'quit') quit();
  return yes;
}
