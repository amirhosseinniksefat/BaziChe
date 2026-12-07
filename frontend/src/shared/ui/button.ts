// FIX — BaziChe UX fixes, 2026-12-07 (problems 6 + 7):
// While `loading`, the label used to turn `invisible` and only a small
// 18px spinner was overlaid in the middle, so "Fill with AI" / "Ready" /
// "Start" looked like a blank disabled button for ~12s. Now the label stays
// visible and the spinner sits inline before it. The button is still inert
// (`aria-busy`, clicks swallowed) while loading.
// Only the <button> branch renders a loading state; the <a> / Link branches
// never did, and are unchanged.

import { Link, type Child, type NavigateTarget, createMemo, Show, h, componentScope } from 'azerothjs';

import Icon from '../icons/icon.component.ts';
import type { IconName } from '../icons/registry.ts';
import Spinner from './spinner.ts';
import { BUTTON_SIZE, BUTTON_VARIANT, type ButtonSize, type ButtonVariant } from './variants.ts';

export default function Button(props: {
  children?: Child;
  href?: string;
  download?: string;
  external?: boolean;
  to?: NavigateTarget;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  leading?: IconName;
  block?: boolean;
  disabled?: boolean;
  loading?: boolean;
  pressed?: boolean;
  submit?: boolean;
  autofocus?: boolean;
  label?: string;
  class?: string;
  onClick?: () => void;
}) {
  return componentScope(() => {
    const off = createMemo(() => props.disabled === true);
    const busy = createMemo(() => props.loading === true && !off());
    const inert = createMemo(() => off() || busy());
    const shell = createMemo(() => [
      'relative inline-flex select-none items-center justify-center rounded-control font-semibold',
      'transition duration-150 ease-[var(--ease-ui)] active:scale-[0.985]',
      'disabled:cursor-not-allowed disabled:opacity-50',
      'aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:active:scale-100',
      props.pressed === true ? 'border border-accent/60 bg-accent/15 text-accent' : BUTTON_VARIANT[props.variant ?? 'outline'],
      BUTTON_SIZE[props.size ?? 'md'],
      props.block === true ? 'w-full' : '',
      inert() ? '' : 'cursor-pointer',
      props.class ?? ''
    ].filter(Boolean).join(' '));

    const contentClass = createMemo(() => [
      'inline-flex items-center justify-center gap-[inherit]'
    ].filter(Boolean).join(' '));

    return Show({
      get when() { return props.to !== undefined; },
      fallback: () => Show({
        get when() { return props.href !== undefined; },
        fallback: () => h('button',
          {
            type: () => props.submit === true ? 'submit' : 'button',
            class: () => shell(),
            disabled: () => off(),
            'aria-disabled': () => busy() ? 'true' : undefined,
            'aria-busy': () => props.loading === true,
            'aria-pressed': () => props.pressed,
            'aria-label': () => props.label,
            autofocus: () => props.autofocus === true,
            onClick: (event: PointerEvent) => {
              if (inert()) {
                event.preventDefault();
                return;
              }
              props.onClick?.();
            }
          },
          h('span', { class: () => contentClass() },
            Show({
              get when() { return props.loading === true; },
              children: () => Spinner({ get size() { return 16; }, class: 'shrink-0' })
            }),
            Show({
              get when() { return props.leading; },
              children: (name) => Icon({ get name() { return name(); }, get size() { return 16; } })
            }),
            () => props.children,
            Show({
              get when() { return props.icon; },
              children: (name) => Icon({ get name() { return name(); }, get size() { return 16; }, class: 'icon-flip' })
            })
          )
        ),
        children: () => h('a',
          {
            href: () => props.href,
            download: () => props.download,
            target: () => props.external === true ? '_blank' : undefined,
            rel: () => props.external === true ? 'noopener noreferrer' : undefined,
            class: () => shell(),
            'aria-label': () => props.label
          },
          Show({
            get when() { return props.leading; },
            children: (name) => Icon({ get name() { return name(); }, get size() { return 16; } })
          }),
          () => props.children,
          Show({
            get when() { return props.icon; },
            children: (name) => Icon({ get name() { return name(); }, get size() { return 16; }, class: 'icon-flip' })
          })
        )
      }),
      children: () => Link({
        get to() { return props.to!; },
        get class() { return shell(); },
        get 'aria-label'() { return props.label; },
        onClick: () => props.onClick?.(),
        children: () => [
          Show({
            get when() { return props.leading; },
            children: (name) => Icon({ get name() { return name(); }, get size() { return 16; } })
          }),
          () => props.children,
          Show({
            get when() { return props.icon; },
            children: (name) => Icon({ get name() { return name(); }, get size() { return 16; }, class: 'icon-flip' })
          })
        ]
      })
    });
  });
}
