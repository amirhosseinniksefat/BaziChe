import { componentScope, For, Show } from 'azerothjs';

import Icon from '../icons/icon.component.ts';
import type { IconName } from '../icons/registry.ts';
import { button, li, span, ul } from './tags.ts';

export interface OfferTile
{
    id: string;
    /** The amount the tile sells, written out (`200`). */
    amount: string;
    /** What comes free on top, written out (`+10`), worn as a gold pill. */
    extra?: string;
    /** A quiet line under the amount (`210 in all`). */
    note?: string;
}

/**
 * Amounts on sale, each a tile pressed to pick it: an icon, the amount large, what comes free on top
 * in gold, and a quiet line under it. Two to a row on a phone, four on a wider screen, so the eye
 * reads them in order from the smallest. Money reads gold (`frontend-design`, the status tones).
 */
export default function OfferTiles(props: { items: OfferTile[]; icon: IconName; label: string; onPick: (id: string) => void })
{
    return componentScope(() =>
        ul({ class: 'm-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4', 'aria-label': () => props.label },
            For({
                get each() { return props.items; },
                key: (item) => item.id,
                children: (item) => li(null,
                    button(
                        {
                            type: 'button',
                            class: [
                                'flex min-h-32 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-panel border border-line bg-field px-3 py-4 text-center text-text',
                                'transition duration-150 ease-[var(--ease-ui)] hover:border-line-strong hover:bg-raised active:scale-[0.985]'
                            ],
                            onClick: () => props.onPick(item().id)
                        },
                        span('flex size-10 items-center justify-center rounded-full bg-gold/15 text-gold', Icon({ get name() { return props.icon; }, size: 22 })),
                        span('tally text-ui-2xl font-bold leading-none', () => item().amount),
                        Show({
                            get when() { return item().extra !== undefined; },
                            children: () => span('tally inline-flex h-5 items-center rounded-full bg-gold/15 px-2 text-ui-xs font-bold text-gold', () => item().extra)
                        }),
                        Show({
                            get when() { return item().note !== undefined; },
                            children: () => span('text-ui-xs text-muted', () => item().note)
                        })
                    )
                )
            })
        ));
}
