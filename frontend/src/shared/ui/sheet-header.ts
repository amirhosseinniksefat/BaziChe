import { h, Show, componentScope } from 'azerothjs';

import { useLocale } from '../i18n/locale.store.ts';
import IconButton from './icon-button.ts';

/** `accent`, when given, follows the title on its line in the primary colour: what the sheet is for, as "Quick play Hokm". */
export default function SheetHeader(props: { title: string; accent?: string | undefined; lead?: string; onClose: () => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();

        return h('header', { class: 'flex items-start justify-between gap-3' },
            h('div', { class: 'min-w-0' },
                h('h2', { class: 'title text-ui-xl text-text' },
                    () => props.title,
                    Show({
                        get when() { return props.accent !== undefined && props.accent !== ''; },
                        children: () => h('span', { class: 'text-accent' }, ' ', () => props.accent)
                    })
                ),
                Show({
                    get when() { return props.lead !== undefined; },
                    children: () => h('p', { class: 'mt-2 text-ui-base text-muted' }, props.lead)
                })
            ),
            IconButton({
                icon: 'close',
                get label() { return locale.t('common.close'); },
                variant: 'secondary',
                onClick: () => props.onClose()
            })
        );
    });
}
