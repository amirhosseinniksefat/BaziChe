import { componentScope, createSignal } from 'azerothjs';

import Icon from '../icons/icon.component.ts';
import type { IconName } from '../icons/registry.ts';
import { useLocale } from '../i18n/locale.store.ts';
import Alert from './alert.ts';
import { button, div, input, label, p } from './tags.ts';
import { FIELD_BOX, FIELD_EDGE, FIELD_INPUT, GLASS_EDGE, GLASS_PANE } from './variants.ts';

/** The field's box, and its edge while what is in it is right. */
const BOX = {
    plain: { box: FIELD_BOX, right: FIELD_EDGE.right },
    glass: {
        box: [
            'flex w-full cursor-text items-center border text-text',
            GLASS_PANE,
            'transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-3 focus-within:outline-accent'
        ].join(' '),
        right: `${ GLASS_EDGE } hover:border-line-strong`
    }
};

/**
 * A line of text to type, in a large field: its label with a short hint beside it, an icon inside
 * the box, and what is wrong with it underneath, read out as it appears.
 *
 * The box is a `<label>` holding the input, so a press anywhere in it, the icon included, puts the
 * caret in the field. `error` turns the box red and says why; empty, it says nothing.
 *
 * A `password` field has an eye at its far end that shows what was typed and hides it again. A field
 * whose purpose the screen already names can keep its label for a screen reader only (`quietLabel`).
 * `glass` is for a field on a glass card.
 */
export default function TextField(props: {
    id: string;
    label: string;
    hint?: string;
    quietLabel?: boolean;
    glass?: boolean;
    type?: 'text' | 'password' | 'email';
    icon?: IconName;
    error?: string;
    value: string;
    onInput: (value: string) => void;
    name?: string;
    placeholder?: string;
    maxlength?: number;
    autocomplete?: string;
    enterkeyhint?: string;
    onEnter?: () => void;
    ref?: (element: HTMLInputElement) => void;
})
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const secret = props.type === 'password';
        const [shown, setShown] = createSignal(false);
        const hintId = `${ props.id }-hint`;
        const errorId = `${ props.id }-error`;
        const wrong = () => (props.error ?? '') !== '';
        const look = BOX[props.glass === true ? 'glass' : 'plain'];
        const described = () => [wrong() && errorId, props.hint !== undefined && hintId].filter(Boolean).join(' ') || undefined;

        return div('flex w-full flex-col gap-1.5',
            div(['flex flex-wrap items-baseline gap-x-2', props.quietLabel === true && 'sr-only'],
                label({ class: 'text-ui-base font-semibold', for: props.id }, () => props.label),
                props.hint === undefined ? null : p({ id: hintId, class: 'm-0 text-ui-xs text-muted' }, () => props.hint ?? '')),
            label([look.box, 'h-12 gap-2 px-3', () => (wrong() ? FIELD_EDGE.wrong : look.right)],
                props.icon === undefined ? null : Icon({ name: props.icon, size: 20, class: 'shrink-0 text-faint' }),
                input({
                    id: props.id,
                    class: FIELD_INPUT,
                    ref: props.ref,
                    type: () => secret && !shown() ? 'password' : (props.type ?? 'text'),
                    name: props.name,
                    autocomplete: props.autocomplete,
                    spellcheck: 'false',
                    autocapitalize: secret ? 'off' : undefined,
                    enterkeyhint: props.enterkeyhint,
                    maxlength: props.maxlength,
                    required: true,
                    placeholder: () => props.placeholder ?? '',
                    value: () => props.value,
                    'aria-invalid': () => wrong() ? 'true' : undefined,
                    'aria-describedby': described,
                    onInput: (event: Event) => props.onInput((event.currentTarget as HTMLInputElement).value),
                    onKeydown: (event: KeyboardEvent) =>
                    {
                        if (event.key === 'Enter' && props.onEnter !== undefined)
                        {
                            event.preventDefault();
                            props.onEnter();
                        }
                    }
                }),
                secret
                    ? button({
                        type: 'button',
                        class: 'flex shrink-0 cursor-pointer items-center text-faint transition-colors hover:text-text',
                        'aria-label': () => locale.t(shown() ? 'common.hidePassword' : 'common.showPassword'),
                        'aria-pressed': () => shown(),
                        'aria-controls': props.id,
                        onClick: () => setShown.set(!shown())
                    },
                    Icon({ get name() { return shown() ? 'hide' as const : 'show' as const; }, size: 20 }))
                    : null),
            Alert({ id: errorId, look: 'line', get show() { return wrong(); }, get text() { return props.error ?? ''; } }));
    });
}
