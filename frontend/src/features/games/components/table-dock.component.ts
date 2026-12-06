import { createSignal, createMemo, onMount, h, Show, componentScope } from 'azerothjs';

import TableMenu from './table-menu.component.ts';
import VoiceControl from './voice-control.component.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import { useVoice } from '../../calls/stores/voice.store.ts';
import { manageVoice } from '../../calls/lib/voice-manager.ts';

const canFullscreen = () =>
    typeof document !== 'undefined' && document.fullscreenEnabled === true;

export default function TableDock(props: {
    code?: string;
    animals?: boolean;
    target?: HTMLElement | null;
    onChat?: () => void;
    onResign?: () => void;
    onLeave?: () => void;
    voice?: string;
    hostVoice?: boolean;
    onHostVoice?: () => void;
    hostScope?: boolean;
    onHostScope?: () => void;
})
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const device = useDevice();
        const settings = useSettings();
        const overlay = useOverlay();
        const voice = useVoice();
        const [full, setFull] = createSignal(false);
        const sound = createMemo(() => settings.settings().sound);
        const background = createMemo(() => settings.settings().background);
        const hosting = createMemo(() => props.hostVoice !== undefined && props.onHostVoice !== undefined);
        const scoping = createMemo(() => props.hostScope !== undefined && props.onHostScope !== undefined);
        onMount(() => {
            const onChanged = () =>
            {
                setFull.set(document.fullscreenElement !== null);
            };

            document.addEventListener('fullscreenchange', onChanged);

            return () => document.removeEventListener('fullscreenchange', onChanged);
        });
        const toggleFull = () =>
        {
            // On touch the table menu and dialogs live in the app's overlay host, outside the arena.
            const host = device.coarse() ? document.documentElement : props.target ?? document.documentElement;

            if (document.fullscreenElement === null)
            {
                void host.requestFullscreen?.().catch(() => undefined);
                return;
            }

            void document.exitFullscreen?.().catch(() => undefined);
        };

        const openMenu = () =>
        {
            overlay.open(
                TableMenu,
                {
                    code: props.code ?? '',
                    ...(props.animals === true ? { animals: true } : {}),
                    ...(props.hostVoice === undefined || props.onHostVoice === undefined ? {} : { voice: props.hostVoice, onVoice: props.onHostVoice }),
                    ...(props.hostScope === undefined || props.onHostScope === undefined ? {} : { team: props.hostScope, onTeam: props.onHostScope }),
                    ...(props.voice !== undefined && voice.table() === props.voice ? { deaf: voice.deaf(), onDeafen: () => voice.toggleDeafen() } : {}),
                    ...(props.voice === undefined ? {} : { onVoiceManager: () => manageVoice(props.voice!) }),
                    ...(props.onResign === undefined ? {} : { onResign: props.onResign }),
                    ...(props.onLeave === undefined ? {} : { onLeave: props.onLeave })
                },
                { label: locale.t('play.menu.title') }
            );
        };

        return h('div', { class: 'flex shrink-0 items-center gap-1' },
            h('span',
                { class: 'hidden items-center gap-0.5 rounded-full border border-line bg-field/70 p-1 @2xl:fine:flex' },
                IconButton({
                    get icon() { return sound() ? 'sound' : 'sound-off'; },
                    get label() { return locale.t(sound() ? 'play.dock.soundOff' : 'play.dock.soundOn'); },
                    variant: 'ghost',
                    get pressed() { return sound(); },
                    onClick: () => settings.update({ sound: !sound() })
                }),
                IconButton({
                    get icon() { return background() ? 'background' : 'background-off'; },
                    get label()
                    {
                        return locale.t(background() ? 'play.dock.backgroundOff' : 'play.dock.backgroundOn');
                    },
                    variant: 'ghost',
                    get pressed() { return background(); },
                    onClick: () => settings.update({ background: !background() })
                }),
                Show({
                    get when() { return hosting(); },
                    children: () => IconButton({
                        get icon() { return props.hostVoice === true ? 'voice' : 'voice-off'; },
                        get label() { return locale.t(props.hostVoice === true ? 'voice.hostOff' : 'voice.hostOn'); },
                        variant: 'ghost',
                        get pressed() { return props.hostVoice === true; },
                        onClick: () => props.onHostVoice?.()
                    })
                }),
                Show({
                    get when() { return scoping(); },
                    children: () => IconButton({
                        get icon() { return props.hostScope === true ? 'shield' : 'people'; },
                        get label() { return locale.t(props.hostScope === true ? 'voice.toTable' : 'voice.toTeam'); },
                        variant: 'ghost',
                        get pressed() { return props.hostScope === true; },
                        onClick: () => props.onHostScope?.()
                    })
                }),
                Show({
                    get when() { return props.voice !== undefined; },
                    children: () => IconButton({
                        icon: 'settings',
                        get label() { return locale.t('voice.manager.open'); },
                        variant: 'ghost',
                        onClick: () => manageVoice(props.voice!)
                    })
                }),
                Show({
                    get when() { return canFullscreen(); },
                    children: () => IconButton({
                        get icon() { return full() ? 'fullscreen-exit' : 'fullscreen'; },
                        get label() { return locale.t(full() ? 'play.dock.windowed' : 'play.dock.fullscreen'); },
                        variant: 'ghost',
                        get pressed() { return full(); },
                        onClick: () => toggleFull()
                    })
                }),
                Show({
                    get when() { return props.onResign !== undefined; },
                    children: () => IconButton({
                        icon: 'report',
                        get label() { return locale.t('match.resign'); },
                        variant: 'ghost',
                        onClick: () => props.onResign?.()
                    })
                }),
                Show({
                    get when() { return props.onLeave !== undefined; },
                    children: () => IconButton({
                        icon: 'sign-out',
                        get label() { return locale.t('play.lobby.leave'); },
                        variant: 'ghost',
                        flip: true,
                        onClick: () => props.onLeave?.()
                    })
                })
            ),
            h('span', { class: 'flex @2xl:fine:hidden' },
                IconButton({
                    icon: 'more',
                    get label() { return locale.t('play.menu.title'); },
                    variant: 'ghost',
                    onClick: () => openMenu()
                })
            ),
            Show({
                get when() { return props.voice !== undefined; },
                children: () => VoiceControl({ get table() { return props.voice!; } })
            }),
            Show({
                get when() { return props.onChat !== undefined; },
                children: () => IconButton({
                    icon: 'chats',
                    get label() { return locale.t('play.table.chatShow'); },
                    variant: 'secondary',
                    onClick: () => props.onChat?.()
                })
            })
        );
    });
}
