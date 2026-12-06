import { createMemo, createSignal, h, For, componentScope } from 'azerothjs';

import Rail from '../../../shared/ui/rail.ts';
import UserCard from './user-card.component.ts';
import type { Person } from '../../../shared/data/person.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { fadeAway, slideFrom, standing } from '../../../shared/lib/leave.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { passedOver, passOver } from '../lib/passed-over.ts';
import { useSocial } from '../stores/social.store.ts';

/**
 * The people the reader may know, as cards: in a row that slides sideways (the Chats strip) or in a
 * grid (Discover). It is the one list both pages show, so a card asked or closed on either leaves the
 * same way: it fades, then the cards after it slide into its room.
 *
 * Asking someone to be friends takes their card away before the request goes: sent first, the
 * suggestions read again on its answer could take the card away halfway through its leaving. A
 * refusal brings it back. A closed card stays away on this device (`lib/passed-over.ts`).
 */
export default function Suggestions(props: { layout: 'rail' | 'grid'; label: string; most?: number })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const social = useSocial();
        const device = useDevice();
        /** The people asked here, kept out until the suggestions are read again without them. */
        const [asked, setAsked] = createSignal<ReadonlySet<string>>(new Set());
        const people = createMemo(() => social.reading('suggestions') === 'read'
            ? social.suggestions().filter((person) => !passedOver().has(person.id) && !asked().has(person.id)).slice(0, props.most ?? Infinity)
            : []);
        const cards = new Map<string, HTMLElement>();
        const still = () => device.reducedMotion();

        const ask = (id: string, on: boolean) =>
        {
            const next = new Set(asked());

            if (on)
            {
                next.add(id);
            }
            else
            {
                next.delete(id);
            }
            setAsked.set(next);
        };

        /** The card fades, is taken out by `out`, and the others slide from where they stood. */
        const away = async (id: string, out: () => void) =>
        {
            const card = cards.get(id);

            if (card !== undefined)
            {
                await fadeAway(card, still());
            }

            const before = standing([...cards].filter(([key, one]) => key !== id && one.isConnected).map(([, one]) => one));

            cards.delete(id);
            out();
            requestAnimationFrame(() => slideFrom(before, still()));
        };

        const add = async (id: string) =>
        {
            await away(id, () => ask(id, true));

            if (!await attempt(social.add(id), locale.t('person.added')))
            {
                ask(id, false);
            }
        };

        const card = (person: () => Person) => UserCard({
            get person() { return person(); },
            onAdd: (id) => void add(id),
            onPass: (id) => void away(id, () => passOver(id))
        });
        const keep = (person: () => Person) => (element: HTMLElement) => cards.set(person().id, element);

        if (props.layout === 'grid')
        {
            return h('ul',
                {
                    class: 'grid grid-cols-2 gap-3 @lg:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-5 @7xl:grid-cols-6',
                    'aria-label': () => props.label
                },
                For({
                    get each() { return people(); },
                    key: (person) => person.id,
                    children: (person) => h('li', { class: 'flex min-w-0', ref: keep(person) },
                        h('div', { class: 'flex-1' }, card(person))
                    )
                })
            );
        }

        return Rail({
            get label() { return props.label; },
            // Each swipe settles on a card, so a let-go row glides to the next one instead of stopping between two.
            inner: 'snap-mandatory',
            children: () => For({
                get each() { return people(); },
                key: (person) => person.id,
                // Narrow, so a phone shows two and a bit, and the row says it goes on.
                children: (person) => h('div', { class: 'w-28 shrink-0 snap-start', ref: keep(person) }, card(person))
            })
        });
    });
}
