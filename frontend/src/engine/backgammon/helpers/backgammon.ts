import { BAR, OFF, facing, keyOf, type Hop, type Side } from '../../../../../backend/src/contract.ts';
import { stage } from '../../../../../backend/src/contract.ts';

export type Outcome = 'hit' | 'enter' | 'enterHit' | 'off';

export function outcomeOf(side: Side, hop: Hop): Outcome | null
{
    const hit = hop.to !== OFF && side.them[facing(hop.to)] === 1;

    if (hop.from === BAR)
    {
        return hit ? 'enterHit' : 'enter';
    }

    if (hop.to === OFF)
    {
        return 'off';
    }

    return hit ? 'hit' : null;
}

export function hits(outcome: Outcome | null)
{
    return outcome === 'hit' || outcome === 'enterHit';
}

interface Way
{
    hops: Hop[];
    left: string;
    plain: boolean;
}

export function reachOf(side: Side, dice: readonly number[], staged: readonly Hop[], from: number): Map<number, Hop[]>
{
    const ways = new Map<number, Way>();

    const walk = (hops: Hop[], spot: number) =>
    {
        const held = stage(side, dice, [...staged, ...hops]);

        if (held === null)
        {
            return;
        }

        if (hops.length > 0)
        {
            const known = ways.get(spot);
            const left = keyOf(held.at);

            if (known === undefined || hops.length < known.hops.length)
            {
                ways.set(spot, { hops, left, plain: true });
            }
            else if (hops.length === known.hops.length && left !== known.left)
            {
                known.plain = false;
            }
        }

        if (spot === OFF)
        {
            return;
        }

        for (const hop of held.next)
        {
            if (hop.from === spot)
            {
                walk([...hops, hop], hop.to);
            }
        }
    };

    walk([], from);

    return new Map([...ways].filter(([, way]) => way.plain).map(([to, way]) => [to, way.hops]));
}
