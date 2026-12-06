import { createMemo, createSignal, h, Show, For, componentScope } from 'azerothjs';

import { ApiError } from '../../../shared/api/api.ts';
import { whyRefused } from '../lib/open-table.ts';
import type { Game } from '../../../shared/data/games.ts';
import type { Person } from '../../../shared/data/person.ts';
import { cubeLive } from '../../../../../backend/src/contract.ts';
import { teamsOf } from '../../../../../backend/src/contract.ts';
import { MAX_STAKE_WEI, TABLE_NAME, TABLE_NAME_MAX, cutOf, feeFor, potOf, shareOf } from '../../../../../backend/src/contract.ts';
import { TEAMS_HINT, formatsOf, isValidTable, type Blinds, type TableConfig, type TableFormat, type TableMode, type TablePrivacy } from '../data/tables.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { paceOf } from '../lib/clocks.ts';
import { blindsAt, BLINDS_OPENING, clockOf, HANDS_PER_LEVEL, type ClockId } from '../../../../../backend/src/contract.ts';
import { nuraOf } from '../../wallet/lib/nura.ts';
import { useSocial } from '../../social/stores/social.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { useAccount } from '../../account/stores/account.store.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLobby } from '../stores/lobby.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { usePresence } from '../../social/stores/presence.store.ts';
import { useVault } from '../../wallet/stores/vault.store.ts';
import Avatar from '../../../shared/ui/avatar.ts';
import Button from '../../../shared/ui/button.ts';
import Input from '../../../shared/ui/input.ts';
import SearchInput from '../../../shared/ui/search-input.ts';
import Segmented, { type SegmentItem } from '../../../shared/ui/segmented.ts';
import Toggle from '../../../shared/ui/switch.ts';
import { PANEL_TONE } from '../../../shared/ui/variants.ts';

/** The three clocks a table is opened with, none adding time per move: classical, rapid and blitz. */
const CREATE_CLOCKS: readonly ClockId[] = ['30+0', '10+0', '5+0'];

/** The Diamonds a table can be entered with, besides none. */
const STAKES = [5, 10, 25];

/** One Diamond in wei, the unit a stake is sent in. */
const WEI_PER_DIAMOND = 10n ** 18n;

