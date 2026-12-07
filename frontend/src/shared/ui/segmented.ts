// FIX — BaziChe UX fixes, 2026-12-07 (problem 6):
// The row slides sideways by design, but nothing said so: on a narrow dialog
// the last stake options ran off the edge with no hint. Now, when the row
// overflows and the end is not reached yet, a small "more" button appears
// beside the rail and scrolls it toward its end (direction-aware, like
// `slide` below). The button hides once the end is reached. Everything else
// (wheel slide, drag, labels, disabled items) is unchanged.
// Needs locale key `common.more` ("More options" / "گزینه‌های بیشتر").

import { h, For, Show, createSignal, onCleanup, componentScope } from 'azerothjs';
import { useLocale } from '../i18n/locale.store.ts';

import Icon from '../icons/icon.component.ts';
import type { IconName } from '../icons/registry.ts';

export interface SegmentItem {
  id: string;
  label: string;
  icon?: IconName;
  /** Shown but not choosable, for an option that is off for now (playing for Diamonds while it is off). */
  disabled?: boolean;
}

/**
 * Options keep their whole label and the row slides sideways when they do not fit. They used to
 * shrink and truncate, so on a narrow screen a five-way choice such as the leaderboard's range
 * showed clipped words nobody could read. A picked option is scrolled into view.
 */

/**
 * A mouse wheel over a row that runs past its width moves the row sideways, toward its end when
 * rolled down. At either end the wheel is left to the page, so a row never traps the page's scroll.
 * A trackpad's own sideways swipe is the browser's to handle.
 */
function slide(event: WheelEvent) {
  const rail = event.currentTarget as HTMLElement;
  const most = rail.scrollWidth - rail.clientWidth;
  if (most <= 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
    return;
  }

  // In a right-to-left row `scrollLeft` runs from 0 down to -most, and its end is to the left.
  const rtl = getComputedStyle(rail).direction === 'rtl';
  const step = (event.deltaMode === 1 ? 16 : 1) * event.deltaY * (rtl ? -1 : 1);
  const low = rtl ? -most : 0;
  const high = rtl ? 0 : most;
  if ((step < 0 && rail.scrollLeft <= low + 1) || (step > 0 && rail.scrollLeft >= high - 1)) {
    return;
  }

  event.preventDefault();
  rail.scrollBy({ left: step, behavior: 'smooth' });
}

/** How far a mouse moves before a press on the row becomes a drag, so a slightly shaky click still picks. */
const DRAG_FROM = 4;

/**
 * A mouse can drag a row that runs past its width sideways, the way a finger already can. Once the
 * press has moved, the click it ends in is swallowed, so letting go over an option does not pick it.
 */
function draggable(rail: HTMLElement) {
  rail.addEventListener('pointerdown', (down: PointerEvent) => {
    if (down.pointerType !== 'mouse' || down.button !== 0 || rail.scrollWidth <= rail.clientWidth) {
      return;
    }
    const from = rail.scrollLeft;
    let dragged = false;
    const move = (event: PointerEvent) => {
      const dx = event.clientX - down.clientX;
      if (!dragged && Math.abs(dx) < DRAG_FROM) {
        return;
      }
      if (!dragged) {
        dragged = true;
        rail.setPointerCapture(down.pointerId);
        rail.style.scrollBehavior = 'auto';
        rail.style.cursor = 'grabbing';
      }
      // `scrollLeft` is a physical offset in either direction, so pulling the row left shows what lies right of it.
      rail.scrollLeft = from - dx;
    };
    const up = () => {
      rail.removeEventListener('pointermove', move);
      rail.removeEventListener('pointerup', up);
      rail.removeEventListener('pointercancel', up);
      rail.style.scrollBehavior = '';
      rail.style.cursor = '';
      if (dragged) {
        rail.addEventListener('click', (click) => { click.stopPropagation(); click.preventDefault(); }, { capture: true, once: true });
        // A drag that ends outside the row fires no click there, and must not eat the next real one.
        setTimeout(() => rail.dispatchEvent(new Event('click')), 0);
      }
    };
    rail.addEventListener('pointermove', move);
    rail.addEventListener('pointerup', up);
    rail.addEventListener('pointercancel', up);
  });
}

