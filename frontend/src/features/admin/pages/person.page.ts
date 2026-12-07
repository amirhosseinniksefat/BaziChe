import { createResource, Link, untrack, useHead, useParams, createSignal, createMemo, h, Show, For, componentScope } from 'azerothjs';

import { may, adminOutranks as outranks, type ClearPart } from '../../../../../backend/src/contract.ts';
import type { AdminPerson } from '../../../../../backend/src/contract.ts';
import { ApiError, client } from '../../../shared/api/api.ts';
import type { GiveAsk } from '../components/give-look-sheet.component.ts';
import LogEntry from '../components/log-entry.component.ts';
import PersonActions from '../components/person-actions.component.ts';
import type { AdminLook } from '../components/person-look.component.ts';
import PersonLooks from '../components/person-looks.component.ts';
import Said from '../components/said.component.ts';
import type { SuspendAsk } from '../components/suspend-sheet.component.ts';
import When from '../../../shared/ui/when.ts';
import PersonRecord, { type RecordPart } from '../../social/components/person-record.component.ts';
import Avatar from '../../../shared/ui/avatar.ts';
import Badge from '../../../shared/ui/badge.ts';
import Button from '../../../shared/ui/button.ts';
import EmptyState from '../../../shared/ui/empty-state.ts';
import LoadMore from '../../../shared/ui/load-more.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import Field from '../../../shared/ui/field.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import Panel from '../../../shared/ui/panel.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import Tabs from '../../../shared/ui/tabs.ts';
import TextArea from '../../../shared/ui/text-area.ts';
import type { GameId } from '../../../shared/data/games.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { copyText } from '../../../shared/lib/clipboard.ts';
import { focusFirstInvalid } from '../../../shared/lib/form.ts';
import { createGuesses, type Guess } from '../../../shared/lib/guess.ts';
import { useAddress } from '../../../shared/lib/page-param.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { itemName } from '../../shop/lib/shop.ts';
import { CATEGORY_WORDS, handleParts, ROLE_WORDS, STATUS_WORDS, TERM_WORDS, whyStaffRefused } from '../lib/staff-words.ts';
import { REPORT_TONES } from '../lib/report-status.ts';
import { shortAddress } from '../../wallet/lib/wallet.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useCatalogue } from '../../games/stores/catalogue.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useSession } from '../../account/stores/session.store.ts';

type Seen = AdminPerson['sessions'][number];

interface Older
{
    from: string;
    rows: AdminPerson['history'];
    cursor: string | undefined;
}

const RESULT_WORDS: Record<AdminPerson['games'][number]['result'], MessageKey> = {
    won: 'history.result.won',
    drawn: 'history.result.drawn',
    lost: 'history.result.lost',
    abandoned: 'history.result.abandoned',
    void: 'history.result.void'
};

const STATE_WORDS: Record<AdminPerson['paidGames'][number]['state'], MessageKey> = {
    locking: 'admin.vault.state.locking',
    open: 'admin.vault.state.open',
    settling: 'admin.vault.state.settling',
    settled: 'admin.vault.state.settled',
    refunding: 'admin.vault.state.refunding',
    refunded: 'admin.vault.state.refunded',
    reclaimed: 'admin.vault.state.reclaimed',
    failed: 'admin.vault.state.failed'
};

const NOTE_MIN = 3;

const DAY_MS = 86_400_000;

const CLEARED: Readonly<Record<ClearPart, MessageKey>> = {
    picture: 'admin.content.done.picture',
    name: 'admin.content.done.name',
    bio: 'admin.content.done.bio'
};

const PLAYED: RecordPart[] = ['level', 'record'];

const UNPLAYED: RecordPart[] = ['level'];

const TABS = ['overview', 'reports', 'games', 'looks', 'history'] as const;

