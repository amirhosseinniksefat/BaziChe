import { useHead, useNavigate, useQuery, createMemo, Show, h, componentScope } from 'azerothjs';

import Page from '../../../shared/ui/page.ts';
import PersonRecord, { type RecordPart } from '../../social/components/person-record.component.ts';
import ProfileHeader from '../../social/components/profile-header.component.ts';
import Tabs from '../../../shared/ui/tabs.ts';
import ProfileSheet from '../components/profile-sheet.component.ts';
import EmptyState from '../../../shared/ui/empty-state.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import Button from '../../../shared/ui/button.ts';
import Panel from '../../../shared/ui/panel.ts';
import LazyCollection from '../../shop/components/lazy-collection.component.ts';
import { copyText } from '../../../shared/lib/clipboard.ts';
import { sectionsFor } from '../../admin/lib/admin-sections.ts';
import '../../../locales/auth-catalogue.ts';

import { useAccount } from '../stores/account.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useRecord } from '../../games/stores/record.store.ts';
import { useSession } from '../stores/session.store.ts';
import { useSocial } from '../../social/stores/social.store.ts';

const TABS = ['achievements', 'collection', 'games'];

export default function MePage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const overlay = useOverlay();
        const account = useAccount();
        const social = useSocial();
        const record = useRecord();
        const session = useSession();

        const { replace } = useNavigate();
        const address = useQuery();
        const tab = createMemo(() => TABS.find((one) => one === address().tab) ?? 'achievements');
        const show = (id: string) => replace(id === 'achievements' ? '/app/me' : `/app/me?tab=${ id }`);

        const PARTS: Record<string, RecordPart[]> = {
            achievements: ['achievements'],
            collection: [],
            games: ['record', 'history']
        };

        const editProfile = () =>
        {
            void overlay.open(ProfileSheet, {}, { label: locale.t('profile.title') });
        };

        const editPicture = () =>
        {
            void overlay.open(ProfileSheet, { only: 'picture' as const }, { label: locale.t('profile.pictureTitle') });
        };

        useHead({ title: () => locale.t('app.nav.profile') });
        const user = createMemo(() => account.user());
        const held = createMemo(() => record.record());
        const stats = createMemo(() => { const heldNow = held(); return [
            { label: locale.t('profile.stat.friends'), value: social.friends().length },
            { label: locale.t('profile.stat.games'), value: (heldNow?.games ?? []).reduce((sum, one) => sum + one.played, 0) },
            { label: locale.t('profile.stat.achievements'), value: (heldNow?.achievements.scopes ?? []).reduce((total, one) => total + one.earned, 0) }
        ]; });
        const share = async () =>
        {
            const link = `${ window.location.origin }/app/people/${ user()?.handle ?? '' }`;
            await copyText(link, 'me.shared');
        };
        const staffed = createMemo(() => sectionsFor(session.account()?.staff ?? null).length > 0);

        /**
         * A guest is an account with no email yet: guest entry made it on this device,
         * and registration has not happened. A registered account always has an email.
         */
        const guest = createMemo(() => session.signedIn() && session.account()?.email === undefined);

        /** A guest who converted but has not verified the email yet: the account exists, but it is not activated. */
        const unverified = createMemo(() => session.signedIn() && session.account()?.email !== undefined && session.account()?.emailVerified === false);

        return Page({
            get label() { return locale.t('app.nav.profile'); },
            children: () => Show({
                get when() { return user() !== null; },
                fallback: () => EmptyState({
                    icon: 'me',
                    heading: true,
                    get title() { return locale.t('person.notFound'); },
                    get action() { return locale.t('app.nav.home'); },
                    to: '/app',
                    class: 'py-12'
                }),
                children: () => h('div', { class: 'flex flex-col gap-6' },
                    ProfileHeader({
                        get person() { return user()!; },
                        get presence() { return null; },
                        get bio() { return user()!.bio; },
                        get stats() { return stats(); },
                        get progress() { return held()?.progress ?? null; },
                        get joined() { return session.account()?.joinedAt ?? ''; },
                        get theme() { return session.account()?.theme; },
                        get effect() { return session.account()?.effect; },
                        get pictureLabel() { return locale.t('profile.pictureChange'); },
                        get onPicture() { return editPicture; },
                        mine: true,
                        get corner()
                        {
                            return h('span', { class: 'contents' },
                                Show({
                                    get when() { return staffed(); },
                                    children: () => IconButton({
                                        icon: 'shield',
                                        get label() { return locale.t('me.admin'); },
                                        variant: 'bare',
                                        size: 'xs',
                                        to: '/admin'
                                    })
                                }),
                                IconButton({
                                    icon: 'settings',
                                    get label() { return locale.t('me.settings'); },
                                    variant: 'bare',
                                    size: 'xs',
                                    to: '/app/me/settings'
                                }),
                                IconButton({
                                    icon: 'edit',
                                    get label() { return locale.t('me.edit'); },
                                    variant: 'bare',
                                    size: 'xs',
                                    get onClick() { return editProfile; }
                                }),
                                IconButton({
                                    icon: 'share',
                                    get label() { return locale.t('me.share'); },
                                    variant: 'bare',
                                    size: 'xs',
                                    onClick: () => void share()
                                })
                            );
                        }
                    }),
                    // A converted guest whose email is not verified yet: the account is not
                    // activated until the code is entered, and the verify page is where it goes.
                    Show({
                        get when() { return unverified(); },
                        children: () => Panel({
                            stack: 'sm',
                            class: '@2xl:flex-row @2xl:items-center @2xl:justify-between',
                            children: () => [
                                h('div', { class: 'flex min-w-0 flex-col gap-1' },
                                    h('span', { class: 'text-ui-md font-semibold text-text' },
                                        () => locale.t('auth.verifyEmail.title')
                                    ),
                                    h('span', { class: 'text-ui-sm text-muted' },
                                        () => locale.t('auth.verifyEmail.lead', { email: session.account()?.email ?? '' })
                                    )
                                ),
                                Button({
                                    variant: 'outline',
                                    leading: 'mail',
                                    to: `/verify-email?email=${ encodeURIComponent(session.account()?.email ?? '') }`,
                                    class: 'w-full @2xl:w-auto',
                                    children: () => locale.t('auth.verifyEmail.go')
                                })
                            ]
                        })
                    }),
                    // A guest completes registration here: the same form upgrades the account
                    // in place, and the سکه and the looks carry over to it.
                    Show({
                        get when() { return guest(); },
                        children: () => Panel({
                            stack: 'sm',
                            class: '@2xl:flex-row @2xl:items-center @2xl:justify-between',
                            children: () => [
                                h('div', { class: 'flex min-w-0 flex-col gap-1' },
                                    h('span', { class: 'text-ui-md font-semibold text-text' },
                                        () => locale.t('auth.convert.title')
                                    ),
                                    h('span', { class: 'text-ui-sm text-muted' },
                                        () => locale.t('auth.convert.note')
                                    )
                                ),
                                Button({
                                    variant: 'outline',
                                    leading: 'key',
                                    to: '/register?next=/app/me',
                                    class: 'w-full @2xl:w-auto',
                                    children: () => locale.t('auth.convert.title')
                                })
                            ]
                        })
                    }),
                    h('div',
                        {
                            class: 'sticky top-[calc(var(--page-pad)*-1)] z-10 bleed bleed-pad -mb-2 bg-void/85 backdrop-blur-md backdrop-saturate-150'
                        },
                        Tabs({
                            get label() { return locale.t('me.tabs'); },
                            get value() { return tab(); },
                            get onChange() { return show; },
                            get items()
                            {
                                return [
                                    { id: 'achievements', label: locale.t('me.tab.achievements') },
                                    { id: 'collection', label: locale.t('me.tab.collection') },
                                    { id: 'games', label: locale.t('me.tab.games') }
                                ];
                            }
                        })
                    ),
                    // Mounted on every tab, Collection's included: it holds the record open, and the
                    // header's level and counts read from it, so they would empty out without it.
                    PersonRecord({
                        get handle() { return user()!.handle; },
                        history: true,
                        mine: true,
                        get show() { return PARTS[tab()]; }
                    }),
                    Show({
                        get when() { return tab() === 'collection'; },
                        children: () => LazyCollection()
                    })
                )
            })
        });
    });
}
