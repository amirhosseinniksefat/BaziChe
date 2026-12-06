import { componentScope, Show } from 'azerothjs';

import type { Person } from '../data/person.ts';
import { useLocale } from '../i18n/locale.store.ts';
import Icon from '../icons/icon.component.ts';
import Avatar, { type Presence } from './avatar.ts';
import Button from './button.ts';
import IconButton from './icon-button.ts';
import { article, button, p, span } from './tags.ts';
import { PANEL_TONE } from './variants.ts';

/** Where the reader stands with the person: nothing yet, asked and waiting, or friends. */
export type PersonCardState = 'stranger' | 'asked' | 'friend';

/**
 * Somebody the reader may want to know, as a card: their picture and name (pressed, they open the
 * person), why they are suggested, and a button to ask them to be friends. With `onPass` it carries a
 * close button in its corner as well, to say they are not wanted here.
 *
 * One card for every list of people to meet, the Chats suggestions and Discover alike, so the two
 * cannot drift apart.
 */
export default function PersonCard(props: {
    person: Person;
    reason: string;
    state: PersonCardState;
    presence?: Presence;
    /** The nameplate the name is drawn on, if the person wears one. */
    plate?: string;
    onOpen: () => void;
    onAdd: () => void;
    onPass?: () => void;
})
{
    return componentScope(() =>
    {
        const locale = useLocale();

        return article(() => `relative flex h-full flex-col items-center gap-1.5 rounded-panel p-3 text-center ${ PANEL_TONE.field }`,
            Show({
                get when() { return props.onPass !== undefined; },
                // The button is placed by a frame of its own: its own class keeps it relative.
                children: () => span('absolute end-1 top-1',
                    IconButton({
                        icon: 'close',
                        get label() { return locale.t('friends.suggestion.pass'); },
                        size: 'xs',
                        class: 'text-muted',
                        onClick: () => props.onPass?.()
                    })
                )
            }),
            button(
                {
                    type: 'button',
                    class: 'group flex min-w-0 max-w-full cursor-pointer flex-col items-center gap-1.5',
                    'aria-haspopup': 'dialog',
                    onClick: () => props.onOpen()
                },
                Avatar({
                    get person() { return props.person; },
                    size: 'lg',
                    get presence() { return props.presence; }
                }),
                span('flex min-w-0 max-w-full items-center gap-1',
                    span(
                        {
                            class: 'min-w-0 truncate text-ui-sm font-semibold text-text transition-colors group-hover:text-accent',
                            dir: 'auto',
                            'data-plate': () => props.plate
                        },
                        () => props.person.displayName
                    ),
                    Show({
                        get when() { return props.person.isMinor; },
                        children: () => Icon({ name: 'shield', get size() { return 13; }, class: 'shrink-0 text-live' })
                    })
                )
            ),
            p('line-clamp-2 text-ui-xs text-muted', () => props.reason),
            Show({
                get when() { return props.state === 'stranger'; },
                fallback: () => Button({
                    variant: 'secondary',
                    size: 'sm',
                    block: true,
                    disabled: true,
                    get leading() { return props.state === 'friend' ? 'friend-check' : 'clock'; },
                    class: 'mt-auto',
                    children: () => locale.t(props.state === 'friend' ? 'person.friends' : 'person.added')
                }),
                children: () => Button({
                    variant: 'primary',
                    size: 'sm',
                    block: true,
                    class: 'mt-auto',
                    // The card already says who: the button only says what. A screen reader still hears "Add friend".
                    get label() { return locale.t('person.add'); },
                    onClick: () => props.onAdd(),
                    children: () => locale.t('friends.suggestion.add')
                })
            })
        );
    });
}
