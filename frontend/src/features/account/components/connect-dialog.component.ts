import { componentScope, createMemo, createSignal, onMount, Show } from 'azerothjs';

import type { Account } from '../../../shared/api/api.ts';
import { NURA_CHAIN } from '../../wallet/data/chain.ts';
import { NURA_WALLET_LINKS, nuraWalletDownload } from '../../wallet/data/nura-wallet.ts';
import { openWalletFile, privateKeyOf, WalletFileError, walletFileAddress, walletFileText } from '../../wallet/lib/browser-wallet.ts';
import { announcedWallets, discoverWallets, NURA_RDNS, shortAddress, type AnnouncedWallet, type WalletFailure } from '../../wallet/lib/wallet.ts';
import { PHRASE_WORDS, phraseKey } from '../../wallet/lib/wallet-phrase.ts';
import type { MessageKey } from '../../../locales/en.ts';
import '../../../locales/wallet-catalogue.ts';
import '../../../shared/icons/all.ts';
import { useAccount } from '../stores/account.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useWallet } from '../../wallet/stores/wallet.store.ts';
import SuspendedNotice from './suspended-notice.component.ts';
import Action from '../../../shared/ui/action.ts';
import Alert from '../../../shared/ui/alert.ts';
import Modal from '../../../shared/ui/modal.ts';
import PhraseField from '../../../shared/ui/phrase-field.ts';
import Stack from '../../../shared/ui/stack.ts';
import LinkCard from '../../../shared/ui/link-card.ts';
import Tabs from '../../../shared/ui/tabs.ts';
import type { IconName } from '../../../shared/icons/registry.ts';
import TextField from '../../../shared/ui/text-field.ts';

const ERRORS: Record<WalletFailure, MessageKey> = {
    'no-wallet': 'wallet.error.noWallet',
    'rejected': 'wallet.error.rejected',
    'unauthorized': 'wallet.error.unauthorized',
    'pending': 'wallet.error.pending',
    'chain': 'wallet.error.chain',
    'unavailable': 'wallet.error.unavailable',
    'busy': 'wallet.error.busy',
    'suspended': 'wallet.error.suspended',
    'funds': 'wallet.error.funds',
    'unknown': 'wallet.error.unknown'
};

/** An account file is a few hundred bytes, zipped or not; anything far bigger is not one, and is not read. */
const FILE_MOST = 16 * 1024;

/** What the file chooser takes: the account file settings exports. */
const ACCEPT = '.zip,application/zip,application/x-zip-compressed';

/** The ways back in, each a tab: by the wallet's words, its file, its private key, or a wallet app. */
type Way = 'phrase' | 'file' | 'key' | 'connect';

const WAYS: { id: Way; label: MessageKey; icon: IconName }[] = [
    { id: 'phrase', label: 'wallet.loadPhrase', icon: 'wallet' },
    { id: 'file', label: 'wallet.loadFile', icon: 'file' },
    { id: 'key', label: 'wallet.loadKey', icon: 'key' },
    { id: 'connect', label: 'wallet.loadConnect', icon: 'share' }
];

/** Nura Wallet's logo, kept in public/images: the wallet the connect tab offers. */
const NURA_LOGO = '/images/nura-wallet.webp';

/**
 * The way back into an account, four ways, a tab each, shown as its icon: the wallet's 12-word
 * phrase, the account file and its password, the wallet's private key, or a wallet app in this
 * browser, Nura Wallet first, that signs in as itself.
 *
 * A phrase or a key becomes this browser's own wallet; a wallet app stays the wallet, and is asked
 * for its account as the app always asks (`wallet.connect`). The connect tab also lists where to
 * get Nura Wallet, one link a platform, this device's first.
 *
 * The phrase is the one a wallet app shows (`lib/wallet-phrase.ts`), so an account kept in MetaMask
 * and the like comes in as the same address. The account file is the ZIP that settings exports (`sealAccountFile`), locked with a password.
 * With the password typed, choosing the file signs this browser in as that account at once; a file
 * chosen first shows whose it is, and Enter in the password opens it. A refusal (the wrong password,
 * or a file that is not an account file) is said under the password.
 *
 * It is a `shared/ui` composition like the onboarding it opens from: no element and no class of its own (the UI layer rule in `frontend-ui`).
 *
 * `navigate` arrives as a prop rather than from `useNavigate()`, because the page that opens it
 * fetches it on demand, and the one function is all of the router it needs.
 */
