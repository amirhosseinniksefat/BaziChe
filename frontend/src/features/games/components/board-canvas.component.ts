import { createSignal, createMemo, onMount, createEffect, h, Show, For, componentScope } from 'azerothjs';

import { useDevice } from '../../../shared/stores/device.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { CELL, FRAME_ROUND, MARGIN } from '../../../engine/core/layout.ts';
import { FINISHED } from '../../../engine/core/path.ts';
import { placeOf } from '../../../engine/ludo/ludo-felt.ts';
import type { BoardGoal, BoardHandle, BoardOptions, BoardToken } from '../../../engine/core/bridge.ts';
import { sceneFor } from '../../../engine/core/scenes.ts';

export default function BoardCanvas(props: {
    game: string;
    rev: number;
    tokens: readonly BoardToken[];
    active: boolean;
    selected: string | null;
    goalForPawn: (key: string) => BoardGoal | undefined;
    rig: Omit<BoardOptions, 'host' | 'plate'>;
    onTable: (table: BoardHandle | null) => void;
})
{
    return componentScope(() =>
    {
        const device = useDevice();
        const locale = useLocale();
        const overlay = useOverlay();

        let host: HTMLDivElement | null = null;
        let handle: BoardHandle | null = null;
        const [failed, setFailed] = createSignal(false);
        const landing = createMemo(() => (() =>
        {
            const key = props.selected;
            if (!failed() || !props.active || key === null)
            {
                return null;
            }

            const pawn = props.tokens.find((token) => token.key === key && token.playable);
            const goal = props.goalForPawn(key);

            if (pawn === undefined || goal === undefined)
            {
                return null;
            }

            const home = props.tokens.filter((token) => token.colour === pawn.colour && token.at === FINISHED).length;

            return { key, label: goal.says, ...placeOf(pawn.colour, goal.to, 0, home) };
        })());
        const byKeyboard = (event: KeyboardEvent) =>
        {
            if (event.key === 'Enter' || event.key === ' ')
            {
                event.preventDefault();
                if (!event.repeat)
                {
                    (event.currentTarget as HTMLElement).click();
                }
            }
        };
        onMount(() => {
            let dropped = false;

            void (async () =>
            {
                if (host === null)
                {
                    return;
                }

                try
                {
                    const scene = sceneFor(props.game);

                    if (scene === null)
                    {
                        setFailed.set(true);
                        return;
                    }

                    const loaded = await scene();

                    if (dropped || host === null)
                    {
                        return;
                    }

                    handle = await loaded.open({ host, ...props.rig });

                    if (dropped)
                    {
                        handle.dispose();
                        handle = null;
                        return;
                    }

                    handle.still(device.reducedMotion());

                    if (overlay.blocking())
                    {
                        handle.pause();
                    }

                    props.onTable(handle);
                }
                catch
                {
                    props.onTable(null);
                    handle?.dispose();
                    handle = null;
                    setFailed.set(true);
                }
            })();

            return () =>
            {
                dropped = true;
                props.onTable(null);
                handle?.dispose();
                handle = null;
            };
        });
        createEffect(() => {
            const reduced = device.reducedMotion();

            handle?.still(reduced);
        });
        createEffect(() => {
            const blocking = overlay.blocking();

            if (blocking)
            {
                handle?.pause();
            }
            else
            {
                handle?.resume();
            }
        });

        return h('div',
            {
                class: 'board-plate [direction:ltr] relative isolate @container inline-full block-full bg-[url(/board/ludo-board.svg)] bg-[length:100%_100%] bg-no-repeat overflow-hidden',
                role: 'group',
                'aria-label': () => locale.t('match.board'),
                style: () => `--rim:${ (MARGIN * 100).toFixed(4) }cqi; --cell:${ (CELL * 100).toFixed(4) }cqi; border-radius:${ (FRAME_ROUND * 100).toFixed(3) }%`
            },
            h('div', { class: 'board-canvas absolute inset-0', ref: (element: HTMLDivElement) => host = element }),
            Show({
                get when() { return failed(); },
                children: () => For({
                    get each() { return [...props.tokens]; },
                    key: (token) => `${ props.rev }:${ token.key }`,
                    children: (token) => h('span',
                        {
                            class: 'board-token absolute inset-s-0 inset-bs-0 inline-[calc(var(--cell)*0.80)] block-[calc(var(--cell)*0.80)] [translate:calc(var(--rim)_+_var(--at-col)_*_var(--cell)_+_var(--cell)_*_0.10)_calc(var(--rim)_+_var(--at-row)_*_var(--cell)_+_var(--cell)_*_0.10)] z-[calc(var(--at-row)*10)] origin-[50%_62.5%] [transition:translate_var(--duration-ui,180ms)_var(--ease-ui,ease)] motion-reduce:[transition:none] data-home:[scale:0.62]',
                            role: () => props.active && token().playable ? 'button' : undefined,
                            tabindex: () => props.active && token().playable ? 0 : undefined,
                            'aria-hidden': () => props.active && token().playable ? undefined : 'true',
                            'aria-label': () =>
                            {
                                const tokenNow = token();
                                return props.active && tokenNow.playable
                                    ? props.goalForPawn(tokenNow.key)?.says
                                    : undefined;
                            },
                            'aria-pressed': () =>
                            {
                                const tokenNow = token();
                                return props.active && tokenNow.playable ? props.selected === tokenNow.key : undefined;
                            },
                            'data-key': () => token().key,
                            onKeydown: byKeyboard,
                            onClick: () =>
                            {
                                if (props.active && token().playable)
                                {
                                    props.rig.onPreview?.(props.selected === token().key ? null : token().key);
                                }
                            },
                            'data-home': () => token().at === FINISHED ? 'true' : undefined,
                            style: () =>
                            {
                                const tokenNow = token();
                                return `--at-col:${ tokenNow.col }; --at-row:${ tokenNow.row }; --pawn: url('/board/pawn-${ tokenNow.colour }.svg'); --tone: var(--ludo-${ tokenNow.colour })`;
                            }
                        }
                    )
                })
            }),
            Show({
                get when() { return landing() !== null; },
                children: () => h('span',
                    {
                        class: 'board-landing',
                        role: 'button',
                        tabindex: '0',
                        'aria-label': () => landing()!.label,
                        style: () =>
                        {
                            const landingNow = landing();
                            return `--at-col:${ landingNow!.col }; --at-row:${ landingNow!.row }`;
                        },
                        onKeydown: byKeyboard,
                        onClick: (event: PointerEvent) =>
                        {
                            if (landing() !== null)
                            {
                                props.rig.onPick?.(landing()!.key, event.detail === 0);
                            }
                        }
                    }
                )
            })
        );
    });
}