export default function PersonPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const session = useSession();
        const catalogue = useCatalogue();
        const params = useParams();
        const address = useAddress();

        /** Read once: a page that is being left still sees the address it is going to. */
        const opened = untrack(() => params().handle ?? '');

        const view = createResource(
            () => (opened === '' ? null : opened),
            async (handle) =>
            {
                try
                {
                    return await client.admin.person({ params: { handle } });
                }
                catch (error)
                {
                    if (error instanceof ApiError && error.status === 404)
                    {
                        return null;
                    }

                    throw error;
                }
            },
            { name: 'admin.person' }
        );

        const guesses = createGuesses<AdminPerson>();
        const [older, setOlder] = createSignal(null as Older | null);
        const [paging, setPaging] = createSignal(false);
        const [noteText, setNoteText] = createSignal('');
        const [noteTold, setNoteTold] = createSignal(null as string | null);
        let noteForm: HTMLElement | null = null;
        const held = createMemo(() => view.data());
        const trouble = createMemo(() => view.error());
        const missing = createMemo(() => held() === null);
        const waiting = createMemo(() => held() === undefined && trouble() === null);
        const failed = createMemo(() => held() === undefined && trouble() !== null);
        const person = createMemo(() =>
        {
            const heldNow = held();
            return heldNow === undefined || heldNow === null ? null : guesses.over(heldNow);
        });
        const me = createMemo(() => session.account());
        const handle = createMemo(() => person()?.handle ?? opened);
        const name = createMemo(() => person()?.displayName ?? '');
        const calledBy = createMemo(() =>
        {
            const nameNow = name();
            return nameNow === '' ? handle() : nameNow;
        });
        useHead({ title: () => person()?.displayName ?? handle() });
        const role = createMemo(() => person()?.staff ?? null);
        const ranked = createMemo(() => role() !== null);
        const roleWord = createMemo(() =>
        {
            const roleNow = role();
            return roleNow === null ? '' : locale.t(ROLE_WORDS[roleNow]);
        });
        const suspended = createMemo(() => person()?.suspended ?? false);
        const minor = createMemo(() => person()?.minor ?? false);
        const systemPlayer = createMemo(() => person()?.system === true);
        const suspension = createMemo(() => person()?.suspension ?? null);
        const told = createMemo(() => suspension() !== null);
        const standing = createMemo(() => { const suspensionNow = suspension(); return suspensionNow === null
            ? ''
            : locale.t(suspensionNow.until === undefined ? 'admin.person.suspendedForGood' : 'admin.person.suspendedUntil', {
                ...(suspensionNow.until === undefined ? {} : { when: locale.date(Date.parse(suspensionNow.until), { dateStyle: 'long', timeStyle: 'short' }) }),
                category: locale.t(CATEGORY_WORDS[suspensionNow.category] ?? 'report.category.other')
            }); });
        const sinceAt = createMemo(() => suspension()?.since ?? '');
        const standingSince = createMemo(() =>
        {
            const suspensionNow = suspension();
            return suspensionNow === null
                ? ''
                : locale.t('admin.person.suspendedSince', { when: locale.relative(Date.parse(suspensionNow.since)) });
        });
        const joinedAt = createMemo(() => person()?.createdAt ?? '');
        const seenAt = createMemo(() => person()?.lastSeenAt ?? '');
        const joined = createMemo(() =>
        {
            const personNow = person();
            return personNow === null
                ? ''
                : locale.t('admin.people.joined', { when: locale.relative(Date.parse(personNow.createdAt)) });
        });
        const wasSeen = createMemo(() => person()?.lastSeenAt !== undefined);
        const seen = createMemo(() =>
        {
            const personNow = person();
            return personNow?.lastSeenAt === undefined
                ? ''
                : locale.t('admin.person.seen', { when: locale.relative(Date.parse(personNow.lastSeenAt)) });
        });
        const wallets = createMemo(() => person()?.wallets ?? []);
        const walleted = createMemo(() => wallets().length > 0);
        const guest = createMemo(() => person() !== null && !walleted());
        const pictured = createMemo(() => person()?.avatar !== undefined);
        const named = createMemo(() =>
        {
            const personNow = person();
            return personNow !== null && personNow.displayName !== personNow.handle;
        });
        const described = createMemo(() =>
        {
            const personNow = person();
            return personNow !== null && personNow.bio !== '';
        });
        const strangers = createMemo(() => locale.t(person()?.strangers === false ? 'admin.person.strangers.off' : 'admin.person.strangers.on'));
        const shown = createMemo(() => locale.t(person()?.shown === false ? 'admin.person.shown.off' : 'admin.person.shown.on'));
        const accepted = createMemo(() => { const personNow = person(); return personNow?.paid.acceptedAt === undefined
            ? locale.t('admin.person.paid.none')
            : locale.t('admin.person.paid.accepted', { when: locale.relative(Date.parse(personNow.paid.acceptedAt)) }); });
        const resting = createMemo(() => person()?.paid.breakUntil !== undefined);
        const rest = createMemo(() =>
        {
            const personNow = person();
            return personNow?.paid.breakUntil === undefined
                ? ''
                : locale.t(
                    'admin.person.paid.break',
                    { when: locale.date(Date.parse(personNow.paid.breakUntil), { dateStyle: 'medium' }) }
                );
        });
        const agentOf = (seen: Pick<Seen, 'browser' | 'system'>) =>
        {
            if (seen.browser !== undefined && seen.system !== undefined)
            {
                return locale.t('admin.person.agent', { browser: seen.browser, system: seen.system });
            }

            return seen.browser ?? seen.system ?? locale.t('admin.person.agent.unknown');
        };
        const sessions = createMemo(() => (person()?.sessions ?? []).map((one, at) => ({
            key: `${ one.openedAt }-${ at }`,
            agent: agentOf(one),
            opened: locale.t('admin.person.session.opened', { when: locale.relative(Date.parse(one.openedAt)) }),
            used: one.usedAt === undefined ? '' : locale.t('admin.person.session.used', { when: locale.relative(Date.parse(one.usedAt)) }),
            keys: one.device,
            openedAt: one.openedAt,
            usedAt: one.usedAt ?? '',
            wasUsed: one.usedAt !== undefined
        })));
        const signedIn = createMemo(() => sessions().length > 0);
        const devices = createMemo(() => (person()?.devices ?? []).map((one, at) => ({
            key: `${ one.createdAt }-${ at }`,
            label: one.label,
            agent: agentOf(one),
            added: locale.t('admin.person.device.added', { when: locale.relative(Date.parse(one.createdAt)) }),
            seen: one.seenAt === undefined ? '' : locale.t('admin.person.device.seen', { when: locale.relative(Date.parse(one.seenAt)) }),
            revoked: one.revoked,
            createdAt: one.createdAt,
            seenAt: one.seenAt ?? '',
            wasSeen: one.seenAt !== undefined
        })));
        const keyed = createMemo(() => devices().length > 0);
        const reports = createMemo(() => (person()?.reportsAbout ?? []).map((one) => ({
            id: one.id,
            against: one.against,
            parts: handleParts(
                locale.t(one.against ? 'admin.person.report.against' : 'admin.person.report.by', { other: '{other}', category: locale.t(CATEGORY_WORDS[one.category] ?? 'report.category.other') }),
                { other: one.other }
            ),
            status: locale.t(STATUS_WORDS[one.status]),
            state: one.status,
            tone: REPORT_TONES[one.status],
            at: one.at
        })));
        const reported = createMemo(() => reports().length > 0);
        const filed = createMemo(() => locale.plural('admin.person.reports.filed', person()?.filed ?? 0));
        const games = createMemo(() => (person()?.games ?? []).map((one) => ({
            id: one.id,
            game: locale.t(catalogue.byId(one.game as GameId).nameKey),
            result: locale.t(RESULT_WORDS[one.result]),
            won: one.result === 'won',
            with: one.players.filter((player) => player !== handle()).join(', '),
            when: locale.relative(Date.parse(one.finishedAt))
        })));
        const played = createMemo(() => games().length > 0);
        const recordParts = createMemo(() => played() ? PLAYED : UNPLAYED);
        const paidGames = createMemo(() => (person()?.paidGames ?? []).map((one) => ({
            id: one.id,
            game: locale.t(catalogue.byId(one.game as GameId).nameKey),
            stake: locale.t('admin.vault.stake', { amount: locale.n(one.amount), seats: locale.n(one.seats) }),
            outcome: one.state === 'settled' ? locale.t(one.won === true ? 'history.result.won' : 'history.result.lost') : locale.t(STATE_WORDS[one.state]),
            won: one.state === 'settled' && one.won === true,
            when: locale.relative(Date.parse(one.at))
        })));
        const paidPlayed = createMemo(() => paidGames().length > 0);
        const firstCursor = createMemo(() => person()?.historyCursor ?? null);
        const continued = createMemo(() =>
        {
            const olderNow = older();
            return olderNow !== null && olderNow.from === firstCursor() ? olderNow : null;
        });
        const history = createMemo(() => [...(person()?.history ?? []), ...(continued()?.rows ?? [])]);
        const moreCursor = createMemo(() =>
        {
            const continuedNow = continued();
            return continuedNow === null ? firstCursor() : continuedNow.cursor ?? null;
        });
        const hasMore = createMemo(() => moreCursor() !== null);
        const acted = createMemo(() => history().length > 0);
        const mayAct = createMemo(() =>
        {
            const personNow = person();
            const meNow = me();
            return personNow !== null && meNow !== null && personNow.handle !== meNow.handle && outranks(meNow.staff ?? null, personNow.staff ?? null);
        });
        const mayShop = createMemo(() =>
        {
            const meNow = me();
            return meNow !== null && may(meNow.staff ?? null, 'shop');
        });
        const mayTake = createMemo(() => mayAct() && mayShop());
        const looks = createMemo(() => person()?.looks ?? []);
        const owned = createMemo(() => looks().map((one) => one.item));
        const tab = createMemo(() => TABS.find((one) => one === address.text('tab')) ?? 'overview');
        const onOverview = createMemo(() => tab() === 'overview');
        const onReports = createMemo(() => tab() === 'reports');
        const onGames = createMemo(() => tab() === 'games');
        const onLooks = createMemo(() => tab() === 'looks');
        const onHistory = createMemo(() => tab() === 'history');
        const tabs = createMemo(() => [
            { id: 'overview', label: locale.t('admin.person.tab.overview') },
            { id: 'reports', label: locale.t('admin.person.tab.reports'), count: reports().length },
            { id: 'games', label: locale.t('admin.person.tab.games') },
            { id: 'looks', label: locale.t('admin.person.tab.looks'), count: looks().length },
            { id: 'history', label: locale.t('admin.person.tab.history') }
        ]);
        const against = createMemo(() => reports().filter((one) => one.against).length);
        const accused = createMemo(() => against() > 0);
        const againstWords = createMemo(() => locale.plural('admin.people.reports', against()));
        const reach = createMemo(() => signedIn() ? locale.plural('admin.person.signedIn', sessions().length) : locale.t('admin.person.signedInNowhere'));
        const firstWallet = createMemo(() => wallets()[0] ?? '');
        const shortWallet = createMemo(() => shortAddress(firstWallet()));
        const split = createMemo(() => mayAct() ? '@4xl:grid-cols-[minmax(0,1fr)_19rem]' : '');
        const show = (id: string) =>
        {
            address.write({ tab: id === 'overview' ? '' : id });
        };

        const copyWallet = () =>
        {
            void copyText(firstWallet(), 'admin.person.walletCopied', { dedupe: 'admin-wallet' });
        };

        const reread = async () =>
        {
            await view.refetch();

            if (view.error() !== null)
            {
                throw view.error();
            }

            guesses.landed();
        };

        const noted = (text: string, at: string): Guess<AdminPerson> => (from) => { const meNow = me(); return ({
            ...from,
            history: [
                { id: `note-${ at }`, at, staff: meNow?.handle ?? '', staffRole: meNow?.staff ?? 'moderator', kind: 'note', person: from.handle, reason: text, details: {} },
                ...from.history
            ]
        }); };

        const suspendedFor = (ask: SuspendAsk, at: number): Guess<AdminPerson> => (from) =>
        {
            const until = ask.days === null ? null : new Date(at + ask.days * DAY_MS).toISOString();

            return {
                ...from,
                suspended: true,
                suspension: { category: ask.category, ...(until === null ? {} : { until }), since: new Date(at).toISOString() },
                sessions: [],
                history: [
                    {
                        id: `suspend-${ at }`,
                        at: new Date(at).toISOString(),
                        staff: me()?.handle ?? '',
                        staffRole: me()?.staff ?? 'moderator',
                        kind: 'suspend',
                        person: from.handle,
                        reason: ask.reason,
                        details: { category: ask.category, ...(until === null ? {} : { until }), ...(ask.days === null ? {} : { days: String(ask.days) }) }
                    },
                    ...from.history
                ]
            };
        };

        const liftedFor = (reason: string, at: number): Guess<AdminPerson> => (from) => { const meNow = me(); return ({
            ...from,
            suspended: false,
            suspension: undefined,
            history: [
                { id: `lift-${ at }`, at: new Date(at).toISOString(), staff: meNow?.handle ?? '', staffRole: meNow?.staff ?? 'moderator', kind: 'lift', person: from.handle, reason, details: {} },
                ...from.history
            ]
        }); };

        const suspendNow = async (ask: SuspendAsk) =>
        {
            const about = handle();
            const called = calledBy();
            const input = { ...(ask.days === null ? {} : { days: ask.days }), category: ask.category, reason: ask.reason };
            const term = locale.t(ask.days === null ? 'admin.suspend.term.good' : TERM_WORDS[String(ask.days)] ?? 'admin.suspend.term.good');
            const sent = guesses.during(suspendedFor(ask, runtime().clock.now()), () => client.admin.suspend({ params: { handle: about }, input }), reread);

            return await attempt(sent, locale.t('admin.suspend.done', { name: called, term }), whyStaffRefused);
        };

        const liftNow = async (reason: string) =>
        {
            const about = handle();
            const called = calledBy();
            const sent = guesses.during(liftedFor(reason, runtime().clock.now()), () => client.admin.lift({ params: { handle: about }, input: { reason } }), reread);

            return await attempt(sent, locale.t('admin.lift.done', { name: called }), whyStaffRefused);
        };

        const clearedFor = (part: ClearPart, reason: string, at: number): Guess<AdminPerson> => (from) =>
        {
            const was = part === 'name' ? from.displayName : part === 'bio' ? from.bio : '';
            const row = {
                id: `clear-${ at }`,
                at: new Date(at).toISOString(),
                staff: me()?.handle ?? '',
                staffRole: me()?.staff ?? 'moderator',
                kind: 'clear' as const,
                person: from.handle,
                reason,
                details: { part, ...(part === 'picture' ? {} : { from: was }) }
            };
            const history = [row, ...from.history];

            if (part === 'picture')
            {
                return { ...from, avatar: undefined, history };
            }

            return part === 'name' ? { ...from, displayName: from.handle, history } : { ...from, bio: '', history };
        };

        const signedOutFor = (reason: string, at: number): Guess<AdminPerson> => (from) => { const meNow = me(); return ({
            ...from,
            sessions: [],
            history: [
                { id: `sign-out-${ at }`, at: new Date(at).toISOString(), staff: meNow?.handle ?? '', staffRole: meNow?.staff ?? 'moderator', kind: 'sign-out', person: from.handle, reason, details: { sessions: String(from.sessions.length) } },
                ...from.history
            ]
        }); };

        const clearNow = async (part: ClearPart, reason: string) =>
        {
            const about = handle();
            const called = calledBy();
            const sent = guesses.during(clearedFor(part, reason, runtime().clock.now()), () => client.admin.clear({ params: { handle: about }, input: { part, reason } }), reread);

            return await attempt(sent, locale.t(CLEARED[part], { name: called }), whyStaffRefused);
        };

        const signOutNow = async (reason: string) =>
        {
            const about = handle();
            const called = calledBy();
            const sent = guesses.during(signedOutFor(reason, runtime().clock.now()), () => client.admin.signOut({ params: { handle: about }, input: { reason } }), reread);

            return await attempt(sent, locale.t('admin.signOut.done', { name: called }), whyStaffRefused);
        };

        const markedFor = (to: boolean, reason: string, at: number): Guess<AdminPerson> => (from) => { const meNow = me(); return ({
            ...from,
            minor: to,
            strangers: to ? false : from.strangers,
            history: [
                { id: `minor-${ at }`, at: new Date(at).toISOString(), staff: meNow?.handle ?? '', staffRole: meNow?.staff ?? 'moderator', kind: 'minor', person: from.handle, reason, details: { to: to ? 'minor' : 'adult' } },
                ...from.history
            ]
        }); };

        const markNow = async (to: boolean, reason: string) =>
        {
            const about = handle();
            const called = calledBy();
            const sent = guesses.during(markedFor(to, reason, runtime().clock.now()), () => client.admin.minor({ params: { handle: about }, input: { minor: to, reason } }), reread);

            return await attempt(sent, locale.t(to ? 'admin.age.doneMinor' : 'admin.age.doneAdult', { name: called }), whyStaffRefused);
        };

        const givenFor = (ask: GiveAsk, at: number): Guess<AdminPerson> => (from) => { const meNow = me(); return ({
            ...from,
            looks: from.looks.some((one) => one.item === ask.item) ? from.looks : [{ item: ask.item, via: 'grant', at: new Date(at).toISOString(), worn: false }, ...from.looks],
            history: [
                { id: `shop-grant-${ at }`, at: new Date(at).toISOString(), staff: meNow?.handle ?? '', staffRole: meNow?.staff ?? 'admin', kind: 'shop-grant', person: from.handle, reason: ask.reason, details: { item: ask.item } },
                ...from.history
            ]
        }); };

        const takenFor = (item: string, reason: string, at: number): Guess<AdminPerson> => (from) => { const meNow = me(); return ({
            ...from,
            looks: from.looks.filter((one) => one.item !== item),
            history: [
                { id: `shop-revoke-${ at }`, at: new Date(at).toISOString(), staff: meNow?.handle ?? '', staffRole: meNow?.staff ?? 'admin', kind: 'shop-revoke', person: from.handle, reason, details: { item } },
                ...from.history
            ]
        }); };

        const giveNow = async (ask: GiveAsk) =>
        {
            const about = handle();
            const said = locale.t('admin.look.done', { name: calledBy(), look: itemName(ask.item, locale) });
            const sent = guesses.during(givenFor(ask, runtime().clock.now()), () => client.admin.giveLook({ params: { handle: about }, input: ask }), reread);

            return await attempt(sent, said, whyStaffRefused);
        };

        const takeNow = async (look: AdminLook, reason: string) =>
        {
            const about = handle();
            const said = locale.t('admin.look.taken', { name: calledBy(), look: itemName(look.item, locale) });
            const sent = guesses.during(takenFor(look.item, reason, runtime().clock.now()), () => client.admin.takeLook({ params: { handle: about, item: look.item }, input: { reason } }), reread);

            return await attempt(sent, said, whyStaffRefused);
        };

        const olderHistory = async () =>
        {
            const from = firstCursor();
            const after = moreCursor();
            const about = handle();
            const kept = continued()?.rows ?? [];

            if (from === null || after === null || paging())
            {
                return;
            }

            setPaging.set(true);

            await attempt((async () =>
            {
                const next = await client.admin.history({ params: { handle: about }, query: { cursor: after } });

                if (firstCursor() === from)
                {
                    setOlder.set({ from, rows: [...kept, ...next.rows], cursor: next.cursor });
                }
            })());

            setPaging.set(false);
        };

        const typedNote = (value: string) =>
        {
            setNoteText.set(value);
            setNoteTold.set(null);
        };

        const keep = async () =>
        {
            const text = noteText().trim();
            const about = handle();

            setNoteTold.set(text.length < NOTE_MIN ? locale.t('admin.person.noteShort') : null);

            if (noteTold() !== null)
            {
                focusFirstInvalid(noteForm);
                return;
            }

            const at = new Date(runtime().clock.now()).toISOString();
            const sent = guesses.during(noted(text, at), () => client.admin.note({ params: { handle: about }, input: { text } }), reread);

            if (await attempt(sent, locale.t('admin.person.noteDone'), whyStaffRefused))
            {
                setNoteText.set('');
            }
        };

        return h('div', { class: 'flex flex-col gap-6 @container' },
            Link({
                to: '/admin/people',
                class: 'inline-flex min-h-11 items-center gap-1.5 self-start text-ui-sm font-semibold text-accent hover:underline',
                children: () => [
                    Icon({ name: 'back', get size() { return 16; }, class: 'icon-flip' }),
                    h('span', {}, () => locale.t('admin.person.back'))
                ]
            }),
            Show({
                get when() { return waiting(); },
                children: () => Skeleton({ get lines() { return 6; }, avatar: true })
            }),
            Show({
                get when() { return failed(); },
                children: () => ErrorState({
                    get error() { return trouble(); },
                    get title() { return locale.t('admin.person.failed'); },
                    onRetry: () => void view.refetch()
                })
            }),
            Show({
                get when() { return missing(); },
                children: () => EmptyState({
                    icon: 'people',
                    get title() { return locale.t('admin.person.missing'); },
                    get lead() { return locale.t('admin.person.missingLead'); }
                })
            }),
            Show({
                get when() { return person(); },
                children: (shownPerson) => h('div', { class: 'flex flex-col gap-6', 'data-person': () => handle() },
                    h('header',
                        {
                            class: 'flex flex-col gap-4 rounded-panel border border-line bg-field p-4 @2xl:p-5',
                            'data-summary': true
                        },
                        h('div', { class: 'flex items-start gap-4' },
                            Avatar({ get person() { return shownPerson(); }, size: 'xl' }),
                            h('div', { class: 'flex min-w-0 flex-1 flex-col gap-1' },
                                h('h1', { class: 'title truncate text-ui-2xl', dir: 'auto' }, () => name()),
                                h('span', { class: 'truncate text-ui-sm text-muted', dir: 'ltr' }, '@', () => handle()),
                                h('div', { class: 'mt-1 flex flex-wrap gap-1.5 empty:hidden', 'data-flags': true },
                                    Show({
                                        get when() { return ranked(); },
                                        children: () => Badge({ get text() { return roleWord(); }, tone: 'accent' })
                                    }),
                                    Show({
                                        get when() { return suspended(); },
                                        children: () => Badge({
                                            get text() { return locale.t('admin.people.suspended'); },
                                            tone: 'danger'
                                        })
                                    }),
                                    Show({
                                        get when() { return minor(); },
                                        children: () => Badge({ get text() { return locale.t('admin.people.minor'); }, tone: 'gold' })
                                    }),
                                    Show({
                                        get when() { return systemPlayer(); },
                                        children: () => Badge({ get text() { return locale.t('admin.people.system'); }, tone: 'epic' })
                                    }),
                                    Show({
                                        get when() { return accused(); },
                                        children: () => Badge({ get text() { return againstWords(); }, tone: 'neutral' })
                                    })
                                )
                            )
                        ),
                        h('div',
                            {
                                class: 'flex flex-col gap-0.5 rounded-tile border border-danger/30 bg-danger/10 px-3 py-2',
                                'data-suspension': true,
                                hidden: () => !told()
                            },
                            h('p', { class: 'text-ui-sm font-semibold text-danger', 'data-standing': true },
                                () => standing()
                            ),
                            h('p', { class: 'text-ui-xs text-faint', 'data-since': true },
                                When({ get at() { return sinceAt(); }, get said() { return standingSince(); } })
                            )
                        ),
                        h('div', { class: 'flex flex-wrap items-center gap-x-4 gap-y-1' },
                            h('p', { class: 'facts min-w-0 text-ui-xs text-faint', 'data-facts': true },
                                When({ get at() { return joinedAt(); }, get said() { return joined(); } }),
                                Show({
                                    get when() { return wasSeen(); },
                                    children: () => When({ get at() { return seenAt(); }, get said() { return seen(); } })
                                }),
                                h('span', { 'data-reach': true }, () => reach())
                            ),
                            Show({
                                get when() { return walleted(); },
                                children: () => h('span', { class: 'flex items-center gap-0.5', 'data-wallet': true },
                                    h('span', { class: 'tally text-ui-xs text-muted', dir: 'ltr' }, () => shortWallet()),
                                    IconButton({
                                        icon: 'copy',
                                        get label() { return locale.t('admin.person.copyWallet'); },
                                        variant: 'ghost',
                                        size: 'sm',
                                        get onClick() { return copyWallet; }
                                    })
                                )
                            })
                        )
                    ),
                    h('div', { 'data-layout': true, class: () => `grid items-start gap-6 ${ split() }` },
                        Show({
                            get when() { return mayAct(); },
                            children: () => h('div', { class: '@4xl:sticky @4xl:top-8 @4xl:col-start-2 @4xl:row-start-1' },
                                PersonActions({
                                    get name() { return calledBy(); },
                                    get suspended() { return suspended(); },
                                    get minor() { return minor(); },
                                    get guest() { return guest(); },
                                    get pictured() { return pictured(); },
                                    get named() { return named(); },
                                    get described() { return described(); },
                                    get signedIn() { return signedIn(); },
                                    get giving() { return mayShop(); },
                                    get owned() { return owned(); },
                                    get onSuspend() { return suspendNow; },
                                    get onLift() { return liftNow; },
                                    get onMark() { return markNow; },
                                    get onClear() { return clearNow; },
                                    get onSignOut() { return signOutNow; },
                                    get onGive() { return giveNow; }
                                })
                            )
                        }),
                        h('div', { class: 'flex min-w-0 flex-col gap-4 @4xl:col-start-1 @4xl:row-start-1' },
                            Tabs({
                                get label() { return locale.t('admin.person.tabs'); },
                                get value() { return tab(); },
                                get onChange() { return show; },
                                get items() { return tabs(); }
                            }),
                            h('div',
                                {
                                    class: 'flex flex-col gap-4',
                                    role: 'tabpanel',
                                    'data-panel': 'overview',
                                    'aria-label': () => locale.t('admin.person.tab.overview'),
                                    hidden: () => !onOverview()
                                },
                                Panel({
                                    pad: 'md',
                                    stack: 'sm',
                                    labelledBy: 'person-account',
                                    children: () => [
                                        h('h2', { id: 'person-account', class: 'text-ui-md font-semibold text-text' },
                                            () => locale.t('admin.person.about')
                                        ),
                                        h('p', { class: 'text-ui-sm text-text', 'data-strangers': true },
                                            () => strangers()
                                        ),
                                        h('p', { class: 'text-ui-sm text-text', 'data-shown': true }, () => shown()),
                                        h('h3', { class: 'pt-2 text-ui-sm font-semibold text-text' },
                                            () => locale.t('admin.person.paid')
                                        ),
                                        h('p', { class: 'text-ui-sm text-muted', 'data-paid': true }, () => accepted()),
                                        Show({
                                            get when() { return resting(); },
                                            children: () => h('p', { class: 'text-ui-sm text-gold', 'data-break': true },
                                                () => rest()
                                            )
                                        }),
                                        Show({
                                            get when() { return walleted(); },
                                            children: () => [
                                                h('h3', { class: 'pt-2 text-ui-sm font-semibold text-text' },
                                                    () => locale.t('admin.person.wallets')
                                                ),
                                                h('ul', { class: 'flex flex-col gap-1', 'data-wallets': true },
                                                    For({
                                                        get each() { return wallets(); },
                                                        key: (one) => one,
                                                        children: (wallet) => h('li',
                                                            {
                                                                class: 'break-all font-mono text-ui-xs text-muted',
                                                                dir: 'ltr'
                                                            },
                                                            () => wallet()
                                                        )
                                                    })
                                                )
                                            ]
                                        })
                                    ]
                                }),
                                Panel({
                                    pad: 'md',
                                    stack: 'sm',
                                    labelledBy: 'person-sessions',
                                    children: () => [
                                        h('h2', { id: 'person-sessions', class: 'text-ui-md font-semibold text-text' },
                                            () => locale.t('admin.person.sessions')
                                        ),
                                        Show({
                                            get when() { return signedIn(); },
                                            fallback: () => h('p', { class: 'text-ui-sm text-muted', 'data-sessions': 'none' },
                                                () => locale.t('admin.person.sessions.none')
                                            ),
                                            children: () => h('ul', { class: 'divide-y divide-line', 'data-sessions': true },
                                                For({
                                                    get each() { return sessions(); },
                                                    key: (one) => one.key,
                                                    children: (one) => h('li', { class: 'flex flex-col gap-1 py-2', 'data-session': true },
                                                        h('p',
                                                            {
                                                                class: 'flex flex-wrap items-center gap-2 text-ui-sm text-text'
                                                            },
                                                            h('span', { 'data-agent': true }, () => one().agent),
                                                            h('span', { 'data-keys': true, hidden: () => !one().keys },
                                                                Badge({
                                                                    get text()
                                                                    {
                                                                        return locale.t('admin.person.session.keys');
                                                                    },
                                                                    tone: 'neutral'
                                                                })
                                                            )
                                                        ),
                                                        h('p', { class: 'facts text-ui-xs text-faint' },
                                                            When({
                                                                get at() { return one().openedAt; },
                                                                get said() { return one().opened; }
                                                            }),
                                                            h('span', { hidden: () => !one().wasUsed },
                                                                When({
                                                                    get at() { return one().usedAt; },
                                                                    get said() { return one().used; }
                                                                })
                                                            )
                                                        )
                                                    )
                                                })
                                            )
                                        })
                                    ]
                                }),
                                Panel({
                                    pad: 'md',
                                    stack: 'sm',
                                    labelledBy: 'person-devices',
                                    children: () => [
                                        h('h2', { id: 'person-devices', class: 'text-ui-md font-semibold text-text' },
                                            () => locale.t('admin.person.devices')
                                        ),
                                        Show({
                                            get when() { return keyed(); },
                                            fallback: () => h('p', { class: 'text-ui-sm text-muted', 'data-devices': 'none' },
                                                () => locale.t('admin.person.devices.none')
                                            ),
                                            children: () => h('ul', { class: 'divide-y divide-line', 'data-devices': true },
                                                For({
                                                    get each() { return devices(); },
                                                    key: (one) => one.key,
                                                    children: (device) => h('li', { class: 'flex flex-col gap-1 py-2', 'data-device': true },
                                                        h('p',
                                                            {
                                                                class: 'flex flex-wrap items-center gap-2 text-ui-sm text-text'
                                                            },
                                                            h('span', { dir: 'auto' }, () => device().label),
                                                            h('span', { class: 'text-muted' }, () => device().agent),
                                                            h('span',
                                                                {
                                                                    'data-revoked': true,
                                                                    hidden: () => !device().revoked
                                                                },
                                                                Badge({
                                                                    get text()
                                                                    {
                                                                        return locale.t('admin.person.device.revoked');
                                                                    },
                                                                    tone: 'neutral'
                                                                })
                                                            )
                                                        ),
                                                        h('p', { class: 'facts text-ui-xs text-faint' },
                                                            When({
                                                                get at() { return device().createdAt; },
                                                                get said() { return device().added; }
                                                            }),
                                                            h('span', { hidden: () => !device().wasSeen },
                                                                When({
                                                                    get at() { return device().seenAt; },
                                                                    get said() { return device().seen; }
                                                                })
                                                            )
                                                        )
                                                    )
                                                })
                                            )
                                        })
                                    ]
                                })
                            ),
                            h('div',
                                {
                                    class: 'flex flex-col gap-4',
                                    role: 'tabpanel',
                                    'data-panel': 'reports',
                                    'aria-label': () => locale.t('admin.person.tab.reports'),
                                    hidden: () => !onReports()
                                },
                                Panel({
                                    pad: 'md',
                                    stack: 'sm',
                                    labelledBy: 'person-reports',
                                    children: () => [
                                        h('h2', { id: 'person-reports', class: 'text-ui-md font-semibold text-text' },
                                            () => locale.t('admin.person.reports')
                                        ),
                                        h('p', { class: 'text-ui-sm text-muted', 'data-filed': true }, () => filed()),
                                        Show({
                                            get when() { return reported(); },
                                            fallback: () => h('p', { class: 'text-ui-sm text-muted', 'data-reports': 'none' },
                                                () => locale.t('admin.person.reports.none')
                                            ),
                                            children: () => h('ul', { class: 'divide-y divide-line', 'data-reports': true },
                                                For({
                                                    get each() { return reports(); },
                                                    key: (one) => one.id,
                                                    children: (report) => h('li',
                                                        {
                                                            'data-report': () => report().id,
                                                            'data-against': () => report().against ? 'yes' : 'no'
                                                        },
                                                        Link({
                                                            get to()
                                                            {
                                                                return `/admin/reports/${ encodeURIComponent(report().id) }`;
                                                            },
                                                            class: '-mx-2 flex flex-col gap-1.5 rounded-tile px-2 py-2 transition-colors duration-150 hover:bg-raised',
                                                            'data-open': true,
                                                            children: () => [
                                                                h('span',
                                                                    { class: 'text-ui-sm text-text', 'data-said': true },
                                                                    Said({ get parts() { return report().parts; } })
                                                                ),
                                                                h('span',
                                                                    {
                                                                        class: 'flex flex-wrap items-center gap-2 text-ui-xs text-faint'
                                                                    },
                                                                    h('span',
                                                                        {
                                                                            class: 'flex',
                                                                            'data-status': () => report().state
                                                                        },
                                                                        Badge({
                                                                            dot: true,
                                                                            get text() { return report().status; },
                                                                            get tone() { return report().tone; }
                                                                        })
                                                                    ),
                                                                    When({ get at() { return report().at; } })
                                                                )
                                                            ]
                                                        })
                                                    )
                                                })
                                            )
                                        })
                                    ]
                                })
                            ),
                            h('div',
                                {
                                    class: 'flex flex-col gap-4',
                                    role: 'tabpanel',
                                    'data-panel': 'games',
                                    'aria-label': () => locale.t('admin.person.tab.games'),
                                    hidden: () => !onGames()
                                },
                                Panel({
                                    pad: 'md',
                                    stack: 'sm',
                                    children: () => PersonRecord({
                                        get handle() { return handle(); },
                                        get show() { return recordParts(); },
                                        get blank() { return locale.t('admin.person.record.none'); }
                                    })
                                }),
                                Panel({
                                    pad: 'md',
                                    stack: 'sm',
                                    labelledBy: 'person-games',
                                    children: () => [
                                        h('h2', { id: 'person-games', class: 'text-ui-md font-semibold text-text' },
                                            () => locale.t('admin.person.games')
                                        ),
                                        Show({
                                            get when() { return played(); },
                                            fallback: () => h('p', { class: 'text-ui-sm text-muted', 'data-games': 'none' },
                                                () => locale.t('admin.person.games.none')
                                            ),
                                            children: () => h('ul', { class: 'divide-y divide-line', 'data-games': true },
                                                For({
                                                    get each() { return games(); },
                                                    key: (one) => one.id,
                                                    children: (game) => h('li',
                                                        {
                                                            class: 'flex flex-col gap-1 py-2',
                                                            'data-game': () => game().id
                                                        },
                                                        h('p',
                                                            {
                                                                class: 'flex flex-wrap items-center justify-between gap-2 text-ui-sm'
                                                            },
                                                            h('span', { class: 'font-semibold text-text' },
                                                                () => game().game
                                                            ),
                                                            h('span',
                                                                {
                                                                    class: () => game().won
                                                                        ? 'font-semibold text-win'
                                                                        : 'text-muted'
                                                                },
                                                                () => game().result
                                                            )
                                                        ),
                                                        h('p', { class: 'facts text-ui-xs text-faint' },
                                                            h('span', { class: 'empty:hidden', dir: 'ltr' },
                                                                () => game().with
                                                            ),
                                                            h('span', {}, () => game().when)
                                                        )
                                                    )
                                                })
                                            )
                                        })
                                    ]
                                }),
                                Panel({
                                    pad: 'md',
                                    stack: 'sm',
                                    labelledBy: 'person-paid',
                                    children: () => [
                                        h('h2', { id: 'person-paid', class: 'text-ui-md font-semibold text-text' },
                                            () => locale.t('admin.person.paidGames')
                                        ),
                                        Show({
                                            get when() { return paidPlayed(); },
                                            fallback: () => h('p', { class: 'text-ui-sm text-muted', 'data-paid-games': 'none' },
                                                () => locale.t('admin.person.paidGames.none')
                                            ),
                                            children: () => h('ul', { class: 'divide-y divide-line', 'data-paid-games': true },
                                                For({
                                                    get each() { return paidGames(); },
                                                    key: (one) => one.id,
                                                    children: (game) => h('li',
                                                        {
                                                            class: 'flex flex-col gap-1 py-2',
                                                            'data-paid-game': () => game().id
                                                        },
                                                        h('p',
                                                            {
                                                                class: 'flex flex-wrap items-center justify-between gap-2 text-ui-sm'
                                                            },
                                                            h('span', { class: 'font-semibold text-text' },
                                                                () => game().game
                                                            ),
                                                            h('span',
                                                                {
                                                                    class: () => game().won
                                                                        ? 'font-semibold text-win'
                                                                        : 'text-muted'
                                                                },
                                                                () => game().outcome
                                                            )
                                                        ),
                                                        h('p', { class: 'facts text-ui-xs text-faint' },
                                                            h('span', {}, () => game().stake),
                                                            h('span', {}, () => game().when)
                                                        )
                                                    )
                                                })
                                            )
                                        })
                                    ]
                                })
                            ),
                            h('div',
                                {
                                    class: 'flex flex-col gap-4',
                                    role: 'tabpanel',
                                    'data-panel': 'looks',
                                    'aria-label': () => locale.t('admin.person.tab.looks'),
                                    hidden: () => !onLooks()
                                },
                                PersonLooks({
                                    get looks() { return looks(); },
                                    get name() { return calledBy(); },
                                    get mayTake() { return mayTake(); },
                                    get onTake() { return takeNow; }
                                })
                            ),
                            h('section',
                                {
                                    class: 'flex flex-col gap-3',
                                    role: 'tabpanel',
                                    'aria-labelledby': 'person-history',
                                    'data-panel': 'history',
                                    hidden: () => !onHistory()
                                },
                                h('h2', { id: 'person-history', class: 'text-ui-lg font-semibold text-text' },
                                    () => locale.t('admin.person.history')
                                ),
                                Show({
                                    get when() { return mayAct(); },
                                    children: () => Panel({
                                        pad: 'md',
                                        stack: 'md',
                                        labelledBy: 'person-note',
                                        children: () => [
                                            h('div', { class: 'flex flex-col gap-1' },
                                                h('h3',
                                                    { id: 'person-note', class: 'text-ui-md font-semibold text-text' },
                                                    () => locale.t('admin.person.note')
                                                ),
                                                h('p', { class: 'text-ui-sm text-muted' },
                                                    () => locale.t('admin.person.noteLead')
                                                )
                                            ),
                                            h('div', { ref: (element: HTMLDivElement) => noteForm = element },
                                                Field({
                                                    id: 'admin-person-note',
                                                    get label() { return locale.t('admin.person.noteLabel'); },
                                                    get error() { return noteTold(); },
                                                    children: () => TextArea({
                                                        id: 'admin-person-note',
                                                        get value() { return noteText(); },
                                                        get maxlength() { return 500; },
                                                        get invalid() { return noteTold() !== null; },
                                                        get describedBy()
                                                        {
                                                            return noteTold() !== null
                                                                ? 'admin-person-note-error'
                                                                : undefined;
                                                        },
                                                        get onInput() { return typedNote; }
                                                    })
                                                })
                                            ),
                                            Button({
                                                variant: 'primary',
                                                class: 'self-start',
                                                onClick: () => void keep(),
                                                children: () => locale.t('admin.person.noteSave')
                                            })
                                        ]
                                    })
                                }),
                                Show({
                                    get when() { return acted(); },
                                    fallback: () => h('p', { class: 'text-ui-sm text-muted', 'data-history': 'none' },
                                        () => locale.t('admin.person.history.none')
                                    ),
                                    children: () => h('ol',
                                        {
                                            class: 'divide-y divide-line overflow-hidden rounded-panel border border-line bg-field',
                                            'data-history': true
                                        },
                                        For({
                                            get each() { return history(); },
                                            key: (row) => row.id,
                                            children: (row) => h('li', { 'data-entry': () => row().id, 'data-kind': () => row().kind },
                                                LogEntry({ get row() { return row(); } })
                                            )
                                        })
                                    )
                                }),
                                Show({
                                    get when() { return hasMore(); },
                                    children: () => LoadMore({
                                        get label() { return locale.t('admin.log.more'); },
                                        get loading() { return paging(); },
                                        onMore: () => void olderHistory()
                                    })
                                })
                            )
                        )
                    )
                )
            })
        );
    });
}