export default function ConnectDialog(props: { close: () => void; navigate: (to: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const wallet = useWallet();
        const account = useAccount();
        const [password, setPassword] = createSignal('');
        const [text, setText] = createSignal('');
        const [address, setAddress] = createSignal('');
        const [busy, setBusy] = createSignal(false);
        const [refusal, setRefusal] = createSignal<MessageKey | null>(null);
        /** A wallet app first: most people coming back have one, and it needs nothing typed. */
        const [way, setWay] = createSignal<Way>('connect');
        const [key, setKey] = createSignal('');
        const [words, setWords] = createSignal<string[]>(Array.from({ length: PHRASE_WORDS }, () => ''));
        const [present, setPresent] = createSignal<AnnouncedWallet[]>([]);
        const chosen = createMemo(() => address() !== '');
        const failure = createMemo(() => wallet.failure());
        const refused = () => { const said = refusal(); return said === null ? '' : locale.t(said); };

        // The wallet apps in this browser announce themselves (EIP-6963), some a moment after the page asks.
        onMount(() =>
        {
            setPresent.set(announcedWallets());

            return discoverWallets(() => setPresent.set(announcedWallets()));
        });

        /** The app announced under `rdns`, or a variant of it (MetaMask Flask is `io.metamask.flask`). */
        const installed = (rdns: string) => present().find((one) => one.rdns === rdns || one.rdns.startsWith(`${ rdns }.`));

        /** Goes on into the app as the account a way back in just established, if it did. */
        const land = (established: Account | null) =>
        {
            if (established !== null)
            {
                account.adoptWallet(established);
                props.navigate('/app');
            }
        };

        /**
         * Runs one way back in, one at a time: `work` answers with why it refused, or null once it has
         * signed in; anything it throws is said as unknown.
         */
        const attempt = async (work: () => Promise<MessageKey | null>) =>
        {
            if (busy())
            {
                return;
            }

            setBusy.set(true);
            setRefusal.set(null);

            try
            {
                setRefusal.set(await work());
            }
            catch
            {
                setRefusal.set('wallet.error.unknown');
            }
            finally
            {
                setBusy.set(false);
            }
        };

        /** Signs this browser in with a key a way found, or says `notIt` when it found none. */
        const signIn = async (secret: string | null, notIt: MessageKey) =>
        {
            if (secret === null)
            {
                return notIt;
            }

            land(await wallet.connectInBrowser(secret));
            return null;
        };

        const recall = () => attempt(async () => signIn(await phraseKey(words()), 'browserWallet.error.notAPhrase'));

        const enterKey = () => attempt(() => signIn(privateKeyOf(key()), 'browserWallet.error.notAKey'));

        const open = async () =>
        {
            if (!chosen() || password() === '')
            {
                return;
            }

            await attempt(async () =>
            {
                try
                {
                    return await signIn(await openWalletFile(text(), password()), 'browserWallet.error.notAFile');
                }
                catch (error)
                {
                    if (error instanceof WalletFileError)
                    {
                        return error.why === 'wrong-password' ? 'browserWallet.error.wrongPassword' : 'browserWallet.error.notAFile';
                    }
                    throw error;
                }
            });
        };

        /**
         * Signs in through the wallet app in this browser: Nura Wallet when it is here, else the first
         * app that announced itself, else whatever the page was given (`window.ethereum`). With none,
         * the wallet store says so, under the buttons.
         */
        const connectWallet = async () =>
        {
            if (busy())
            {
                return;
            }

            const there = installed(NURA_RDNS) ?? present()[0];

            setBusy.set(true);

            try
            {
                if (there !== undefined)
                {
                    wallet.adopt(there.provider);
                }

                land(await wallet.connect());
            }
            finally
            {
                setBusy.set(false);
            }
        };

        /** Nura Wallet's downloads, this device's first. */
        const downloads = () =>
        {
            const mine = nuraWalletDownload(navigator.userAgent, navigator.maxTouchPoints);

            return [...NURA_WALLET_LINKS].sort((one, other) => Number(other.url === mine) - Number(one.url === mine));
        };

        const pick = async (file: File) =>
        {
            setRefusal.set(null);
            setText.set('');
            setAddress.set('');

            const read = file.size > FILE_MOST
                ? ''
                : await file.arrayBuffer().then((data) => walletFileText(new Uint8Array(data))).catch(() => '');
            const whose = walletFileAddress(read);

            if (whose === null)
            {
                setRefusal.set('browserWallet.error.notAFile');
                return;
            }

            setText.set(read);
            setAddress.set(whose);
            await open();
        };

        /** The button under the phrase and the key, the one that loads what was typed. */
        const go = (load: () => Promise<void>) => Action({
            look: 'primary',
            size: 'lg',
            block: true,
            icon: 'key',
            get busy() { return busy(); },
            onClick: () => void load(),
            children: () => locale.t('browserWallet.phraseGo')
        });

        return Modal({
            get title() { return locale.t('wallet.choose'); },
            get aside() { const now = WAYS.find((one) => one.id === way()); return now === undefined ? '' : locale.t(now.label); },
            get closeLabel() { return locale.t('wallet.chooseClose'); },
            get locked() { return busy(); },
            onClose: () => props.close(),
            children: Stack({
                gap: 4,
                children: [
                    Tabs({
                        look: 'box',
                        get label() { return locale.t('wallet.loadWays'); },
                        get items() { return WAYS.map((one) => ({ id: one.id, label: locale.t(one.label), icon: one.icon })); },
                        get value() { return way(); },
                        onChange: (id) =>
                        {
                            setWay.set(id as Way);
                            setRefusal.set(null);
                        }
                    }),

                    Show({
                        get when() { return way() === 'key'; },
                        children: () => Stack({
                            gap: 4,
                            children: [
                                TextField({
                                    id: 'load-key',
                                    type: 'password',
                                    quietLabel: true,
                                    icon: 'key',
                                    get label() { return locale.t('wallet.loadKey'); },
                                    get placeholder() { return locale.t('wallet.loadKey'); },
                                    get error() { return refused(); },
                                    get value() { return key(); },
                                    onInput: (value) =>
                                    {
                                        setKey.set(value);
                                        setRefusal.set(null);
                                    },
                                    onEnter: () => void enterKey(),
                                    autocomplete: 'off',
                                    enterkeyhint: 'go'
                                }),
                                go(enterKey)
                            ]
                        })
                    }),

                    Show({
                        get when() { return way() === 'connect'; },
                        children: () => Stack({
                            gap: 4,
                            children: [
                                // Where to get Nura Wallet, one link a platform, then the one way to connect it.
                                Stack({
                                    gap: 2,
                                    columns: 3,
                                    children: downloads().map((link) => LinkCard({
                                        href: link.url,
                                        picture: link.logo,
                                        children: () => link.kind === 'apk' ? locale.t('wallet.nuraApk', { platform: link.platform }) : link.platform
                                    }))
                                }),
                                Action({
                                    look: 'primary',
                                    size: 'lg',
                                    block: true,
                                    picture: NURA_LOGO,
                                    get busy() { return busy(); },
                                    onClick: () => void connectWallet(),
                                    children: () => locale.t('wallet.connectWallet')
                                })
                            ]
                        })
                    }),

                    Show({
                        get when() { return way() === 'phrase'; },
                        children: () => Stack({
                            gap: 4,
                            children: [
                                PhraseField({
                                    id: 'load-phrase',
                                    get legend() { return locale.t('browserWallet.phrase'); },
                                    wordLabel: (number) => locale.t('browserWallet.phraseWord', { number }),
                                    get words() { return words(); },
                                    get error() { return refused(); },
                                    onChange: (next) =>
                                    {
                                        setWords.set(next);
                                        setRefusal.set(null);
                                    },
                                    onEnter: () => void recall(),
                                    other: {
                                        get label() { return locale.t('browserWallet.phraseLength', { count: words().length === 12 ? 24 : 12 }); },
                                        // The other length keeps the words typed so far, as many as it has room for.
                                        onSwitch: () =>
                                        {
                                            const many = words().length === 12 ? 24 : 12;

                                            setWords.set(Array.from({ length: many }, (_, at) => words()[at] ?? ''));
                                            setRefusal.set(null);
                                        }
                                    }
                                }),
                                go(recall)
                            ]
                        })
                    }),

                    Show({
                        get when() { return way() === 'file'; },
                        children: () => Stack({
                            gap: 4,
                            children: [
                                TextField({
                                    id: 'load-password',
                                    type: 'password',
                                    icon: 'key',
                                    get label() { return locale.t('browserWallet.filePassword'); },
                                    get placeholder() { return locale.t('browserWallet.password'); },
                                    get error() { return refused(); },
                                    get value() { return password(); },
                                    onInput: (value) =>
                                    {
                                        setPassword.set(value);
                                        setRefusal.set(null);
                                    },
                                    onEnter: () => void open(),
                                    autocomplete: 'current-password',
                                    enterkeyhint: 'go'
                                }),

                                Action({
                                    look: 'primary',
                                    size: 'lg',
                                    block: true,
                                    icon: 'file',
                                    get busy() { return busy(); },
                                    pick: { accept: ACCEPT, onFile: (file) => void pick(file) },
                                    children: () => chosen()
                                        ? locale.t('browserWallet.fileOf', { address: shortAddress(address()) })
                                        : locale.t('browserWallet.fileChoose')
                                })
                            ]
                        })
                    }),

                    Alert({
                        look: 'box',
                        get show() { return failure() !== null; },
                        get text() { const now = failure(); return now === null ? '' : locale.t(ERRORS[now], { chain: NURA_CHAIN.name }); }
                    }),

                    Show({
                        get when() { return wallet.suspension(); },
                        children: (held) => SuspendedNotice({ get held() { return held(); } })
                    })
                ]
            })
        });
    });
}
