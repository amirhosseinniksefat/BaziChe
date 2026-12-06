import { trickWinner } from '../../../../../backend/src/contract.ts';
import { suitOf } from '../../../../../backend/src/contract.ts';
import type { HokmBoard } from '../../core/match.ts';
import type { Tip } from '../../core/tip.ts';

export function outcomeOf(card: number, view: Pick<HokmBoard, 'trick' | 'trump'>, seats: number): Tip | null
{
    if (view.trump === undefined)
    {
        return null;
    }

    const trump = suitOf(card) === view.trump;

    if (view.trick.length === 0)
    {
        return { key: trump ? 'helpers.hokm.lead.trump' : 'helpers.hokm.lead' };
    }

    if (trickWinner([...view.trick, card], view.trump) !== view.trick.length)
    {
        return { key: trump ? 'helpers.hokm.loses.trump' : 'helpers.hokm.loses' };
    }

    if (view.trick.length === seats - 1)
    {
        return { key: trump ? 'helpers.hokm.wins.trump' : 'helpers.hokm.wins' };
    }

    return { key: trump ? 'helpers.hokm.ahead.trump' : 'helpers.hokm.ahead' };
}
