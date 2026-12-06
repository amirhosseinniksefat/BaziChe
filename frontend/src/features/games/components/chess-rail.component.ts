import { createMemo, h, For, Show, componentScope } from 'azerothjs';

import ChessClock from './chess-clock.component.ts';
import TablePlate from './table-plate.component.ts';
import TurnClock from './turn-clock.component.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { Colour } from '../../../../../backend/src/contract.ts';
import type { PlateTone } from './plate-tag.ts';
import type { MatchPlayer } from '../../../engine/core/match.ts';

export interface TrayGroup
{
    key: string;
    name: string;
    nth: number[];
}

/**
 * One side of a chess table: the player, what they have taken and how far ahead that leaves them,
 * and their clock. It is the walnut rail the board stands between, as a backgammon table's seat is.
 */
export default function ChessRail(props: {
    who: string;
    ai?: boolean;
    name: string;
    side: Colour;
    me: boolean;
    turn: boolean;
    tag?: string;
    tone?: PlateTone;
    bubble?: string;
    tray: TrayGroup[];
    ahead: number;
    offerable: boolean;
    busy: boolean;
    onOffer: () => void;
    clocked: boolean;
    running: boolean;
    first: boolean;
    ms: number;
    remainingMs?: number;
    over: boolean;
    yours: boolean;
    look?: MatchPlayer['look'];
})
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const leads = createMemo(() => props.ahead > 0);
        const lead = createMemo(() => `+${ locale.n(props.ahead) }`);
        const leadSaid = createMemo(() => props.ahead > 0 ? locale.t('chess.lead', { count: locale.n(props.ahead) }) : '');
        const offering = createMemo(() => props.offerable);
        const clocked = createMemo(() => props.clocked);
        const firstClock = createMemo(() => (props.first || (!props.clocked && props.running)) && !props.over);
        const counting = createMemo(() => props.running && !props.first && props.remainingMs !== undefined);
        const ms = createMemo(() => props.ms);
        const sideSaid = createMemo(() => locale.t(props.side === 'w' ? 'chess.colour.w' : 'chess.colour.b'));

        return h('div', { class: 'chess-rail', 'data-me': () => props.me ? 'true' : undefined },
            TablePlate({
                get who() { return props.who; },
                get ai() { return props.ai; },
                get look() { return props.look; },
                get name() { return props.name; },
                get turn() { return props.turn; },
                get tag() { return props.tag; },
                get tone() { return props.tone; },
                get bubble() { return props.bubble; },
                get below() { return !props.me; },
                get anchor() { return props.me ? 'end' : 'start'; },
                get marker()
                {
                    return h('span', { class: 'chess-side', 'aria-hidden': 'true', 'data-side': () => props.side });
                },
                get facts()
                {
                    return h('span', { class: 'chess-tray', 'aria-hidden': 'true' },
                        For({
                            get each() { return props.tray; },
                            key: (group) => group.key,
                            children: (group) => h('span', { class: 'chess-taken' },
                                For({
                                    get each() { return group().nth; },
                                    key: (nth) => nth,
                                    children: (nth) => h('i', { 'data-piece': () => group().name, 'data-nth': () => nth() })
                                })
                            )
                        }),
                        h('b', { class: 'chess-lead', 'data-shown': () => leads() ? 'true' : undefined }, () => lead())
                    );
                }
            }),
            h('span', { class: 'sr-only' }, () => sideSaid()),
            h('span', { class: 'sr-only' }, () => leadSaid()),
            Show({
                get when() { return offering(); },
                children: () => IconButton({
                    icon: 'equal',
                    get label() { return locale.t('chess.offer'); },
                    variant: 'ghost',
                    class: 'chess-offer',
                    get disabled() { return props.busy; },
                    onClick: () => props.onOffer()
                })
            }),
            Show({
                get when() { return firstClock(); },
                children: () => TurnClock({
                    get remainingMs() { return props.remainingMs; },
                    get over() { return props.over; },
                    get yours() { return props.yours; },
                    brief: true,
                    class: 'chess-first'
                })
            }),
            Show({
                get when() { return clocked(); },
                children: () => ChessClock({
                    get ms() { return ms(); },
                    get running() { return counting(); },
                    get yours() { return props.yours; }
                })
            })
        );
    });
}
