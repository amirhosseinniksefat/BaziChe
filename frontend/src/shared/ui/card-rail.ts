import { componentScope, type Child, type NavigateTarget } from 'azerothjs';

import Rail from './rail.ts';
import SectionHeading from './section-heading.ts';
import { section } from './tags.ts';

/**
 * A section of a page that is one row of cards: its heading, with a link to where all of them are,
 * over a `Rail` that scrolls sideways. A row rather than a grid, so however many there are it costs
 * the page the height of one card, and the page's own content below it stays where the reader
 * expects it.
 *
 * Spaced off what follows it by the page's section step (`mb-6`), so the caller places it and
 * writes no margin of its own.
 */
export default function CardRail(props: { id: string; title: string; more?: string; to?: NavigateTarget; children?: Child })
{
    return componentScope(() =>
        section({ class: 'mb-6 min-w-0', 'aria-labelledby': () => props.id },
            SectionHeading({
                get id() { return props.id; },
                get title() { return props.title; },
                get more() { return props.more; },
                get to() { return props.to; }
            }),
            Rail({
                get label() { return props.title; },
                get children() { return props.children; }
            })
        ));
}
