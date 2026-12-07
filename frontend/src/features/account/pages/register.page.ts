import { componentScope, createMemo, createSignal, Show, useHead, useNavigate, useQuery } from 'azerothjs';

import { ApiError, client } from '../../../shared/api/api.ts';
import { whyFailed } from '../../../shared/lib/failure.ts';
import Action from '../../../shared/ui/action.ts';
import Alert from '../../../shared/ui/alert.ts';
import Button from '../../../shared/ui/button.ts';
import Card from '../../../shared/ui/card.ts';
import LanguageSwitch from '../../../shared/ui/language-switch.ts';
import Screen from '../../../shared/ui/screen.ts';
import Stack from '../../../shared/ui/stack.ts';
import Toggle from '../../../shared/ui/switch.ts';
import TextField from '../../../shared/ui/text-field.ts';
import '../../../locales/auth-catalogue.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useSession } from '../stores/session.store.ts';

/** A username: 2 to 32 letters and digits, with dots, _ and - allowed inside, never at the ends. */
export const HANDLE_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,30}[A-Za-z0-9])?$/;

/** A password: at least 8 characters, with a letter and a digit. */
export const passwordOk = (password: string) => password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);

/** An email address: trimmed and lower case, with the shape the server checks. */
export const emailOk = (email: string) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email.trim().toLowerCase());

/**
 * An Iranian mobile as the server takes it: `0912…`, `+98912…` and `98912…` are the same number,
 * and the saved form is always `+98…`.
 */
export function normalizePhone(raw: string): string | null
{
    const digits = raw.replace(/[\s-]/g, '');
    const match = /^(?:\+98|98|0)?(9\d{9})$/.exec(digits);

    return match === null ? null : `+98${ match[1] }`;
}

/** The server's refusal word for a failed registration, mapped to the message that names the field to fix. */
const failureOf = (error: unknown): MessageKey =>
{
    if (!(error instanceof ApiError))
    {
        return whyFailed(error, 'auth.error.failed');
    }

    switch (error.code)
    {
        case 'auth-handle': return 'auth.error.handleTaken';
        case 'auth-phone-taken': return 'auth.error.phoneTaken';
        case 'auth-email-taken': return 'auth.error.emailTaken';
        case 'auth-password-mismatch': return 'auth.error.passwordMismatch';
        case 'auth-age': return 'auth.error.notAdult';
        case 'auth-phone': return 'auth.error.badPhone';
        case 'auth-email': return 'auth.error.badEmail';
        case 'auth-password': return 'auth.error.shortPassword';
        case 'auth-registered': return 'auth.error.alreadyRegistered';
        default: return whyFailed(error, 'auth.error.failed');
    }
};

/**
 * Where somebody without an account lands: a username, a password typed twice, an email address,
 * an Iranian mobile number, and the 18-or-older confirmation — and they are in, once the
 * activation code sent to the email is verified on the next page.
 *
 * The phone is collected, never verified by text at signup: the activation code goes to the email
 * instead, and SMS verification of the number is a later, optional step.
 */