export default function Segmented(props: {
  items: SegmentItem[];
  value: string;
  label: string;
  onChange: (id: string) => void;
  block?: boolean;
  class?: string;
}) {
  return componentScope(() => {
    const locale = useLocale();
    const [more, setMore] = createSignal(false);
    let rail: HTMLElement | null = null;

    const endReached = (node: HTMLElement) => {
      const most = node.scrollWidth - node.clientWidth;
      if (most <= 0) {
        return true;
      }
      const rtl = getComputedStyle(node).direction === 'rtl';
      return rtl ? node.scrollLeft <= -most + 1 : node.scrollLeft >= most - 1;
    };

    const mark = () => {
      if (rail !== null) {
        setMore.set(!endReached(rail));
      }
    };

    const observer = new ResizeObserver(() => mark());
    onCleanup(() => observer.disconnect());

    const watch = (node: HTMLElement) => {
      rail = node;
      draggable(node);
      node.addEventListener('scroll', mark, { passive: true });
      observer.observe(node);
      mark();
    };

    const stepToEnd = () => {
      const node = rail;
      if (node === null) {
        return;
      }
      const rtl = getComputedStyle(node).direction === 'rtl';
      node.scrollBy({ left: (rtl ? -1 : 1) * node.clientWidth * 0.8, behavior: 'smooth' });
    };

    return h('div', { class: 'flex min-w-0 items-center gap-1' },
      h('div', {
        role: 'group',
        class: () => [
          'rail-x inline-flex max-inline-full min-w-0 scroll-smooth items-center gap-0.5 rounded-control border border-line bg-sunk p-0.5 coarse:p-1',
          props.block === true ? '@container flex-1' : '',
          props.class ?? ''
        ].filter(Boolean).join(' '),
        'aria-label': () => props.label,
        onWheel: (event: WheelEvent) => slide(event),
        ref: (element: HTMLElement) => watch(element)
      },
        For({
          get each() { return props.items; },
          key: (item) => item.id,
          children: (item) => h('button',
            {
              type: 'button',
              value: () => item().id,
              disabled: () => item().disabled === true,
              class: () => [
                'flex h-8 shrink-0 grow basis-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.375rem] px-3 text-ui-sm font-semibold transition-colors duration-150 coarse:h-11',
                props.value === item().id
                  ? 'bg-field text-accent shadow-1 ring-1 ring-inset ring-accent/40'
                  : item().disabled === true ? 'text-muted opacity-50' : 'cursor-pointer text-muted hover:text-text'
              ].join(' '),
              'aria-pressed': () => props.value === item().id,
              onClick: (event: MouseEvent) => {
                (event.currentTarget as HTMLElement).scrollIntoView({ inline: 'nearest', block: 'nearest' });
                props.onChange(item().id);
              }
            },
            Show({
              get when() { return item().icon !== undefined; },
              children: () => Icon({
                get name() { return item().icon!; },
                get size() { return 15; },
                get class() { return props.block === true ? 'hidden shrink-0 @xs:block' : 'shrink-0'; }
              })
            }),
            h('span', {}, () => item().label)
          )
        })
      ),
      Show({
        get when() { return more(); },
        children: () => h('button',
          {
            type: 'button',
            class: 'flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-line bg-field text-muted hover:text-text coarse:h-11 coarse:w-11',
            'aria-label': () => locale.t('common.more'),
            onClick: () => stepToEnd()
          },
          Icon({ name: 'forward', get size() { return 15; }, class: 'icon-flip' })
        )
      })
    );
  });
}
