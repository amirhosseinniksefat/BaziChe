import { componentScope, createMemo, createSignal, useHead, useNavigate, useQuery } from 'azerothjs';

import '../../../shared/icons/all.ts';
import { shrinkPicture } from '../../../shared/lib/picture.ts';
import { client } from '../../../shared/api/api.ts';
import Action from '../../../shared/ui/action.ts';
import Alert from '../../../shared/ui/alert.ts';
import Button from '../../../shared/ui/button.ts';
import Card from '../../../shared/ui/card.ts';
import Img from '../../../shared/ui/img.ts';
import LanguageSwitch from '../../../shared/ui/language-switch.ts';
import PictureChoices from '../../../shared/ui/picture-choices.ts';
import PicturePicker from '../../../shared/ui/picture-picker.ts';
import Screen from '../../../shared/ui/screen.ts';
import Stack from '../../../shared/ui/stack.ts';
import TextField from '../../../shared/ui/text-field.ts';
import '../../../locales/app-catalogue.ts';
import '../../../locales/auth-catalogue.ts';
import type { MessageKey } from '../../../locales/en.ts';
import type { SignedOutWhy } from '../components/sign-out.ts';
import { safeNext } from '../lib/guards.ts';
import { useAccount } from '../stores/account.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useSession } from '../stores/session.store.ts';

/** The starter faces in `public/faces`. The first is chosen to begin with. */
export const FACES = ['hoodie', 'white-hoodie'] as const;

type Face = typeof FACES[number];

/** What the page says when the app sent the reader back here, by the `why` a sign-out left in the address. */
const WHY: Record<SignedOutWhy, MessageKey> = { ended: 'wallet.ended' };

const whyOf = (value: unknown) => (typeof value === 'string' && Object.hasOwn(WHY, value) ? WHY[value as SignedOutWhy] : null);

/** A name short enough for a seat plate at the table, and long enough to be told apart. */
export const NAME_LEAST = 3;
export const NAME_MOST = 20;

/** A starter face in its square: what the avatars show, and the picture the new profile keeps. */
const pictureSrc = (face: Face) => `/faces/${ face }.webp`;

/**
 * Where somebody who is not signed in lands: a face, a name, and they are in.
 *
 * Start is the guest way in — a display name, no form — so it alone glows, with the device-only
 * line under it. The server creates the guest account and signs it in; the name and the chosen
 * face are written as its profile, through the same upload and profile routes the profile sheet
 * uses, so nothing about an account made here differs from one made anywhere else.
 *
 * One browser is one account only while the session lasts: the guest account lives on this
 * device until registration, which is what makes it portable. Signing in (username and password)
 * and registering are the ways back in with a name that works on every device.
 *
 * The page does not sign that account in by itself as it opens: a sign-out lands here, and it has
 * to stay signed out until the person presses Start.
 *
 * It is also the way back in. A sign-out, an ended session and a page under `/app` opened without one
 * all land here, with `next` (where to go once in) and `why` (said in a note) in the address.
 *
 * The page is built only from `shared/ui`'s pieces, in the app's own colours: no element and no class
 * of its own (the UI layer rule in `frontend-ui`).
 */
