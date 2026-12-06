import { createStore, createSignal, type Getter } from 'azerothjs';

import { forget, recallJson, rememberJson } from '../../../shared/lib/storage.ts';

export interface Settings
{
    sound: boolean;
    animalSounds: boolean;
    background: boolean;
    backgroundKind: BedChoice;
    backgroundVolume: number;
    haptics: boolean;
    railOpen: boolean;
    sidebarOpen: boolean;
    tableSidebarOpen: boolean;
    chatListOpen: boolean;
    /** The Chats tabs in the order the person dragged them into; empty is the app's own order. */
    chatTabs: string[];
    recentEmoji: string[];
    voiceStartMuted: boolean;
    voiceAutoJoin: boolean;
    voiceVolume: number;
    voiceTables: boolean;
    voiceTeam: boolean;
    voicePushToTalk: boolean;
    voiceTalkKey: string;
    voiceMic: string;
    voiceSpeaker: string;
    voiceLevels: Record<string, number>;
    voiceNoise: VoiceNoise;
    voiceEcho: boolean;
    voiceAgc: boolean;
    voiceInput: number;
    voiceAuto: boolean;
    voiceThreshold: number;
    voiceRelease: number;
    voiceQuality: VoiceQuality;
    /** Set once a device's quality has been moved up to the best, so that move is made only once. */
    voiceQualityBest: boolean;

    /** How fast a voice message plays: 1, 1.5 or 2, the speed its chip was last left at. */
    voiceRate: number;
    hintMoves: boolean;
    hintOutcome: boolean;
    quickAsks: Record<string, unknown>;
    notify: boolean;
    /** Whether this device was asked, once, to turn notifications on (`notify-ask-strip`). */
    notifyAsked: boolean;
    noticeSeen: string;
}

/** What plays behind a table: each game's own piece of music, rain, or birds by a stream. */
export type BedChoice = 'music' | 'rain' | 'birds';

export type VoiceNoise = 'off' | 'standard' | 'strong';

export type VoiceQuality = 'standard' | 'high' | 'best';

const STORAGE_KEY = 'baziche.settings';

/** A device that asked to save data starts with no background: a bed is half a megabyte nobody asked for. */
const savingData = () =>
    typeof navigator !== 'undefined' && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

export function defaultSettings(): Settings
{
    return {
        sound: true,
        animalSounds: true,
        background: !savingData(),
        backgroundKind: 'music',
        backgroundVolume: 0.3,
        haptics: true,
        railOpen: false,
        sidebarOpen: true,
        tableSidebarOpen: false,
        chatListOpen: true,
        chatTabs: [],
        recentEmoji: [],
        voiceStartMuted: false,
        voiceAutoJoin: true,
        voiceVolume: 1,
        voiceTables: false,
        voiceTeam: false,
        voicePushToTalk: false,
        voiceTalkKey: 'KeyV',
        voiceMic: '',
        voiceSpeaker: '',
        voiceLevels: {},
        voiceNoise: 'standard',
        voiceEcho: true,
        voiceAgc: true,
        voiceInput: 1,
        voiceAuto: true,
        voiceThreshold: -50,
        voiceRelease: 200,
        voiceQuality: 'best',
        voiceQualityBest: true,
        voiceRate: 1,
        hintMoves: true,
        hintOutcome: true,
        quickAsks: {},
        notify: false,
        notifyAsked: false,
        noticeSeen: ''
    };
}

function isSettings(value: unknown): value is Partial<Settings>
{
    return typeof value === 'object' && value !== null;
}

function initial(): Settings
{
    if (typeof window === 'undefined')
    {
        return defaultSettings();
    }
    const stored = recallJson(STORAGE_KEY, isSettings);
    if (stored === null)
    {
        return defaultSettings();
    }
    const merged = { ...defaultSettings(), ...stored };
    // Voice used to start on high; the best is the default now, for every device that never left
    // high. Once only, so somebody who picks high again keeps it.
    return stored.voiceQualityBest === true
        ? merged
        : { ...merged, voiceQuality: merged.voiceQuality === 'high' ? 'best' : merged.voiceQuality, voiceQualityBest: true };
}

export interface SettingsApi
{
    settings: Getter<Settings>;
    update(patch: Partial<Settings>): void;
    reset(): void;
}

export const useSettings = createStore((): SettingsApi =>
{
    const [settings, setSettings] = createSignal<Settings>(initial());

    const same = (a: Settings, b: Settings) =>
        (Object.keys(a) as (keyof Settings)[]).every((key) => a[key] === b[key]);

    return {
        settings,
        update: (patch) => setSettings((current) =>
        {
            const next = { ...current, ...patch };
            if (same(next, current))
            {
                return current;
            }
            rememberJson(STORAGE_KEY, next);
            return next;
        }),
        reset: () =>
        {
            setSettings(defaultSettings());
            forget(STORAGE_KEY);
        }
    };
});
