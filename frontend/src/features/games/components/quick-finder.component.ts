import { useNavigate, createSignal, createMemo, h, Show, componentScope } from 'azerothjs';

import Button from '../../../shared/ui/button.ts';
import Toggle from '../../../shared/ui/switch.ts';
import Segmented, { type SegmentItem } from '../../../shared/ui/segmented.ts';
import SheetHeader from '../../../shared/ui/sheet-header.ts';
import { STAKE_LADDER } from '../../../../../backend/src/contract.ts';
import type { GameId } from '../../../shared/data/games.ts';
import { formatsOf, type TableMode } from '../data/tables.ts';
import { faceOf, paceOf } from '../lib/clocks.ts';
import { openTable } from '../lib/open-table.ts';
import { cubeAsked, fitted, recallAsk, rememberAsk } from '../lib/quick-asks.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLobby } from '../stores/lobby.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { OverlayProps } from '../../../shared/stores/overlay.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { useVault } from '../../wallet/stores/vault.store.ts';
import PaidTerms from './paid-terms.component.ts';

const BLINDS = ['low', 'mid', 'high'] as const;

/** The option that asks for no particular value, and the free seat among the stakes. */
const ANY = 'any';
const FREE = 'free';

export default function QuickFinder(props: OverlayProps & { game: GameId })
{
    return componentScope(() =>
    {
        const catalogue = useCatalogue();
        const lobby = useLobby();
        const locale = useLocale();
        const toasts = useToasts();
        const vaults = useVault();
        const { navigate } = useNavigate();
        // Opened from one game's page, for that game only: there is no other game to pick here.
        const game = () => props.game;
        const named = createMemo(() =>
        {
            const entry = catalogue.games.find((one) => one.id === props.game);
            return entry === undefined ? undefined : locale.t(entry.nameKey);
        });
        const [ask, setAsk] = createSignal(recallAsk(props.game, catalogue.rules(props.game)));
        const [pending, setPending] = createSignal(false);
        const [stake, setStake] = createSignal(null as string | null);
        const rules = createMemo(() => catalogue.rules(game()));
        const formats = createMemo(() => formatsOf(rules()));
        const sized = createMemo(() => formats().length > 1);
        const paced = createMemo(() => rules().modes.length > 1);
        const aimed = createMemo(() => rules().targets.length > 1);
        const cubed = createMemo(() => cubeAsked(ask(), rules()));
        const staked = createMemo(() => rules().hasBlinds);
        const clocked = createMemo(() => rules().clocks.length > 0 && (ask().mode ?? 'live') === 'live');
        const mode = createMemo(() => ask().mode ?? 'live');
        const handed = createMemo(() => game() === 'hokm');
        const busy = createMemo(() => pending() || lobby.finding().includes(game()));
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
        const paying = createMemo(() =>
        {
            const vaultNow = vault();
            return vaultNow !== null && vaultNow.may === 'yes' && mode() === 'live';
        });
        /** The reader has a configured vault but has not accepted the coin-table terms yet: the stakes stay locked until they do, so the row shows with the terms instead of staying hidden. */
        const needsTerms = createMemo(() =>
        {
            const vaultNow = vault();
            return vaultNow !== null && vaultNow.may === 'paid-terms' && mode() === 'live';
        });
        const offering = createMemo(() => mode() === 'live' && (paying() || paidOff() || needsTerms()));
        const ladder = createMemo(() => vault()?.ladder ?? (paidOff() ? [...STAKE_LADDER] : []));
        const staking = createMemo(() =>
        {
            const stakeNow = stake();
            return paying() && stakeNow !== null && ladder().includes(stakeNow) ? stakeNow : null;
        });
        const wagering = createMemo(() => staking() !== null);
        const choose = (next: Record<string, unknown>) =>
        {
            if (!busy())
            {
                setAsk.set(fitted(next, rules()));
            }
        };

        const find = async () =>
        {
            if (busy())
            {
                return;
            }

            const asked = game();
            const wager = staking();

            setPending.set(true);
            rememberAsk(asked, ask());

            // No signature: the stake travels as a number of Coins, and the server locks the
            // entry when the table fills — the escrow is server-side now.
            openTable(
                lobby.quick(asked, ask(), wager === null ? undefined : { stake: wager }).then((id) =>
                {
                    const elsewhere = lobby.seated().find((table) => table.id === id && table.game !== asked);
                    const named = catalogue.games.find((entry) => entry.id === elsewhere?.game);

                    if (named !== undefined)
                    {
                        toasts.show({ kind: 'info', text: locale.t('quickMatch.stillPlaying', { game: locale.t(named.nameKey) }) });
                    }

                    return id;
                }),
                (to) =>
                {
                    props.close(true);
                    navigate(to);
                },
                () => setPending.set(false)
            );
        };

        return h('div', { class: 'flex flex-col gap-5 p-5' },
            SheetHeader({
                get title() { return locale.t('quickMatch.title'); },
                get accent() { return named(); },
                onClose: () => props.close(false)
            }),
            h('div',
                {
                    class: () => busy() ? 'flex flex-col gap-5 opacity-60' : 'flex flex-col gap-5',
                    inert: () => busy() ? '' : undefined
                },
                Show({
                    get when() { return sized(); },
                    children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                        h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.seats')),
                        Segmented({
                            block: true,
                            get label() { return locale.t('create.seats'); },
                            get value()
                            {
                                const askNow = ask();
                                return askNow.seats === undefined ? ANY : `${ askNow.seats }/${ askNow.teams }`;
                            },
                            get items(): SegmentItem[]
                            {
                                return [
                                    { id: ANY, label: locale.t('quickMatch.any') },
                                    ...formats().map((format) => ({
                                        id: `${ format.seats }/${ format.teams }`,
                                        label: format.teams ? locale.t('create.format.teams') : locale.plural('common.players', format.seats)
                                    }))
                                ];
                            },
                            onChange: (id) =>
                            {
                                const format = formats().find((one) => `${ one.seats }/${ one.teams }` === id);
                                choose({ ...ask(), seats: format?.seats, teams: format?.teams });
                            }
                        })
                    )
                }),
                Show({
                    get when() { return paced(); },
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
                            onChange: (id) => choose({ ...ask(), mode: id as TableMode })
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
                            get value() { return ask().clock ?? ANY; },
                            get items(): SegmentItem[]
                            {
                                return [
                                    { id: ANY, label: locale.t('quickMatch.any') },
                                    ...rules().clocks.map((id) => ({ id, label: `${ faceOf(locale, id) } ${ locale.t(`clock.${ paceOf(id) }`) }` }))
                                ];
                            },
                            onChange: (id) => choose({ ...ask(), clock: id === ANY ? undefined : id })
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
                            get value() { return staking() ?? FREE; },
                            get items(): SegmentItem[]
                            {
                                return [
                                    { id: FREE, label: locale.t('create.stake.free') },
                                    ...ladder().map((amount) => ({
                                        id: amount,
                                        label: `${ locale.n(Number(amount)) } ${ locale.plural('wallet.unit', Number(amount)) }`,
                                        disabled: !paying()
                                    }))
                                ];
                            },
                            onChange: (id) => setStake.set(id === FREE ? null : id)
                        }),
                        Show({
                            get when() { return needsTerms(); },
                            children: () => PaidTerms()
                        }),
                        Show({
                            get when() { return wagering(); },
                            children: () => h('p', { class: 'text-ui-xs text-faint' },
                                () => locale.t('quickMatch.stakeHint')
                            )
                        })
                    )
                }),
                Show({
                    get when() { return aimed(); },
                    children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                        h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.target')),
                        Segmented({
                            block: true,
                            get label() { return locale.t('create.target'); },
                            get value() { return ask().target === undefined ? ANY : String(ask().target); },
                            get items(): SegmentItem[]
                            {
                                const unit = handed() ? 'create.target.hands' : 'create.target.points';
                                return [
                                    { id: ANY, label: locale.t('quickMatch.any') },
                                    ...rules().targets.map((value) => ({ id: String(value), label: locale.plural(unit, value) }))
                                ];
                            },
                            onChange: (id) => choose({ ...ask(), target: id === ANY ? undefined : Number(id) })
                        })
                    )
                }),
                Show({
                    get when() { return cubed(); },
                    children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                        h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.cube')),
                        Segmented({
                            block: true,
                            get label() { return locale.t('create.cube'); },
                            get value() { return ask().cube === undefined ? ANY : String(ask().cube); },
                            get items(): SegmentItem[]
                            {
                                return [
                                    { id: ANY, label: locale.t('quickMatch.any') },
                                    { id: 'true', label: locale.t('quickMatch.cube.on') },
                                    { id: 'false', label: locale.t('quickMatch.cube.off') }
                                ];
                            },
                            onChange: (id) => choose({ ...ask(), cube: id === ANY ? undefined : id === 'true' })
                        })
                    )
                }),
                Show({
                    get when() { return staked(); },
                    children: () => h('fieldset', { class: 'flex flex-col gap-2' },
                        h('legend', { class: 'label mb-2 text-ui-sm text-muted' }, () => locale.t('create.blinds')),
                        Segmented({
                            block: true,
                            get label() { return locale.t('create.blinds'); },
                            get value() { return ask().blinds ?? ANY; },
                            get items(): SegmentItem[]
                            {
                                return [
                                    { id: ANY, label: locale.t('quickMatch.any') },
                                    ...BLINDS.map((level) => ({ id: level, label: locale.t(`create.blinds.${ level }`) }))
                                ];
                            },
                            onChange: (id) => choose({ ...ask(), blinds: id === ANY ? undefined : id })
                        })
                    )
                })
            ),
            Show({
                get when() { return !wagering(); },
                children: () => Toggle({
                    get checked() { return ask().humansOnly === true; },
                    get disabled() { return busy(); },
                    get label() { return locale.t('quickMatch.humansOnly'); },
                    get description()
                    {
                        return locale.t(ask().humansOnly === true ? 'quickMatch.humansOnlyHint' : 'quickMatch.aiSeats');
                    },
                    onChange: (checked) => choose({ ...ask(), humansOnly: checked })
                })
            }),
            Button({
                variant: 'primary',
                size: 'lg',
                block: true,
                leading: 'play',
                get loading() { return busy(); },
                onClick: () => void find(),
                children: () => locale.t('quickMatch.find')
            }),
            h('span', { class: 'sr-only', role: 'status' }, () => pending() ? locale.t('quickMatch.busy') : '')
        );
    });
}
