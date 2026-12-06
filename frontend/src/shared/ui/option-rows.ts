import { componentScope, For, Show } from 'azerothjs';

import Icon from '../icons/icon.component.ts';
import type { IconName } from '../icons/registry.ts';
import Spinner from './spinner.ts';
import { button, li, span, ul } from './tags.ts';

export interface OptionRow
{
    id: string;
    icon: IconName;
    title: string;
    /** A second, quieter line: what the option is, or why it cannot be picked. */
    line?: string;
    /** Set at the row's end, such as a price. */
    end?: string;
    /** Shown, so nobody wonders where it went, but not pressable. */
    disabled?: boolean;
}

/**
 * A few ways to do one thing, each a full-width row pressed to go: an icon, a name and a line under
 * it, and something at the end (a price). The row that is working shows a spinner at its end, and
 * while one works every row holds still, so a second press cannot race the first.
 */
export default function OptionRows(props: { items: OptionRow[]; label: string; busy?: string | null; onPick: (id: string) => void })
{
    return componentScope(() =>
        ul({ class: 'm-0 flex list-none flex-col gap-2 p-0', 'aria-label': () => props.label },
            For({
                get each() { return props.items; },
                key: (item) => item.id,
                children: (item) => li(null,
                    button(
                        {
                            type: 'button',
                            disabled: () => item().disabled === true || (props.busy ?? null) !== null,
                            'aria-busy': () => props.busy === item().id,
                            class: [
                                'flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-tile border border-line bg-field px-3 py-2 text-start text-text',
                                'transition duration-150 ease-[var(--ease-ui)] hover:border-line-strong hover:bg-raised active:scale-[0.985]',
                                'disabled:cursor-not-allowed disabled:hover:border-line disabled:hover:bg-field disabled:active:scale-100',
                                () => item().disabled === true && 'opacity-50'
                            ],
                            onClick: () => props.onPick(item().id)
                        },
                        span('flex size-10 shrink-0 items-center justify-center rounded-tile bg-raised text-text', Icon({ get name() { return item().icon; }, size: 22 })),
                        span('flex min-w-0 flex-1 flex-col gap-0.5',
                            span('truncate text-ui-base font-semibold', () => item().title),
                            Show({
                                get when() { return item().line !== undefined; },
                                children: () => span('text-ui-sm text-muted', () => item().line)
                            })
                        ),
                        Show({
                            get when() { return props.busy === item().id; },
                            fallback: () => Show({
                                get when() { return item().end !== undefined; },
                                children: () => span('tally shrink-0 text-ui-base font-semibold text-gold', () => item().end)
                            }),
                            children: () => Spinner({ size: 20 })
                        })
                    )
                )
            })
        ));
}
