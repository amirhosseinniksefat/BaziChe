import type { MountNode } from 'azerothjs';

import type { MatchView, TableMoney, TableSummary } from '../../../shared/api/api.ts';
import { chunk } from '../../../shared/lib/chunks.ts';
import type { EventBatch } from '../stores/match.store.ts';

export interface Staked
{
    amount: number;
    money?: TableMoney;
    short?: number;
}

const IN_FLIGHT = new Set(['locking', 'settling', 'refunding']);

export function stakedOf(table: TableSummary, coins?: number): Staked | undefined
{
    if (table.stake === undefined)
    {
        return undefined;
    }

    const amount = Number(table.stake);
    const still = table.money === undefined || !IN_FLIGHT.has(table.money.state);
    const short = still && coins !== undefined && coins < amount;

    return {
        amount,
        ...(table.money === undefined ? {} : { money: table.money }),
        ...(short ? { short: coins } : {})
    };
}

export interface BoardProps
{
    match: MatchView;
    events: EventBatch;
    stake?: Staked;
    speech?: Record<string, string>;
    turnMs?: number;
    onPresenting?: (busy: boolean) => void;
    onResult?: (id: string) => void;
}

export type BoardComponent = (props: BoardProps) => MountNode;

export const BOARDS: Readonly<Record<string, () => Promise<{ default: BoardComponent }>>> = {
    ludo: chunk(() => import('./match-board.component.ts')),
    hokm: chunk(() => import('./hokm-board.component.ts')),
    backgammon: chunk(() => import('./backgammon-board.component.ts')),
    poker: chunk(() => import('./poker-board.component.ts')),
    chess: chunk(() => import('./chess-board.component.ts'))
};

export const drawable = (game: string) => Object.hasOwn(BOARDS, game);
