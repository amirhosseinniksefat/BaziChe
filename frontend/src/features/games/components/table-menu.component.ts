import { createMemo, h, For, componentScope } from 'azerothjs';

import Icon from '../../../shared/icons/icon.component.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import type { IconName } from '../../../shared/icons/registry.ts';
import type { OverlayProps } from '../../../shared/stores/overlay.store.ts';
import { copyText } from '../../../shared/lib/clipboard.ts';

interface Entry
{
    id: string;
    icon: IconName;
    label: string;
    danger?: boolean;
    flip?: boolean;
    run: () => void;
}

export default function TableMenu(props: OverlayProps & {
    code: string;
    full: boolean;
    animals?: boolean;
    voice?: boolean;
    onVoice?: () => void;
    team?: boolean;
    onTeam?: () => void;
    deaf?: boolean;
    onDeafen?: () => void;
    onVoiceManager?: () => void;
    onFullscreen?: () => void;
    onRules?: () => void;
    onResign?: () => void;
    onLeave?: () => void;
})
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const settings = useSettings();
        const sound = createMemo(() => settings.settings().sound);
        const current = createMemo(() => settings.settings());
        const copyCode = () =>
        {
            void copyText(props.code, 'play.dock.codeCopied', { dedupe: 'table-code' });
        };
        const entries = createMemo(() => (() =>
        {
            const list: Entry[] = [
                {
                    id: 'sound',
                    icon: sound() ? 'sound-off' : 'sound',
                    label: locale.t(sound() ? 'play.dock.soundOff' : 'play.dock.soundOn'),
                    run: () => settings.update({ sound: !sound() })
                },
                ...(props.animals === true
                    ? [{
                        id: 'animals',
                        icon: 'knight' as const,
                        label: locale.t(current().animalSounds ? 'chess.animals.off' : 'chess.animals.on'),
                        run: () => settings.update({ animalSounds: !current().animalSounds })
                    }]
                    : []),
                {
                    id: 'background',
                    icon: current().background ? 'background-off' : 'background',
                    label: locale.t(current().background ? 'play.dock.backgroundOff' : 'play.dock.backgroundOn'),
                    run: () => settings.update({ background: !current().background })
                },
                {
                    id: 'hint-moves',
                    icon: 'idea',
                    label: locale.t(current().hintMoves ? 'helpers.moves.hide' : 'helpers.moves.show'),
                    run: () => settings.update({ hintMoves: !current().hintMoves })
                },
                {
                    id: 'hint-outcome',
                    icon: 'idea',
                    label: locale.t(current().hintOutcome ? 'helpers.outcome.hide' : 'helpers.outcome.show'),
                    run: () => settings.update({ hintOutcome: !current().hintOutcome })
                }
            ];

            if (props.voice !== undefined && props.onVoice !== undefined)
            {
                list.push({
                    id: 'voice',
                    icon: props.voice ? 'voice-off' : 'voice',
                    label: locale.t(props.voice ? 'voice.hostOff' : 'voice.hostOn'),
                    run: () => props.onVoice?.()
                });
            }

            if (props.team !== undefined && props.onTeam !== undefined)
            {
                list.push({
                    id: 'voice-team',
                    icon: props.team ? 'people' : 'shield',
                    label: locale.t(props.team ? 'voice.toTable' : 'voice.toTeam'),
                    run: () => props.onTeam?.()
                });
            }

            if (props.deaf !== undefined && props.onDeafen !== undefined)
            {
                list.push({
                    id: 'deafen',
                    icon: props.deaf ? 'deafen' : 'listen',
                    label: locale.t(props.deaf ? 'voice.undeafen' : 'voice.deafen'),
                    run: () => props.onDeafen?.()
                });
            }

            if (props.onVoiceManager !== undefined)
            {
                list.push({
                    id: 'voice-manager',
                    icon: 'settings',
                    label: locale.t('voice.manager.open'),
                    run: () => props.onVoiceManager?.()
                });
            }

            if (props.onFullscreen !== undefined)
            {
                list.push({
                    id: 'fullscreen',
                    icon: props.full ? 'fullscreen-exit' : 'fullscreen',
                    label: locale.t(props.full ? 'play.dock.windowed' : 'play.dock.fullscreen'),
                    run: () => props.onFullscreen?.()
                });
            }

            if (props.onRules !== undefined)
            {
                list.push({
                    id: 'rules',
                    icon: 'info',
                    label: locale.t('rules.title'),
                    run: () => props.onRules?.()
                });
            }

            list.push({
                id: 'code',
                icon: 'copy',
                label: locale.t('play.dock.copy', { code: props.code.toUpperCase() }),
                run: copyCode
            });

            if (props.onResign !== undefined)
            {
                list.push({
                    id: 'resign',
                    icon: 'report',
                    label: locale.t('match.resign'),
                    danger: true,
                    run: () => props.onResign?.()
                });
            }

            if (props.onLeave !== undefined)
            {
                list.push({
                    id: 'leave',
                    icon: 'sign-out',
                    label: locale.t('play.lobby.leave'),
                    danger: true,
                    flip: true,
                    run: () => props.onLeave?.()
                });
            }

            return list;
        })());

        return h('div', { class: 'flex flex-col gap-1 p-3' },
            h('header', { class: 'flex items-center gap-3 px-2 pb-2 pt-1' },
                h('h2', { class: 'min-w-0 flex-1 truncate text-ui-lg font-semibold text-text' },
                    () => locale.t('play.menu.title')
                ),
                IconButton({
                    icon: 'close',
                    get label() { return locale.t('common.close'); },
                    variant: 'ghost',
                    onClick: () => props.close()
                })
            ),
            h('ul', { class: 'flex flex-col gap-0.5' },
                For({
                    get each() { return entries(); },
                    key: (entry) => entry.id,
                    children: (entry) => h('li', {},
                        h('button',
                            {
                                type: 'button',
                                class: () => [
                                    'flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-tile px-3 text-start text-ui-md transition-colors hover:bg-raised/70',
                                    entry().danger === true ? 'text-danger' : 'text-text'
                                ].join(' '),
                                onClick: () =>
                                {
                                    props.close();
                                    entry().run();
                                }
                            },
                            Icon({
                                get name() { return entry().icon; },
                                get size() { return 18; },
                                get class() { return entry().flip === true ? 'icon-flip' : ''; }
                            }),
                            h('span', { class: 'min-w-0 flex-1 truncate' }, () => entry().label)
                        )
                    )
                })
            )
        );
    });
}
