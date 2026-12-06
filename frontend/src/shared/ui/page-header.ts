import { createMemo, h, Show, componentScope } from 'azerothjs';
import type { Child } from 'azerothjs';

/**
 * A page's heading, with what it is about under it and its actions beside it. `inline` keeps the
 * actions on the heading's line at every width, for one small control (a search that opens) that
 * should never drop under the heading on a phone. `corner` sets small icons on the heading's own line, across
 * from it. `beside` puts something small on the heading's line, right after it (a live count). `quiet`
 * keeps the heading for screen readers only,
 * where the bar over the page already says it.
 */
export default function PageHeader(props: { title: string; lead?: string; eyebrow?: string; actions?: Child; flush?: boolean; inline?: boolean; corner?: Child; beside?: Child; quiet?: boolean })
{
    return componentScope(() =>
    {
        const eyebrow = createMemo(() => props.eyebrow);
        const lead = createMemo(() => props.lead);
        const actions = createMemo(() => props.actions);
        const marked = createMemo(() => eyebrow() !== undefined);
        const led = createMemo(() => lead() !== undefined);
        const acting = createMemo(() => actions() !== undefined);
        const heading = createMemo(() => props.quiet === true ? 'sr-only' : 'title text-ui-3xl');

        return h('header',
            {
                class: () => [
                    'flex justify-between gap-3',
                    props.inline === true ? 'items-center' : 'flex-wrap items-end',
                    props.flush === true ? '' : props.inline === true ? 'pb-4' : 'pb-6'
                ].filter(Boolean).join(' ')
            },
            h('div', { class: () => props.inline === true ? 'flex min-w-0 flex-1 flex-col gap-2' : 'flex min-w-0 flex-[1_1_24rem] flex-col gap-2' },
                Show({
                    get when() { return marked(); },
                    children: () => h('p', { class: 'label -mb-1 text-ui-xs text-faint' }, () => eyebrow())
                }),
                Show({
                    get when() { return props.corner !== undefined; },
                    fallback: () => props.beside === undefined
                        ? h('h1', { class: () => heading() }, () => props.title)
                        : h('div', { class: 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1' },
                            h('h1', { class: () => heading() }, () => props.title),
                            () => props.beside
                        ),
                    children: () => h('div', { class: 'flex items-center justify-between gap-3' },
                        h('h1', { class: 'title min-w-0 text-ui-3xl' }, () => props.title),
                        h('div', { class: '-me-2 flex shrink-0 items-center gap-1' }, () => props.corner)
                    )
                }),
                Show({
                    get when() { return led(); },
                    children: () => h('p', { class: 'max-w-[40rem] text-ui-md text-muted' }, () => lead())
                })
            ),
            Show({
                get when() { return acting(); },
                children: () => h('div', { class: () => props.inline === true ? 'flex min-w-0 shrink items-center justify-end' : 'flex flex-wrap items-center gap-3' }, () => actions())
            })
        );
    });
}