export default function RegisterPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const session = useSession();
        const { navigate } = useNavigate();
        const query = useQuery();

        const [handle, setHandle] = createSignal('');
        const [password, setPassword] = createSignal('');
        const [passwordConfirm, setPasswordConfirm] = createSignal('');
        const [email, setEmail] = createSignal('');
        const [phone, setPhone] = createSignal('');
        const [adult, setAdult] = createSignal(false);
        const [tried, setTried] = createSignal(false);
        const [busy, setBusy] = createSignal(false);
        const [failed, setFailed] = createSignal<MessageKey | null>(null);

        const handleOk = createMemo(() => HANDLE_PATTERN.test(handle().trim()));
        const phoneOk = createMemo(() => normalizePhone(phone()) !== null);
        const phoneAs = createMemo(() => normalizePhone(phone()));
        const passwordGood = createMemo(() => passwordOk(password()));
        const passwordsMatch = createMemo(() => passwordConfirm() === password());
        const emailGood = createMemo(() => emailOk(email()));

        /**
         * A signed-in caller is a guest completing registration: the same POST upgrades the
         * guest account in place (same user id — the سکه and the looks carry over), and a
         * refusal leaves the guest session untouched, so they keep playing.
         */
        const converting = createMemo(() => session.signedIn());

        useHead({ title: () => `${ locale.t('auth.register.title') } · ${ locale.t('brand.name') }` });

        const submit = async (event: Event) =>
        {
            event.preventDefault();

            if (busy())
            {
                return;
            }

            setTried.set(true);
            setFailed.set(null);

            if (!handleOk() || !passwordGood() || !passwordsMatch() || !emailGood() || !phoneOk() || !adult())
            {
                return;
            }

            setBusy.set(true);

            try
            {
                const registered = await client.auth.register({ input: {
                    handle: handle().trim(),
                    password: password(),
                    passwordConfirm: passwordConfirm(),
                    email: email().trim().toLowerCase(),
                    phone: phoneAs()!,
                    adult: adult()
                } });

                if (registered.account === undefined)
                {
                    setFailed.set('auth.error.failed');
                    return;
                }

                // A converting guest keeps the session it already has, under the account it just
                // became; a new account signs in only when the email code is verified, on the
                // next page, so nothing is established here for one.
                if (converting())
                {
                    session.establish(registered.account);
                }

                const next = query().next;
                const one = Array.isArray(next) ? next[0] : next;
                const to = `/verify-email?email=${ encodeURIComponent(email().trim().toLowerCase()) }${ one === undefined || one === '' ? '' : `&next=${ encodeURIComponent(one) }` }`;
                navigate(to);
            }
            catch (error)
            {
                setFailed.set(failureOf(error));
            }
            finally
            {
                setBusy.set(false);
            }
        };

        return Screen({
            get title() { return locale.t('auth.register.title'); },
            corner: LanguageSwitch({ iconOnly: true, glass: true }),
            children: [
                Card({
                    onSubmit: (event) => void submit(event),
                    children: [
                        Show({
                            get when() { return converting(); },
                            children: () => Alert({ look: 'line', center: true, get show() { return true; }, get text() { return locale.t('auth.convert.note'); } })
                        }),
                        Stack({
                            gap: 3,
                            children: [
                                TextField({
                                    id: 'rg-handle',
                                    name: 'handle',
                                    icon: 'person',
                                    glass: true,
                                    get label() { return locale.t('auth.register.username'); },
                                    get hint() { return locale.t('auth.register.usernameHint'); },
                                    get error() { return tried() && !handleOk() ? locale.t('auth.error.badHandle') : ''; },
                                    get value() { return handle(); },
                                    onInput: (value) => setHandle.set(value),
                                    maxlength: 32,
                                    autocomplete: 'username',
                                    enterkeyhint: 'next'
                                }),
                                TextField({
                                    id: 'rg-password',
                                    name: 'password',
                                    type: 'password',
                                    icon: 'lock',
                                    glass: true,
                                    get label() { return locale.t('auth.register.password'); },
                                    get hint() { return locale.t('auth.register.passwordHint'); },
                                    get error() { return tried() && !passwordGood() ? locale.t('auth.error.shortPassword') : ''; },
                                    get value() { return password(); },
                                    onInput: (value) => setPassword.set(value),
                                    autocomplete: 'new-password',
                                    enterkeyhint: 'next'
                                }),
                                TextField({
                                    id: 'rg-password-confirm',
                                    name: 'passwordConfirm',
                                    type: 'password',
                                    icon: 'lock',
                                    glass: true,
                                    get label() { return locale.t('auth.register.passwordConfirm'); },
                                    get hint() { return locale.t('auth.register.passwordConfirmHint'); },
                                    get error() { return tried() && !passwordsMatch() ? locale.t('auth.error.passwordMismatch') : ''; },
                                    get value() { return passwordConfirm(); },
                                    onInput: (value) => setPasswordConfirm.set(value),
                                    autocomplete: 'new-password',
                                    enterkeyhint: 'next'
                                }),
                                TextField({
                                    id: 'rg-email',
                                    name: 'email',
                                    type: 'email',
                                    icon: 'mail',
                                    glass: true,
                                    get label() { return locale.t('auth.register.email'); },
                                    get hint() { return locale.t('auth.register.emailHint'); },
                                    get error() { return tried() && !emailGood() ? locale.t('auth.error.badEmail') : ''; },
                                    get value() { return email(); },
                                    onInput: (value) => setEmail.set(value),
                                    autocomplete: 'email',
                                    enterkeyhint: 'next'
                                }),
                                TextField({
                                    id: 'rg-phone',
                                    name: 'phone',
                                    icon: 'phone',
                                    glass: true,
                                    get label() { return locale.t('auth.register.phone'); },
                                    get hint()
                                    {
                                        const shown = phoneAs();
                                        return shown === null
                                            ? locale.t('auth.register.phoneHint')
                                            : locale.t('auth.register.phoneAs', { phone: shown });
                                    },
                                    get error() { return tried() && !phoneOk() ? locale.t('auth.error.badPhone') : ''; },
                                    get value() { return phone(); },
                                    onInput: (value) => setPhone.set(value),
                                    maxlength: 14,
                                    autocomplete: 'tel',
                                    enterkeyhint: 'go'
                                }),
                                Toggle({
                                    get checked() { return adult(); },
                                    get label() { return locale.t('auth.register.adult'); },
                                    get description() { return locale.t('auth.register.adultNote'); },
                                    onChange: (checked) => setAdult.set(checked)
                                }),
                                Show({
                                    get when() { return tried() && !adult(); },
                                    children: () => Alert({ look: 'line', center: true, get show() { return true; }, get text() { return locale.t('auth.error.notAdult'); } })
                                })
                            ]
                        }),
                        Stack({
                            gap: 2,
                            children: [
                                Action({
                                    look: 'primary',
                                    size: 'lg',
                                    block: true,
                                    submit: true,
                                    glass: true,
                                    get busy() { return busy(); },
                                    children: () => locale.t('auth.register.submit')
                                }),
                                Show({
                                    get when() { return !converting(); },
                                    children: () => Button({
                                        variant: 'ghost',
                                        size: 'lg',
                                        block: true,
                                        onClick: () => navigate('/sign-in'),
                                        children: () => locale.t('auth.register.haveAccount')
                                    })
                                })
                            ]
                        }),
                        Alert({ look: 'box', get show() { return failed() !== null; }, get text() { const said = failed(); return said === null ? '' : locale.t(said); } })
                    ]
                })
            ]
        });
    });
}
