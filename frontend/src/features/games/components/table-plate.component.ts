import AiBadge from './ai-badge.component.ts';
import { onCleanup, untrack, type Child, createMemo, createSignal, createEffect, h, For, Show, componentScope } from 'azerothjs';

import type { MatchPlayer } from '../../../engine/core/match.ts';
import Avatar from '../../../shared/ui/avatar.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { aboutPerson } from '../../social/lib/person-menu.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { useAccount } from '../../account/stores/account.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { useVoice } from '../../calls/stores/voice.store.ts';
import type { PlateTone } from './plate-tag.ts';

export interface PlateTeam
{
    side: number;
    says?: string;
}

export default function TablePlate(props: {
    who: string;
    ai?: boolean;
    name: string;
    turn?: boolean;
    remainingMs?: number;
    turnMs?: number;
    marker?: Child;
    facts?: Child;
    tag?: string;
    tone?: PlateTone;
    dim?: boolean;
    bubble?: string;
    below?: boolean;
    anchor?: 'start' | 'end' | 'centre';
    ink?: string;
    trail?: Child;
    team?: PlateTeam;
    look?: MatchPlayer['look'];
})
{
    return componentScope(() =>
    {
        const people = usePeople();
        const voice = useVoice();
        const device = useDevice();
        const account = useAccount();
        const locale = useLocale();
        const theirs = createMemo(() => account.user()?.handle !== props.who);
        const STILL_OVER_MS = 10 * 60 * 1000;

        const STEP_MS = 1000;

        const SLOW_STEP_MS = 60_000;
        const [beat, setBeat] = createSignal(runtime().clock.now());
        let heardAt = untrack(() => runtime().clock.now());

        let stop: () => void = () => undefined;
        createEffect(() => {
            void props.remainingMs;

            const at = runtime().clock.now();

            heardAt = at;
            setBeat.set(at);
        });
        const quiet = createMemo(() => device.reducedMotion());
        const long = createMemo(() => props.remainingMs !== undefined && props.remainingMs > STILL_OVER_MS);
        const step = createMemo(() => props.turn === true && quiet() && !long() ? STEP_MS : SLOW_STEP_MS);
        createEffect(() => {
            const every = step();

            untrack(() =>
            {
                stop();
                stop = runtime().clock.every(every, () => setBeat.set(runtime().clock.now()));
            });
        });
        onCleanup(() => stop());
        /**
         * A name too long for its plate runs past like a ticker, instead of being cut: the plate
         * measures it whenever the name or the plate's width changes. Still motion keeps the ellipsis.
         */
        const run = (box: HTMLElement) =>
        {
            const measure = () =>
            {
                delete box.dataset.run;
                // Measured to the fraction: a name a tenth of a pixel too wide is already cut with an ellipsis.
                const text = box.firstElementChild?.getBoundingClientRect().width ?? 0;
                const room = box.getBoundingClientRect().width;
                if (text - room <= 0.01 || untrack(() => device.reducedMotion()))
                {
                    return;
                }
                const style = getComputedStyle(box);
                const sign = style.direction === 'rtl' ? 1 : -1;
                // One whole name and the gap before its copy (1.5em in the marquee utility), so the loop meets itself.
                const lap = text + parseFloat(style.fontSize) * 1.5;
                box.style.setProperty('--run', `${ sign * lap }px`);
                // About 30px a second while moving, which is the last three quarters of each lap.
                box.style.setProperty('--run-ms', `${ Math.round(Math.max(4000, lap / 30 * 1000 / 0.75)) }ms`);
                box.dataset.run = '';
            };
            const watch = new ResizeObserver(() => measure());
            watch.observe(box);
            createEffect(() =>
            {
                void props.name;
                queueMicrotask(measure);
            });
            onCleanup(() => watch.disconnect());
        };
        const speaking = createMemo(() => voice.speaking(props.who));
        const marker = createMemo(() => props.marker);
        const marked = createMemo(() => marker() !== undefined);
        const facts = createMemo(() => props.facts);
        const stated = createMemo(() => facts() !== undefined);
        const trail = createMemo(() => props.trail);
        const trailed = createMemo(() => trail() !== undefined);
        const tag = createMemo(() => props.tag ?? '');
        const tagged = createMemo(() => tag() !== '');
        const tone = createMemo(() => props.tone ?? 'neutral');
        const clock = createMemo(() => ((): { key: string; style: string; still: boolean }[] =>
        {
            if (props.turn !== true || props.remainingMs === undefined || props.turnMs === undefined || props.turnMs <= 0)
            {
                return [];
            }

            if (!long() && !quiet())
            {
                return [{ key: `${ props.who }-${ props.remainingMs }`, style: `--from: ${ Math.min(1, props.remainingMs / props.turnMs).toFixed(4) }; --ms: ${ Math.round(props.remainingMs) }ms`, still: false }];
            }

            const left = Math.max(0, props.remainingMs - (beat() - heardAt));

            return [{ key: `${ props.who }-still`, style: `--from: ${ Math.min(1, left / props.turnMs).toFixed(4) }`, still: true }];
        })());

        return h('div',
            {
                class: 'table-plate',
                // A table lays out left to right, but a plate reads in the page's language: in Persian the face is on the right.
                dir: () => locale.dir(),
                'data-theme': 'dark',
                'data-turn': () => props.turn === true ? 'true' : undefined,
                'data-dim': () => props.dim === true ? 'true' : undefined,
                'data-bubble': () => props.below === true ? 'below' : undefined,
                'data-anchor': () => props.anchor,
                'data-team': () => props.team?.side,
                'data-speaking': () => speaking() ? 'true' : undefined,
                style: () => props.ink === undefined ? undefined : `--ink: ${ props.ink }`,
                'aria-current': () => props.turn === true ? 'true' : undefined
            },
            h('span', { class: 'table-plate-avatar', 'data-speaking': () => speaking() ? 'true' : undefined },
                Avatar({ get person() { return people.byHandle(props.who); }, size: 'sm', ringOn: 'void' }),
                For({
                    get each() { return clock(); },
                    key: (one) => one.key,
                    children: (one) => h('svg',
                        {
                            class: 'table-plate-clock',
                            viewBox: '0 0 40 40',
                            'aria-hidden': 'true',
                            style: () => one().style,
                            'data-still': () => one().still ? 'true' : undefined
                        },
                        h('circle', { cx: '20', cy: '20', r: '18.5', pathLength: '100' })
                    )
                }),
                Show({
                    get when() { return marked(); },
                    children: () => h('span', { class: 'table-plate-marker' }, () => marker())
                }),
                Show({
                    get when() { return props.team; },
                    children: (team) => h('span', { class: 'table-plate-team', 'data-side': () => team().side },
                        Show({
                            get when() { return team().says; },
                            children: (said) => h('span', { class: 'sr-only' }, () => said())
                        })
                    )
                }),
                Show({
                    get when() { return voice.mark(props.who); },
                    children: (mark) => h('span', { class: 'table-plate-voice', 'aria-hidden': 'true', 'data-mark': () => mark() },
                        Icon({
                            get name() { return mark() === 'muted' ? 'voice-off' : 'voice'; },
                            get size() { return 10; }
                        })
                    )
                })
            ),
            h('span', { class: 'table-plate-text' },
                h('span', { class: 'table-plate-identity flex min-w-0 max-w-full items-center gap-1' },
                    AiBadge({ get ai() { return props.ai; } }),
                    h('span', { class: 'table-plate-name marquee', dir: 'auto', ref: run }, h('span', { 'data-text': () => props.name }, () => props.name))
                ),
                Show({
                    get when() { return stated(); },
                    children: () => h('span', { class: 'table-plate-facts' }, () => facts())
                })
            ),
            Show({
                get when() { return tagged(); },
                children: () => h('span', { class: 'table-plate-tag', 'data-tone': () => tone() }, () => tag())
            }),
            Show({
                get when() { return trailed(); },
                children: () => h('span', { class: 'table-plate-trail' }, () => trail())
            }),
            Show({
                get when() { return props.bubble; },
                children: (said) => h('span', { class: 'table-plate-bubble', dir: 'auto', role: 'status' },
                    () => said()
                )
            }),
            Show({
                get when() { return theirs(); },
                children: () => h('button',
                    {
                        type: 'button',
                        class: 'table-plate-press',
                        tabindex: '-1',
                        'aria-haspopup': 'dialog',
                        'aria-label': () => locale.t('actions.about', { name: props.name }),
                        onClick: () => aboutPerson(props.who, props.look, props.ai)
                    }
                )
            })
        );
    });
}
