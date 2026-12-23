/**
 * The osu! API category: the three-step wizard (create an OAuth application on the website,
 * paste its client id and secret, test), and once credentials are stored their state: the client
 * id, where the secret is kept, the requests of the last minute, Test again and Remove.
 * Credentials are stored only by a test that works (`osuApi.connect`).
 */

import { madeByNewer } from '@ord/core';
import { el } from '../dom.ts';
import { IpcCallError, call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { helpButton } from '../help/help-button.ts';
import { confirmDialog } from '../ui/confirm-dialog.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { actionButton, note, statusBadge } from './settings-context.ts';
import type { SettingsContext, WizardState } from './settings-context.ts';

/** The page of the website where OAuth applications are made. */
const OAUTH_PAGE = 'https://osu.ppy.sh/home/account/edit#oauth';
/** What to enter if the website insists on a callback URL (client credentials need none). */
const CALLBACK_URL = 'http://localhost';

const STEPS = ['Create an OAuth application', 'Paste the client id and secret', 'Test'] as const;

/** A keychain's name as a sentence takes it: "Windows data protection (DPAPI)" reads "Windows data protection". */
function keychainPhrase(keychain: string): string {
  return keychain.replace(/ \(DPAPI\)$/, '');
}

/** " with Windows data protection" for the end of a sentence; " by the system" when no keychain is named. */
function keychainSuffix(keychain: string | undefined): string {
  return keychain === undefined || keychain === ''
    ? ' by the system'
    : ` with ${keychainPhrase(keychain)}`;
}

/** Whether the wizard's fields can be tested. */
function credentialsComplete(wizard: WizardState): boolean {
  return (
    /^\d{1,10}$/.test(wizard.clientId.trim()) &&
    wizard.secret.length >= 1 &&
    wizard.secret.length <= 200
  );
}

/** What the user should read about a failed test. */
function failureText(code: string, message: string): string {
  switch (code) {
    case 'API_UNAUTHORIZED':
      return 'osu! refused the client id or secret. Check that you copied the secret (not the application’s name) and that the application still exists.';
    case 'API_UNREACHABLE':
      return 'osu.ppy.sh could not be reached. Check your internet connection or firewall, then test again.';
    case 'KEYCHAIN_UNAVAILABLE':
      return 'This system offers no keychain to keep the secret in, so the API cannot be set up.';
    default:
      return message;
  }
}

export function apiControl(ctx: SettingsContext): HTMLElement {
  const status = ctx.data.api;
  if (status === null) return el('span', { class: 'spinner' });
  if (status.state === 'keychainUnavailable') {
    return note('warning', [
      icon('triangle-alert'),
      el('span', {
        text: 'This system offers no keychain (such as GNOME Keyring or KWallet) to keep the secret in, so the osu! API cannot be set up. Everything else works without it.',
      }),
    ]);
  }
  if (status.state === 'newerFile') {
    return note('warning', [
      icon('triangle-alert'),
      el('span', {
        text: `${madeByNewer('The file with your osu! API credentials')} It is left as it is until then.`,
        attrs: { 'data-field': 'api-newer' },
      }),
    ]);
  }
  // The wizard stays on its last step after a test that worked, until Finish.
  const justConnected = ctx.wizard.step === 3 && ctx.wizard.result?.ok === true;
  if (status.clientId !== null && !ctx.wizard.redo && !justConnected) return connectedView(ctx);
  return wizardView(ctx);
}

function connectedView(ctx: SettingsContext): HTMLElement {
  const status = ctx.data.api!;
  const badge =
    status.state === 'connected'
      ? statusBadge('ok', 'Connected')
      : status.state === 'invalidCredentials'
        ? statusBadge('bad', 'Refused by osu!')
        : statusBadge('bad', 'osu! could not be reached');
  const test = actionButton('Test again', 'api-test', () => {
    test.disabled = true;
    call('osuApi.test', {})
      .then((next) => {
        ctx.data.api = next;
        showToast(
          next.state === 'connected' ? 'The osu! API answers.' : 'The test did not work.',
          next.state === 'connected' ? 'success' : 'warning',
        );
      })
      .catch((error: unknown) => ctx.report(error))
      .finally(() => ctx.refreshRow('api'));
  });
  const remove = actionButton(
    'Remove…',
    'api-remove',
    () => void confirmRemove(ctx),
    'btn--danger-text',
  );
  const children: HTMLElement[] = [
    el('div', { class: 'setting-card__head' }, [
      badge,
      el('span', {}, [
        'Client id ',
        el('code', {
          class: 'mono',
          text: String(status.clientId),
          attrs: { 'data-field': 'client-id' },
        }),
      ]),
      el('span', { class: 'setting-card__spacer' }),
      test,
      remove,
    ]),
  ];
  if (status.state === 'invalidCredentials' || status.state === 'unreachable') {
    const redo = el('button', {
      class: 'link-btn',
      text: 'Set up again',
      attrs: { type: 'button', 'data-action': 'api-redo' },
    });
    redo.addEventListener('click', () => {
      // Set up again from empty fields: no secret of an earlier attempt is kept.
      Object.assign(ctx.wizard, {
        redo: true,
        step: 2,
        secret: '',
        showSecret: false,
        result: null,
      });
      ctx.refreshRow('api');
    });
    children.push(
      note('warning', [
        icon('triangle-alert'),
        el('span', {
          text:
            status.state === 'invalidCredentials'
              ? 'osu! refused the stored client id or secret (wrong, or the application was deleted). '
              : 'osu.ppy.sh could not be reached the last time; online features wait until it can. ',
        }),
        redo,
      ]),
    );
  }
  children.push(
    note('info', [
      icon('lock'),
      el('span', {
        text: `The client secret is stored encrypted with ${keychainPhrase(status.keychain)}, never in clear text.`,
      }),
    ]),
    note('info', [
      icon('info'),
      el('span', {}, [
        'At most ',
        el('b', { text: String(status.requestsPerMinute) }),
        ' requests a minute, answers cached. Requests in the last minute: ',
        el('b', {
          class: 'num',
          text: `${status.requestsLastMinute} / ${status.requestsPerMinute}`,
          attrs: { 'data-field': 'requests' },
        }),
      ]),
    ]),
  );
  return el('div', { class: 'setting-card', attrs: { 'data-api': 'connected' } }, children);
}

async function confirmRemove(ctx: SettingsContext): Promise<void> {
  const confirmed = await confirmDialog({
    title: 'Remove the osu! API client?',
    name: 'api-remove',
    body: [
      el('p', {
        text: 'Remove the osu! API client from this computer? The online features stop until you connect again. To revoke the secret itself, delete or reset the application on the osu! website.',
      }),
    ],
    confirmLabel: 'Remove',
    compact: true,
  });
  if (!confirmed) return;
  call('osuApi.disconnect', {})
    .then((next) => {
      ctx.data.api = next;
      Object.assign(ctx.wizard, {
        step: 1,
        clientId: '',
        secret: '',
        result: null,
        redo: false,
      });
      ctx.refreshRow('api');
    })
    .catch((error: unknown) => ctx.report(error));
}

function wizardView(ctx: SettingsContext): HTMLElement {
  const { wizard } = ctx;
  const steps = el(
    'ol',
    { class: 'setting-wizard__steps' },
    STEPS.map((title, i) => {
      const number = (i + 1) as 1 | 2 | 3;
      const state = wizard.step === number ? 'current' : wizard.step > number ? 'done' : 'todo';
      const button = el(
        'button',
        {
          class: 'setting-wizard__step',
          attrs: { type: 'button', 'data-step': String(number), 'data-state': state },
        },
        [
          el('span', { class: 'setting-wizard__num' }, [
            state === 'done' ? icon('check') : String(number),
          ]),
          title,
        ],
      );
      button.disabled = number > wizard.step;
      if (state === 'current') button.setAttribute('aria-current', 'step');
      button.addEventListener('click', () => go(ctx, number));
      return el('li', {}, [button]);
    }),
  );
  const body = el('div', { class: 'setting-wizard__body' });
  const foot = el('div', { class: 'setting-wizard__foot' });
  if (wizard.step === 1) stepOne(ctx, body, foot);
  else if (wizard.step === 2) stepTwo(ctx, body, foot);
  else stepThree(ctx, body, foot);
  return el(
    'div',
    { class: 'setting-wizard', attrs: { 'data-api': 'wizard', 'data-step': String(wizard.step) } },
    [steps, body, foot],
  );
}

function go(ctx: SettingsContext, step: 1 | 2 | 3): void {
  ctx.wizard.step = step;
  if (step < 3) ctx.wizard.result = null;
  ctx.refreshRow('api');
}

function stepOne(ctx: SettingsContext, body: HTMLElement, foot: HTMLElement): void {
  const copy = actionButton([icon('copy'), 'Copy'], 'api-copy-callback', () => {
    navigator.clipboard.writeText(CALLBACK_URL).then(
      () => showToast('Copied.', 'success'),
      () => showToast('Copying is not possible here; type it in.', 'warning'),
    );
  });
  body.append(
    el('ol', { class: 'setting-wizard__list' }, [
      el('li', {}, [
        'On the osu! website, sign in and open ',
        el('b', { text: 'Account settings → OAuth' }),
        '.',
      ]),
      el('li', {}, [
        'Press ',
        el('b', { text: 'New OAuth Application' }),
        ' and give it any name, for example “osu-replay-director (my PC)”.',
      ]),
      el('li', {}, [
        'The ',
        el('b', { text: 'Application Callback URL' }),
        ' can stay empty. If the website asks for one, enter:',
      ]),
    ]),
    el('div', { class: 'setting-path-row' }, [
      el('code', { class: 'setting-path mono', text: CALLBACK_URL }),
      copy,
    ]),
    el(
      'a',
      {
        class: 'btn btn--sm',
        attrs: {
          href: OAUTH_PAGE,
          target: '_blank',
          rel: 'noreferrer',
          'data-action': 'api-open-site',
        },
      },
      [icon('external-link'), 'Open the osu! account settings'],
    ),
  );
  foot.append(
    el('span', { class: 'faint', text: 'Step 1 of 3' }),
    el('span', { class: 'setting-card__spacer' }),
    actionButton('I’ve created it — next', 'api-next', () => go(ctx, 2), 'btn--primary'),
  );
}

function stepTwo(ctx: SettingsContext, body: HTMLElement, foot: HTMLElement): void {
  const { wizard } = ctx;
  const id = el('input', {
    attrs: {
      id: 'api-client-id',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'e.g. 12345',
      'data-field': 'client-id',
    },
  });
  id.value = wizard.clientId;
  const secret = el('input', {
    class: 'mono',
    attrs: {
      id: 'api-secret',
      type: wizard.showSecret ? 'text' : 'password',
      autocomplete: 'off',
      spellcheck: 'false',
      maxlength: '200',
      placeholder: '40 characters',
      'data-field': 'secret',
    },
  });
  secret.value = wizard.secret;
  const reveal = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        type: 'button',
        'aria-label': wizard.showSecret ? 'Hide the secret' : 'Show the secret',
        'aria-pressed': String(wizard.showSecret),
        'data-action': 'api-show-secret',
      },
    },
    [icon(wizard.showSecret ? 'eye-off' : 'eye')],
  );
  reveal.addEventListener('click', () => {
    wizard.showSecret = !wizard.showSecret;
    secret.type = wizard.showSecret ? 'text' : 'password';
    reveal.replaceChildren(icon(wizard.showSecret ? 'eye-off' : 'eye'));
    reveal.setAttribute('aria-pressed', String(wizard.showSecret));
    reveal.setAttribute('aria-label', wizard.showSecret ? 'Hide the secret' : 'Show the secret');
  });
  const hint = el('p', { class: 'setting-wizard__hint', attrs: { 'aria-live': 'polite' } });
  const next = actionButton('Next', 'api-next', () => go(ctx, 3), 'btn--primary');
  const check = (): void => {
    wizard.clientId = id.value;
    wizard.secret = secret.value;
    next.disabled = !credentialsComplete(wizard);
    hint.textContent =
      id.value.trim() !== '' && !/^\d+$/.test(id.value.trim()) ? 'The client id is a number.' : '';
  };
  id.addEventListener('input', check);
  secret.addEventListener('input', check);
  check();
  body.append(
    el('p', {
      class: 'faint',
      text: 'The website shows both right after the application is created.',
    }),
    el('div', { class: 'setting-field' }, [
      el('label', { text: 'Client ID', attrs: { for: 'api-client-id' } }),
      el('div', { class: 'input' }, [id]),
    ]),
    el('div', { class: 'setting-field' }, [
      el('label', { text: 'Client Secret', attrs: { for: 'api-secret' } }),
      el('div', { class: 'input' }, [secret, reveal]),
    ]),
    hint,
    note('info', [
      icon('lock'),
      el('span', {
        text: `Treat the secret like a password. Anyone who has it can use the osu! API in your name, and if they misuse it, your osu! account can be restricted. osu-replay-director stores it on this computer only, encrypted${keychainSuffix(ctx.data.api?.keychain)}.`,
      }),
      helpButton('settings-api-secret'),
    ]),
  );
  foot.append(
    actionButton('← Back', 'api-back', () => go(ctx, 1), 'btn--ghost'),
    el('span', { class: 'setting-card__spacer' }),
    next,
  );
}

