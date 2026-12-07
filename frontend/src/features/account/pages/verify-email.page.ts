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
import TextField from '../../../shared/ui/text-field.ts';
import '../../../locales/auth-catalogue.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { safeNext } from '../lib/guards.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useSession } from '../stores/session.store.ts';

/**
 * The step that activates a registered account: the six-digit code sent to the email at
 * registration (or sent again from here), checked against the account it was sent to.
 *
 * Reached from the register page with `?email=`, and from the sign-in page when a sign-in is
 * refused for an unverified email. Until this step passes, a new account has no session at all;
 * a converting guest keeps playing on the guest session, and the profile keeps asking until
 * the email is verified.
 */
export default function VerifyEmailPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const session = useSession();
        const { navigate } = useNavigate();
        const query = useQuery();
        const onward = () => navigate(safeNext(query().next), { replace: true });

        const emailed = () =>
        {
            const one = query().email;
            return typeof one === 'string' ? one : Array.isArray(one) ? one[0] ?? '' : '';
        };

        const [email, setEmail] = createSignal(emailed());
        const [code, setCode] = createSignal('');
        const [tried, setTried] = createSignal(false);
        const [busy, setBusy] = createSignal(false);
        const [failed, setFailed] = createSignal<MessageKey | null>(null);
        const [sent, setSent] = createSignal(false);
        const [resending, setResending] = createSignal(false);

        const emailOk = createMemo(() => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email().trim().toLowerCase()));
        const codeOk = createMemo(() => /^\d{6}$/.test(code().trim()));

        useHead({ title: () => `${ locale.t('auth.verifyEmail.title') } · ${ locale.t('brand.name') }` });

        const submit = async (event: Event) =>
        {
            event.preventDefault();

            if (busy())
            {
                return;
            }

            setTried.set(true);
            setFailed.set(null);

            if (!emailOk() || !codeOk())
            {
                return;
            }

            setBusy.set(true);

            try
            {
                const state = await client.auth.emailVerify({ input: { email: email().trim().toLowerCase(), code: code().trim() } });

                if (state.account === undefined)
                {
                    setFailed.set('auth.error.failed');
                    return;
                }

                session.establish(state.account);
                onward();
            }
            catch (error)
            {
                setFailed.set(
                    error instanceof ApiError && error.code === 'auth-code'
                        ? 'auth.error.wrongCode'
                        : whyFailed(error, 'auth.error.failed')
                );
            }
            finally
            {
                setBusy.set(false);
            }
        };

        const resend = async () =>
        {
            if (resending() || !emailOk())
            {
                return;
            }

            setResending.set(true);
            setFailed.set(null);

            try
            {
                await client.auth.emailCode({ input: { email: email().trim().toLowerCase() } });
                setSent.set(true);
            }
            catch (error)
            {
                setFailed.set(
                    error instanceof ApiError && error.code === 'auth-code-soon'
                        ? 'auth.error.codeSoon'
                        : whyFailed(error, 'auth.error.failed')
                );
            }
            finally
            {
                setResending.set(false);
            }
        };

        return Screen({
            get title() { return locale.t('auth.verifyEmail.title'); },
            corner: LanguageSwitch({ iconOnly: true, glass: true }),
            children: [
                Card({
                    onSubmit: (event) => void submit(event),
                    children: [
                        Alert({ look: 'line', center: true, get show() { return true; }, get text() { return locale.t('auth.verifyEmail.lead', { email: email() }); } }),
                        Stack({
                            gap: 3,
                            children: [
                                TextField({
                                    id: 've-email',
                                    name: 'email',
                                    type: 'email',
                                    icon: 'mail',
                                    glass: true,
                                    get label() { return locale.t('auth.register.email'); },
                                    get error() { return tried() && !emailOk() ? locale.t('auth.error.badEmail') : ''; },
                                    get value() { return email(); },
                                    onInput: (value) => setEmail.set(value),
                                    autocomplete: 'email',
                                    enterkeyhint: 'next'
                                }),
                                TextField({
                                    id: 've-code',
                                    name: 'code',
                                    icon: 'key',
                                    glass: true,
                                    get label() { return locale.t('auth.verifyEmail.code'); },
                                    get error() { return tried() && !codeOk() ? locale.t('auth.error.wrongCode') : ''; },
                                    get value() { return code(); },
                                    onInput: (value) => setCode.set(value.replace(/\D/g, '').slice(0, 6)),
                                    maxlength: 6,
                                    autocomplete: 'one-time-code',
                                    enterkeyhint: 'go'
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
                                    children: () => locale.t('auth.verifyEmail.submit')
                                }),
                                Button({
                                    variant: 'ghost',
                                    size: 'lg',
                                    block: true,
                                    get disabled() { return resending(); },
                                    onClick: () => void resend(),
                                    children: () => locale.t('auth.verifyEmail.resend')
                                })
                            ]
                        }),
                        Alert({ look: 'line', center: true, get show() { return sent(); }, get text() { return locale.t('auth.verifyEmail.sent', { email: email() }); } }),
                        Alert({ look: 'line', center: true, get show() { return true; }, get text() { return locale.t('auth.verifyEmail.noCode'); } }),
                        Alert({ look: 'box', get show() { return failed() !== null; }, get text() { const said = failed(); return said === null ? '' : locale.t(said); } })
                    ]
                }),
                Show({
                    get when() { return !session.signedIn(); },
                    children: () => Button({
                        variant: 'ghost',
                        size: 'lg',
                        block: true,
                        onClick: () => navigate('/sign-in'),
                        children: () => locale.t('auth.signIn.title')
                    })
                })
            ]
        });
    });
}