export default function OnboardingPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const account = useAccount();
        const session = useSession();
        const { navigate } = useNavigate();
        const query = useQuery();
        const why = createMemo(() => whyOf(query().why));
        /** Where the reader goes once in: the `/app` page that sent them here, or Home. */
        const onward = () => navigate(safeNext(query().next), { replace: true });

        /** The sign-in and register pages, keeping the `next` this page was sent with. */
        const nexted = (path: string) =>
        {
            const next = query().next;
            const one = Array.isArray(next) ? next[0] : next;
            return one === undefined || one === '' ? path : `${ path }?next=${ encodeURIComponent(one) }`;
        };

        // 'own' is a picture brought from the device, already squared and shrunk, kept in `own`.
        const [face, setFace] = createSignal<Face | 'own'>(FACES[0]);
        const [own, setOwn] = createSignal<{ data: string; preview: string } | null>(null);
        const [name, setName] = createSignal('');
        const [tried, setTried] = createSignal(false);
        const [busy, setBusy] = createSignal(false);
        const [failed, setFailed] = createSignal(false);
        const [unreadable, setUnreadable] = createSignal(false);

        const short = createMemo(() => name().trim().length < NAME_LEAST);
        const refused = createMemo(() => tried() && short());

        let field: HTMLInputElement | undefined;
        /** Shrinks a picture from the device as soon as it is chosen, so the avatar shows what will be kept. */
        const pick = async (file: File) =>
        {
            try
            {
                setOwn.set(await shrinkPicture(file));
                setFace.set('own');
                setUnreadable.set(false);
            }
            catch
            {
                // Not a picture this browser can read: the face already chosen stays, and the page says why.
                setUnreadable.set(true);
            }
        };

        useHead({ title: () => `${ locale.t('onboarding.title') } · ${ locale.t('brand.name') }` });

        const start = async (event: Event) =>
        {
            event.preventDefault();

            if (busy())
            {
                return;
            }

            setTried.set(true);
            setFailed.set(false);

            if (short())
            {
                field?.focus();
                return;
            }

            setBusy.set(true);

            try
            {
                const state = await client.auth.guest({ input: { name: name().trim() } });

                if (state.account === undefined)
                {
                    setFailed.set(true);
                    return;
                }

                session.establish(state.account);

                const chosen = face();
                const mine = own();
                const data = chosen === 'own' && mine !== null
                    ? mine.data
                    : (await shrinkPicture(await fetch(pictureSrc(chosen === 'own' ? FACES[0] : chosen)).then((response) => response.blob()))).data;
                const avatar = await account.uploadAvatar(data);

                await account.setProfile({ displayName: name().trim(), bio: state.account.bio, avatar });
                onward();
            }
            catch
            {
                setFailed.set(true);
            }
            finally
            {
                setBusy.set(false);
            }
        };

        /** The face the avatar shows: the picture brought from the device, or the starter face chosen. */
        const shown = () =>
        {
            const chosen = face();
            const mine = own();

            return chosen === 'own' && mine !== null ? mine.preview : pictureSrc(chosen === 'own' ? FACES[0] : chosen);
        };

        return Screen({
            get title() { return locale.t('onboarding.title'); },
            corner: LanguageSwitch({ iconOnly: true, glass: true }),
            children: [
                // The emblem over the wordmark, one drawing in the brand's own colours.
                Img({ src: '/images/onboarding.svg', get alt() { return locale.t('brand.name'); }, width: 290, height: 233, size: 'md' }),

                // Why the app sent the reader back here: a session that ended.
                Alert({ look: 'note', get show() { return why() !== null; }, get text() { const said = why(); return said === null ? '' : locale.t(said); } }),

                Card({
                    onSubmit: (event) => void start(event),
                    children: [
                        PicturePicker({
                            get src() { return shown(); },
                            get label() { return locale.t('onboarding.upload'); },
                            get disabled() { return busy(); },
                            onPick: (file) => void pick(file)
                        }),

                        Stack({
                            gap: 3,
                            children: [
                                PictureChoices({
                                    name: 'face',
                                    get legend() { return locale.t('onboarding.face'); },
                                    items: FACES,
                                    get value() { return face(); },
                                    src: pictureSrc,
                                    label: (index) => locale.t('onboarding.faceN', { number: index + 1 }),
                                    onChange: (one) =>
                                    {
                                        setFace.set(one);
                                        setUnreadable.set(false);
                                    }
                                }),
                                Alert({ look: 'line', center: true, get show() { return unreadable(); }, get text() { return locale.t('profile.pictureFailed'); } })
                            ]
                        }),

                        TextField({
                            id: 'ob-name',
                            name: 'name',
                            icon: 'person',
                            glass: true,
                            get label() { return locale.t('onboarding.name'); },
                            get hint() { return locale.t('onboarding.nameHint'); },
                            get placeholder() { return locale.t('onboarding.namePlaceholder'); },
                            get error() { return refused() ? locale.t('onboarding.nameShort') : ''; },
                            get value() { return name(); },
                            onInput: (value) => setName.set(value),
                            maxlength: NAME_MOST,
                            autocomplete: 'nickname',
                            enterkeyhint: 'go',
                            ref: (element) => field = element
                        }),

                        Stack({
                            gap: 2,
                            children: [
                                // Start is the guest way in — no form — so it alone glows, with the device-only line under it.
                                Action({
                                    look: 'primary',
                                    size: 'lg',
                                    block: true,
                                    submit: true,
                                    glass: true,
                                    get busy() { return busy(); },
                                    children: () => locale.t('auth.guest.enter')
                                }),
                                Alert({ look: 'line', center: true, get show() { return true; }, get text() { return locale.t('auth.guest.note'); } })
                            ]
                        }),

                        Alert({ look: 'box', get show() { return failed(); }, get text() { return locale.t('onboarding.failed'); } })
                    ]
                }),

                Stack({
                    gap: 2,
                    children: [
                        // Username and password, and registering: the ways in with a name that works on every device.
                        Button({
                            variant: 'ghost',
                            size: 'lg',
                            block: true,
                            onClick: () => navigate(nexted('/sign-in')),
                            children: () => locale.t('auth.signIn.title')
                        }),
                        Button({
                            variant: 'ghost',
                            size: 'lg',
                            block: true,
                            onClick: () => navigate(nexted('/register')),
                            children: () => locale.t('auth.register.title')
                        })
                    ]
                })
            ]
        });
    });
}
