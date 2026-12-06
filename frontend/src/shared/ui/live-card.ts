import { Link, Show, componentScope, type NavigateTarget } from 'azerothjs';

import type { Person } from '../data/person.ts';
import Icon from '../icons/icon.component.ts';
import AvatarGroup from './avatar-group.ts';
import { img, span } from './tags.ts';
import { PANEL_HOVER, PANEL_TONE } from './variants.ts';

/**
 * Something happening right now that the reader can open and look in on, as a card: its picture and
 * name, a line about it, the faces of who is in it with how many they are, and the word for what
 * pressing it does. The whole card is the link, so a thumb has a large target and a screen reader
 * hears one link with everything on it, not three small ones.
 *
 * Fixed in width and snapped, so a row of them sits in a `Rail` (`CardRail`) and shows that there is
 * more to its side on a phone. It knows nothing of what is happening: the caller hands it the words.
 */
export default function LiveCard(props: {
    to: NavigateTarget;
    picture: string;
    title: string;
    detail?: string;
    people: Person[];
    total: number;
    /** Who `total` counts, already with the number: "4 players". */
    who: string;
    action: string;
})
{
    return componentScope(() =>
        Link({
            get to() { return props.to; },
            class: [
                'flex w-64 shrink-0 snap-start flex-col gap-3 rounded-panel p-3 text-start text-text',
                PANEL_TONE.field,
                PANEL_HOVER.field,
                'cursor-pointer transition duration-200 ease-[var(--ease-ui)] active:scale-[0.995]'
            ].join(' '),
            children: () => [
                span('flex min-w-0 items-center gap-3',
                    img({
                        src: () => props.picture,
                        alt: '',
                        width: 40,
                        height: 40,
                        loading: 'lazy',
                        decoding: 'async',
                        draggable: 'false',
                        class: 'block h-10 w-10 shrink-0 select-none object-contain'
                    }),
                    // The name, and across from it on the same line the word about it.
                    span('flex min-w-0 flex-1 items-baseline justify-between gap-2',
                        span('min-w-0 truncate text-ui-sm font-semibold text-text', () => props.title),
                        Show({
                            get when() { return props.detail !== undefined && props.detail !== ''; },
                            children: () => span({ class: 'shrink-0 text-ui-xs text-muted', dir: 'auto' }, () => props.detail)
                        })
                    )
                ),
                span('flex min-w-0 items-center gap-2',
                    AvatarGroup({
                        get people() { return props.people; },
                        get total() { return props.total; },
                        size: 'xs',
                        max: 4
                    }),
                    // Not `tally`, which sets a bare number left to right: this line has words with its number, so it follows the page.
                    span('min-w-0 flex-1 truncate text-ui-xs tabular-nums text-muted', () => props.who),
                    span('flex shrink-0 items-center gap-1 text-ui-xs font-semibold text-accent',
                        Icon({ name: 'watch', size: 14 }),
                        () => props.action
                    )
                )
            ]
        }));
}
