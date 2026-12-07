import { componentScope, createSignal, h } from 'azerothjs';

import Button from '../../../shared/ui/button.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { useVault } from '../../wallet/stores/vault.store.ts';

/**
 * The coin-table terms, for a reader who has not accepted them yet: one tap accepts, the
 * paid stakes open, and the entry of every table from then on comes out of their coins.
 * Without this, nobody can ever reach a paid table — the server answers `paid-terms` and
 * the stake row stays hidden — so both table entries show it, not just one.
 */
export default function PaidTerms()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const toasts = useToasts();
        const vaults = useVault();
        const [accepting, setAccepting] = createSignal(false);

        const accept = async () =>
        {
            if (accepting())
            {
                return;
            }

            setAccepting(true);
            const said = await vaults.accept();
            setAccepting(false);

            if (said !== null)
            {
                toasts.show({ kind: 'error', text: locale.t(said) });
            }
        };

        return h('div', { class: 'flex flex-col gap-2' },
            h('p', { class: 'text-ui-xs text-muted' }, () => locale.t('quickMatch.termsNote')),
            Button({
                variant: 'secondary',
                block: true,
                get loading() { return accepting(); },
                onClick: () => void accept(),
                children: () => locale.t('quickMatch.termsAccept')
            })
        );
    });
}
