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
 * The way back in with a username and password: the login is the username or the mobile
 * number, and the server signs the account in, so the reader lands straight in the app.
 */
export default function LoginPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const session = useSession();
        const { navigate } = useNavigate();
        const query = useQuery();
        const onward = () => navigate(safeNext(query().next), { replace: true });

        const [login, setLogin] = createSignal('');
        const [password, setPassword] = createSignal('');
        const [tried, setTried] = createSignal(false);
        const [busy, setBusy] = createSignal(false);
        const [failed, setFailed] = createSignal<MessageKey | null>(null);
        const [unverified, setUnverified] = createSignal(false);

        const loginOk = createMemo(() => login().trim() !== '');
        const passwordOk = createMemo(() => password() !== '');

        useHead({ title: () => `${ locale.t('auth.signIn.title') } · ${ locale.t('brand.name') }` });

        const submit = async (event: Event) =>
        {
            event.preventDefault();

            if (busy())
            {
                return;
            }

            setTried.set(true);
            setFailed.set(null);
            setUnverified.set(false);

            if (!loginOk() || !passwordOk())
            {
                return;
            }

            setBusy.set(true);

            try
            {
                const state = await client.auth.signIn({ input: { login: login().trim(), password: password() } });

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
                // An account whose email was never verified cannot sign in yet: the code is
                // waiting in its email, and the verify page is where it goes.
                if (error instanceof ApiError && error.code === 'auth-email-unverified')
                {
                    setFailed.set('auth.error.emailUnverified');
                    setUnverified.set(true);
                    return;
                }

                setFailed.set(
                    error instanceof ApiError && error.status === 401
                        ? 'auth.error.wrongPassword'
                        : error instanceof ApiError && error.status === 404
                            ? 'auth.error.noAccount'
                            : whyFailed(error, 'auth.error.failed')
                );
            }
            finally
            {
                setBusy.set(false);
            }
        };

        return Screen({
            get title() { return locale.t('auth.signIn.title'); },
            corner: LanguageSwitch({ iconOnly: true, glass: true }),
            children: [
                Card({
                    onSubmit: (event) => void submit(event),
                    children: [
                        Stack({
                            gap: 3,
                            children: [
                                TextField({
                                    id: 'si-login',
                                    name: 'login',
                                    icon: 'person',
                                    glass: true,
                                    get label() { return locale.t('auth.signIn.login'); },
                                    get hint() { return locale.t('auth.signIn.lead'); },
                                    get error() { return tried() && !loginOk() ? locale.t('auth.error.emptyLogin') : ''; },
                                    get value() { return login(); },
                                    onInput: (value) => setLogin.set(value),
                                    autocomplete: 'username',
                                    enterkeyhint: 'next'
                                }),
                                TextField({
                                    id: 'si-password',
                                    name: 'password',
                                    type: 'password',
                                    icon: 'lock',
                                    glass: true,
                                    get label() { return locale.t('auth.signIn.password'); },
                                    get error() { return tried() && !passwordOk() ? locale.t('auth.error.emptyPassword') : ''; },
                                    get value() { return password(); },
                                    onInput: (value) => setPassword.set(value),
                                    autocomplete: 'current-password',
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
                                    children: () => locale.t('auth.signIn.submit')
                                }),
                                Button({
                                    variant: 'ghost',
                                    size: 'lg',
                                    block: true,
                                    onClick: () => navigate('/register'),
                                    children: () => locale.t('auth.signIn.noAccount')
                                })
                            ]
                        }),
                        Alert({ look: 'box', get show() { return failed() !== null; }, get text() { const said = failed(); return said === null ? '' : locale.t(said); } }),
                        Show({
                            get when() { return unverified(); },
                            children: () => Button({
                                variant: 'outline',
                                size: 'lg',
                                block: true,
                                onClick: () =>
                                {
                                    const typed = login().trim();
                                    navigate(typed.includes('@') ? `/verify-email?email=${ encodeURIComponent(typed.toLowerCase()) }` : '/verify-email');
                                },
                                children: () => locale.t('auth.verifyEmail.go')
                            })
                        })
                    ]
                })
            ]
        });
    });
}