function stepThree(ctx: SettingsContext, body: HTMLElement, foot: HTMLElement): void {
  const { wizard } = ctx;
  const test = actionButton(
    wizard.testing ? [el('span', { class: 'spinner' }), 'Testing…'] : 'Test connection',
    'api-connect',
    () => {
      wizard.testing = true;
      wizard.result = null;
      ctx.refreshRow('api');
      call('osuApi.connect', {
        clientId: Number(wizard.clientId.trim()),
        clientSecret: wizard.secret,
      })
        .then((status) => {
          ctx.data.api = status;
          // The keychain has the secret now: the page does not keep it a moment longer.
          wizard.secret = '';
          wizard.showSecret = false;
          wizard.result = { ok: true };
        })
        .catch((error: unknown) => {
          const code = (error instanceof IpcCallError ? error.code : null) ?? 'INTERNAL';
          wizard.result = { ok: false, code, message: describeError(error) };
        })
        .finally(() => {
          wizard.testing = false;
          ctx.refreshRow('api');
        });
    },
    'btn--primary',
  );
  test.disabled = wizard.testing || !credentialsComplete(wizard);
  body.append(
    el('p', {
      text: 'The app asks osu! for a token with these credentials. Only when that works are they saved.',
    }),
    test,
  );
  const { result } = wizard;
  if (result?.ok) {
    body.append(
      note('success', [
        icon('circle-check'),
        el('span', {
          text: 'It works. Online leaderboards, score links and pictures of players and beatmaps are available now.',
        }),
      ]),
    );
  } else if (result) {
    body.append(
      note('danger', [
        icon('circle-x'),
        el('span', {
          text: failureText(result.code, result.message),
          attrs: { 'data-field': 'api-error', 'data-code': result.code },
        }),
      ]),
    );
  }
  body.append(
    note('info', [
      icon('info'),
      el('span', {
        text: 'At most 30 requests a minute, answers cached: well within what osu! allows.',
      }),
    ]),
  );
  const finish = actionButton(
    'Finish',
    'api-finish',
    () => {
      Object.assign(wizard, {
        step: 1,
        clientId: '',
        secret: '',
        showSecret: false,
        result: null,
        redo: false,
      });
      ctx.refreshRow('api');
      ctx.refreshRow('privacy');
    },
    'btn--primary',
  );
  finish.disabled = !result?.ok;
  foot.append(
    actionButton('← Back', 'api-back', () => go(ctx, 2), 'btn--ghost'),
    el('span', { class: 'setting-card__spacer' }),
    finish,
  );
}