export default function CreateGameForm(props: { game: Game; onCreated: (tableId: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const toasts = useToasts();
        const catalogue = useCatalogue();
        const lobby = useLobby();
        const account = useAccount();
        const presence = usePresence();
        const people = usePeople();
        const social = useSocial();
        const vaults = useVault();
        const rules = createMemo(() => catalogue.rules(props.game.id));
        const defaults = createMemo(() => catalogue.defaults(props.game.id));
        const [seats, setSeats] = createSignal(defaults().seats);
        const [paired, setPaired] = createSignal(defaults().teams);
        const [mode, setMode] = createSignal(defaults().mode as TableMode);
        const [privacy, setPrivacy] = createSignal(defaults().privacy as TablePrivacy);
        /** Anyone holding a table's link may sit at it: the one way a link works, so it is not asked. */
        const linkAudience = 'everyone' as const;
        const [target, setTarget] = createSignal(defaults().target);
        const [cube, setCube] = createSignal(defaults().cube);
        const [blinds, setBlinds] = createSignal(defaults().blinds as Blinds);
        const [clock, setClock] = createSignal(defaults().clock);
        // Table chat and voice are not asked here: a table starts with the defaults for its game.
        const [chat] = createSignal(defaults().chat);
        const [voice, setVoice] = createSignal(defaults().voice);
        const [invitees, setInvitees] = createSignal([] as string[]);
        const [query, setQuery] = createSignal('');
        const [pending, setPending] = createSignal(false);
        /** The name typed for the table; empty leaves it unnamed. */
        const [named, setNamed] = createSignal('');
        const name = createMemo(() => named().trim());
        const misnamed = createMemo(() => name() !== '' && !TABLE_NAME.test(name()));
        /** Free, or how many Diamonds a seat is entered with. */
        const [pick, setPick] = createSignal('free' as 'free' | number);
        const hasCube = createMemo(() => rules().hasCube);
        const hasBlinds = createMemo(() => rules().hasBlinds);
        const clocked = createMemo(() => rules().clocks.length > 0 && mode() === 'live');
        const cubeOffered = createMemo(() => cubeLive(target(), true));
        const cubed = createMemo(() => cubeLive(target(), cube()));
        const formats = createMemo(() => formatsOf(rules()));
        const choosable = createMemo(() => formats().length > 1);
        const teams = createMemo(() => teamsOf(rules().partners, seats(), paired()));
        const sideCall = createMemo(() => teams() && voice() !== 'off');
        const teamsHint = createMemo(() => teams() ? TEAMS_HINT[props.game.id] ?? null : null);
        const held = createMemo(() => vaults.state());
        const vault = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && heldNow.configured ? heldNow : null;
        });
        const paidOff = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && !heldNow.configured;
        });
        const paying = createMemo(() => vault() !== null && mode() === 'live');
        const offering = createMemo(() => (vault() !== null || paidOff()) && mode() === 'live');
        const payable = createMemo(() => vault()?.may === 'yes');
        /** The least of the vault's ceiling and the app's own: a table is never opened past either. */
        const most = createMemo(() =>
        {
            const vaultNow = vault();
            return vaultNow === null
                ? '0'
                : BigInt(vaultNow.maxStake) < MAX_STAKE_WEI ? vaultNow.maxStake : MAX_STAKE_WEI.toString();
        });
        /** The stakes on offer, past the vault's ceiling left out once the vault has said what that is. */
        const stakes = createMemo(() => STAKES
            .map((diamonds) => ({ diamonds, wei: (BigInt(diamonds) * WEI_PER_DIAMOND).toString() }))
            .filter((one) => vault() === null || BigInt(one.wei) <= BigInt(most())));
        const chosen = createMemo(() => stakes().find((one) => one.diamonds === pick())?.wei ?? null);
        const wager = createMemo(() => paying() && payable() ? chosen() : null);
        const staked = createMemo(() => wager() !== null);
        const fee = createMemo(() =>
        {
            const vaultNow = vault();
            return vaultNow === null ? 0 : feeFor(vaultNow, props.game.id);
        });
        const pot = createMemo(() => potOf(BigInt(wager() ?? '0'), seats()));
        const potLine = createMemo(() => { const teamsNow = teams(); const potNow = pot(); const feeNow = fee(); return locale.t(teamsNow ? 'create.stake.potTeams' : 'create.stake.pot', {
            pot: locale.n(nuraOf(potNow), { maximumFractionDigits: 4 }),
            fee: locale.n(nuraOf(cutOf(potNow, feeNow)), { maximumFractionDigits: 4 }),
            share: locale.n(nuraOf(shareOf(potNow, feeNow, teamsNow ? 2 : 1)), { maximumFractionDigits: 4 })
        }); });
        const free = createMemo(() => vault()?.balances?.free ?? '0');
        const short = createMemo(() => staked() && BigInt(free()) < BigInt(wager() ?? '0'));
        const shortLine = createMemo(() => locale.t('create.stake.short', { free: locale.n(nuraOf(free()), { maximumFractionDigits: 4 }) }));
        const barred = createMemo(() => paying() && !payable());
        const barredLine = createMemo(() =>
        {
            const vaultNow = vault();
            return vaultNow === null || vaultNow.may === 'yes' ? '' : locale.t(`tables.refused.${ vaultNow.may }`);
        });
        const config = createMemo(() =>
        {
            const wagerNow = wager();
            const clockNow = clock();
            return ({ game: props.game.id, seats: seats(), mode: mode(), privacy: privacy(), linkAudience, target: target(), cube: cubed(), blinds: blinds(), chat: chat(), voice: voice(), teams: teams(), ...(wagerNow === null ? {} : { stake: wagerNow }), ...(name() === '' ? {} : { name: name() }), ...(clocked() && clockNow !== undefined ? { clock: clockNow } : {}) } satisfies TableConfig);
        });
        const tooMany = createMemo(() => invitees().length > seats() - 1);
        const valid = createMemo(() => isValidTable(config(), rules()) && !misnamed() && !tooMany() && !(paying() && pick() !== 'free' && wager() === null));
        const friends = createMemo(() => ((): Person[] =>
        {
            const user = account.user();
            if (user === null)
            {
                return [];
            }
            const needle = query().trim().toLowerCase();
            const rank = (person: Person): number => (presence.isOnline(person.id) ? 0 : 1);
            return social.friends()
                .map((id) => people.byHandle(id))
                .filter((person): person is Person => person !== null)
                .filter((person) => needle === '' || person.displayName.toLowerCase().includes(needle) || person.handle.includes(needle))
                .sort((a, b) => rank(a) - rank(b));
        })());
        const alone = createMemo(() => friends().length === 0);
        const nobody = createMemo(() => locale.t(query().trim() === '' ? 'create.friendless' : 'create.noFriends'));
        const choose = (format: TableFormat) =>
        {
            setSeats.set(format.seats);
            setPaired.set(format.teams);
        };

        const toggleInvite = (id: string) =>
        {
            setInvitees.set(invitees().includes(id) ? invitees().filter((entry) => entry !== id) : [...invitees(), id]);
        };

        const submit = () =>
        {
            if (!valid() || pending())
            {
                return;
            }
            setPending.set(true);
            void lobby.host(props.game.id, config(), invitees())
                .then((tableId) => props.onCreated(tableId))
                .catch((error: unknown) =>
                {
                    setPending.set(false);
                    const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
                    toasts.show({ kind: 'warning', text: locale.t(whyRefused(error, refused ? 'create.refused' : 'state.errorLead')) });
                });
        };

        return h('form',
            {
                class: 'flex flex-col gap-7',
                onSubmit: (event: SubmitEvent) =>
                {
                    event.preventDefault();
                    submit();
                }
            },
            // The table's name and the way to open it come first, in reach before the options under them.
            h('div', { class: 'flex flex-col gap-2' },
                Input({
                    id: 'create-table-name',
                    get value() { return named(); },
                    onInput: (value) => setNamed.set(value),
                    get placeholder() { return locale.t('create.name'); },
                    get label() { return locale.t('create.name'); },
                    get invalid() { return misnamed(); },
                    maxlength: TABLE_NAME_MAX,
                    autocomplete: 'off',
                    describedBy: 'create-table-name-bad'
                }),
                Show({
                    get when() { return misnamed(); },
                    children: () => h('p', { id: 'create-table-name-bad', class: 'text-ui-xs font-semibold text-danger', role: 'alert' },
                        () => locale.t('create.nameBad', { max: locale.n(TABLE_NAME_MAX) })
                    )
                })
            ),
            Button({
                variant: 'primary',
                size: 'lg',
                block: true,
                submit: true,
                get leading() { return invitees().length > 0 ? 'invite' : 'add'; },
                get disabled() { return !valid(); },
                get loading() { return pending(); },
                children: () => invitees().length > 0 ? locale.t('create.submitInvite') : locale.t('create.submit')
            }),
            Show({
                get when() { return choosable(); },
                children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                    h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.seats')),
                    // No icons: four ways to sit (ludo) have to fit a phone's width side by side.
                    Segmented({
                        block: true,
                        get label() { return locale.t('create.seats'); },
                        get value() { return `${ seats() }/${ teams() }`; },
                        get items(): SegmentItem[]
                        {
                            return formats().map((format) => ({
                                id: `${ format.seats }/${ format.teams }`,
                                label: format.teams ? locale.t('create.format.teams') : locale.plural('common.players', format.seats)
                            }));
                        },
                        onChange: (id) =>
                        {
                            const format = formats().find((one) => `${ one.seats }/${ one.teams }` === id);
                            if (format !== undefined)
                            {
                                choose(format);
                            }
                        }
                    }),
                    Show({
                        get when() { return teamsHint(); },
                        children: (hint) => h('p', { class: 'text-ui-xs text-faint' }, () => locale.t(hint()))
                    })
                )
            }),
            Show({
                get when() { return rules().modes.length > 1; },
                children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                    h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.pace')),
                    Segmented({
                        block: true,
                        get label() { return locale.t('create.pace'); },
                        get value() { return mode(); },
                        get items(): SegmentItem[]
                        {
                            return [
                                { id: 'live', label: locale.t('games.mode.live'), icon: 'zap' },
                                { id: 'turns', label: locale.t('games.mode.turns'), icon: 'clock' }
                            ];
                        },
                        onChange: (id) => setMode.set(id as TableMode)
                    }),
                    h('p', { class: 'text-ui-xs text-faint' },
                        () => locale.t(mode() === 'live' ? 'games.mode.liveHint' : 'games.mode.turnsHint')
                    )
                )
            }),
            Show({
                get when() { return clocked(); },
                children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                    h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.clock')),
                    Segmented({
                        block: true,
                        get label() { return locale.t('create.clock'); },
                        get value() { return clock() ?? ''; },
                        get items(): SegmentItem[]
                        {
                            return CREATE_CLOCKS
                                .filter((id) => rules().clocks.includes(id))
                                .map((id) => ({
                                    id,
                                    label: locale.t('create.clockMinutes', { pace: locale.t(`clock.${ paceOf(id) }`), minutes: locale.n(clockOf(id)!.base / 60_000) })
                                }));
                        },
                        onChange: (id) => setClock.set(id as ClockId)
                    })
                )
            }),
            Show({
                get when() { return offering(); },
                children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                    h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.stake')),
                    Segmented({
                        block: true,
                        get label() { return locale.t('create.stake'); },
                        get value() { return String(pick()); },
                        get items(): SegmentItem[]
                        {
                            return [
                                { id: 'free', label: locale.t('create.stake.diamonds', { amount: locale.n(0) }) },
                                ...stakes().map((one) => ({
                                    id: String(one.diamonds),
                                    label: locale.t('create.stake.diamonds', { amount: locale.n(one.diamonds) }),
                                    disabled: !payable()
                                }))
                            ];
                        },
                        onChange: (id) => setPick.set(id === 'free' ? 'free' : Number(id))
                    }),
                    Show({
                        get when() { return staked(); },
                        children: () => h('p', { class: 'text-ui-xs text-faint' }, () => potLine())
                    }),
                    Show({
                        get when() { return short(); },
                        children: () => h('p', { class: 'text-ui-xs font-semibold text-gold' }, () => shortLine())
                    }),
                    Show({
                        get when() { return barred(); },
                        children: () => h('p', { class: 'text-ui-xs text-muted' }, () => barredLine())
                    }),
                )
            }),
            h('fieldset', { class: 'flex flex-col gap-2' },
                h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.privacy')),
                Segmented({
                    block: true,
                    get label() { return locale.t('create.privacy'); },
                    get value() { return privacy(); },
                    get items(): SegmentItem[]
                    {
                        return [
                            { id: 'invite', label: locale.t('create.privacy.invite'), icon: 'lock' },
                            { id: 'friends', label: locale.t('create.privacy.friends'), icon: 'people' },
                            { id: 'public', label: locale.t('create.privacy.public'), icon: 'discover' }
                        ];
                    },
                    onChange: (id) => setPrivacy.set(id as TablePrivacy)
                })
            ),
            Show({
                get when() { return rules().targets.length > 0; },
                children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                    h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.target')),
                    Segmented({
                        block: true,
                        get label() { return locale.t('create.target'); },
                        get value() { return String(target()); },
                        get items(): SegmentItem[]
                        {
                            const unit = props.game.id === 'hokm' ? 'create.target.hands' : 'create.target.points';
                            return rules().targets.map((value) => ({ id: String(value), label: locale.plural(unit, value), icon: 'target' }));
                        },
                        onChange: (id) => setTarget.set(Number(id))
                    })
                )
            }),
            Show({
                get when() { return hasCube(); },
                children: () => Toggle({
                    get checked() { return cubed(); },
                    get disabled() { return !cubeOffered(); },
                    get label() { return locale.t('create.cube'); },
                    get description() { return locale.t(cubeOffered() ? 'create.cubeHint' : 'create.cubeNone'); },
                    onChange: (checked) => setCube.set(checked)
                })
            }),
            Show({
                get when() { return hasBlinds(); },
                children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                    h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.blinds')),
                    Segmented({
                        block: true,
                        get label() { return locale.t('create.blinds'); },
                        get value() { return blinds(); },
                        get items()
                        {
                            return [
                                { id: 'low', label: locale.t('create.blinds.low') },
                                { id: 'mid', label: locale.t('create.blinds.mid') },
                                { id: 'high', label: locale.t('create.blinds.high') }
                            ];
                        },
                        onChange: (id) => setBlinds.set(id as Blinds)
                    }),
                    h('p', { class: 'text-ui-xs text-faint' },
                        () =>
                        {
                            const opening = blindsAt(BLINDS_OPENING[blinds()]);
                            return locale.t('create.blinds.hint', { small: locale.n(opening.small), big: locale.n(opening.big), hands: locale.n(HANDS_PER_LEVEL) });
                        }
                    )
                )
            }),
            Show({
                get when() { return sideCall(); },
                children: () => Toggle({
                    get checked() { return voice() === 'team'; },
                    get label() { return locale.t('create.voiceTeam'); },
                    get description() { return locale.t('create.voiceTeamHint'); },
                    onChange: (checked) => setVoice.set(checked ? 'team' : 'table')
                })
            }),
            h('fieldset', { class: 'flex flex-col gap-3' },
                h('legend', { class: 'label mb-2 flex w-full items-center justify-between text-ui-sm text-muted' },
                    h('span', {}, () => locale.t('create.invite')),
                    h('span',
                        {
                            class: () => ['tally text-ui-xs font-semibold', tooMany() ? 'text-danger' : 'text-accent'].join(' ')
                        },
                        () => locale.plural('create.invited', invitees().length)
                    )
                ),
                h('p', { class: 'text-ui-xs text-faint' }, () => locale.t('create.inviteHint')),
                Show({
                    get when() { return teams(); },
                    children: () => h('p', { class: 'text-ui-xs text-faint' }, () => locale.t('create.partnerHint'))
                }),
                SearchInput({
                    get value() { return query(); },
                    onInput: (value) => setQuery.set(value),
                    get placeholder() { return locale.t('create.search'); },
                    get label() { return locale.t('create.search'); }
                }),
                Show({
                    get when() { return tooMany(); },
                    children: () => h('p', { class: 'flex items-center gap-1.5 text-ui-sm font-semibold text-danger', role: 'alert' },
                        Icon({ name: 'alert', get size() { return 14; } }),
                        () => locale.t('create.tooMany')
                    )
                }),
                h('ul',
                    {
                        class: () => `flex max-h-72 flex-col gap-0.5 overflow-y-auto rounded-panel p-1.5 ${ PANEL_TONE.field }`,
                        'aria-label': () => locale.t('create.invite')
                    },
                    For({
                        get each() { return friends(); },
                        key: (person) => person.id,
                        children: (person) => h('li', {},
                            h('button',
                                {
                                    type: 'button',
                                    class: () => [
                                'flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-tile px-2 py-1.5 text-start transition-colors hover:bg-raised/70',
                                invitees().includes(person().id) ? 'bg-accent/10' : ''
                            ].filter(Boolean).join(' '),
                                    'aria-pressed': () => invitees().includes(person().id),
                                    onClick: () => toggleInvite(person().id)
                                },
                                Avatar({
                                    get person() { return person(); },
                                    size: 'sm',
                                    get presence() { return presence.dot(person().id); }
                                }),
                                h('span', { class: 'flex min-w-0 flex-1 flex-col' },
                                    h('span', { class: 'truncate text-ui-base font-semibold text-text', dir: 'auto' },
                                        () => person().displayName
                                    ),
                                    h('span', { class: 'truncate text-ui-xs text-muted', dir: 'ltr' },
                                        '@',
                                        () => person().handle
                                    )
                                ),
                                h('span',
                                    {
                                        'aria-hidden': 'true',
                                        class: () => [
                                            'flex h-6 w-6 items-center justify-center rounded-full border transition-colors',
                                            invitees().includes(person().id)
                                                ? 'border-accent-fill bg-accent-fill text-accent-ink'
                                                : 'border-line text-transparent'
                                        ].join(' ')
                                    },
                                    Icon({ name: 'selected', get size() { return 14; } })
                                )
                            )
                        )
                    }),
                    Show({
                        get when() { return alone(); },
                        children: () => h('li', { class: 'px-3 py-4 text-center text-ui-sm text-faint' },
                            () => nobody()
                        )
                    })
                )
            )
        );
    });
}
