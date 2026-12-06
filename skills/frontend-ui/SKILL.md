---
name: frontend-ui
description: Use when adding or changing anything the user sees in frontend/src: a page, a component, a class, a colour, a size, a motion or a layout. Styling is done with Tailwind classes in the .ts component, never in a .css file, and a piece more than one feature could use lives in shared/ui.
---

# Changing the UI

The app is `frontend/`: AzerothJS components written as plain TypeScript, styled with Tailwind CSS v4
(`@tailwindcss/vite`). Every look is a class on the element in the component's `.ts` file. A new `.css`
file, or a new rule in one, is the last resort, and there are only three places for that (below).
Which values to write (the spacing steps, padding, margins, heights, radii and type sizes) is
`frontend-design`.

## What a component is

A component is one of two kinds, and which one decides how it is written. A `shared/ui` piece builds
elements, with the tags from `tags.ts`:

```ts
// shared/ui/note.ts
import { componentScope } from 'azerothjs';

import Icon from '../icons/icon.component.ts';
import { p, span } from './tags.ts';

/** Why it exists, not what it renders. */
export default function Note(props: { text: string; warn?: boolean })
{
    return componentScope(() =>
        p(['flex items-center gap-2 rounded-tile border px-3 py-2 text-ui-sm', () => (props.warn === true ? 'border-danger/40 text-danger' : 'border-line text-muted')],
            Icon({ name: 'info', size: 16 }),
            span(null, () => props.text)));
}
```

A feature's page or component composes those pieces and builds nothing itself: no element and no
class.

```ts
// features/games/pages/seat.page.ts
import { componentScope, createSignal, Show } from 'azerothjs';

import Action from '../../../shared/ui/action.ts';
import Note from '../../../shared/ui/note.ts';
import Stack from '../../../shared/ui/stack.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';

export default function SeatPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const [taken, setTaken] = createSignal(false);

        return Stack({
            gap: 3,
            children: [
                Note({ get text() { return locale.t('seat.taken'); }, get warn() { return taken(); } }),
                Show({
                    get when() { return taken(); },
                    children: () => Action({ look: 'ghost', onClick: () => setTaken.set(false), children: () => locale.t('seat.leave') })
                })
            ]
        });
    });
}
```

- One default export per component file, named in PascalCase, its body wrapped in `componentScope`. A
  feature's is `<name>.component.ts`; a `shared/ui` piece is plain `<name>.ts` (`button.ts`, `text-field.ts`),
  since everything in that folder is one.
- A prop or child that reads a signal is a function: `() => props.text`, a class part `() => ...`. The
  build refuses a class that reads a signal unwrapped (`tools/budgets.mjs`).
- Components are called, not written as tags: `Button({ variant: 'primary', onClick, children: () => 'Go' })`.
  A prop that must stay reactive is a getter: `get value() { return name(); }`.
- `Show`, `For`, `Switch`/`Match` and `Dynamic` come from `azerothjs`. `For` and `Show` hand `children`
  an accessor: call it (`one()`), don't read it as a value.
- Props whose fields are all optional default to `= {}`, so a caller writes `QuietNote()`.
- A file not yet moved to the UI layer (below) still builds with `h(tag, props, ...children)`; that is
  the old way, not a model for new code.
- The house style holds here too: 4 spaces, single quotes, Allman braces, `.ts` on relative imports.
- Run `npm run check --workspace frontend` (tsc) after a change; there is no other compile step.

## The UI layer: only `shared/ui` builds HTML

`shared/ui` is the one layer that makes elements. A feature's components and pages compose its pieces
(`Screen`, `Card`, `Stack`, `TextField`, `Action`, `Alert`, `Img`, `PicturePicker`, `PictureChoices`,
`Button`, `Panel`, ...) and never write an element, `h()` or a class of their own. When a page needs
something `shared/ui` doesn't have, add the piece there, knowing nothing of the feature, and use it.

The app moves over a file at a time. A file that has moved is listed in `COMPOSED` in
`frontend/tests/ui-layer.spec.ts`, which fails if it imports `h`, calls `h()`, imports `tags.ts` or
writes `class:`; `features/account/pages/onboarding.page.ts` is the first. A file not yet moved may still
use `h()`; move it when you are changing it anyway, and add it to the list.

### What a composed file may use

- `azerothjs` itself, apart from `h`: signals, memos, `onMount`, `useHead`, `useNavigate`, `useQuery`,
  and `Show`, `For` and `Switch`/`Match` for what appears when.
- Stores, services and `lib/` code, as any file of its feature may.
- Calls to `shared/ui` pieces and to other components, a feature's own included. The spec reads only
  the file's own text, so calling a component that has not moved yet is allowed.
- A component imported on demand: `import()` it the first time it is needed, keep it in a plain `let`
  with a flag that says it has arrived, and render it in a `Show` (the onboarding's wallet dialog).
  Not in a signal, because a setter treats a bare function as an updater and calls it.

What fails `ui-layer.spec.ts`:

- Importing `h`, even for one element, or importing `tags.ts`.
- Any `class:`, also one handed to a piece (`Icon({ name, class: 'text-faint' })`). The spec does not
  tell a prop from an element. A look the page needs is a key on the piece (`look`, `size`, `tone`):
  add the key and its classes in `shared/ui`, then pass the key.

An element's attributes follow the same road, though the spec does not check them: `id`, `name`,
`autocomplete` and the like are props of the piece, which puts them on its element
(`TextField({ id: 'ob-name', autocomplete: 'nickname' })`).

### Inside `shared/ui`: `tags.ts`

A UI piece builds its elements with the tags, not `h()`. Each one is `h()` with its name filled in, and
its first argument is the element's class or its props, never a child. Nothing outside `shared/ui` may
import them (`ui-layer.spec.ts`).

```ts
import { cx, div, h2, span } from './tags.ts';

div('flex gap-2', title, body)                       // h('div', { class: 'flex gap-2' }, title, body)
div(['rounded-tile px-3', warn && 'text-danger'])     // falsy parts dropped, joined once
div(['p-2', () => open() && 'ring'], body)            // a part that reads a signal stays live
button({ type: 'button', class: 'btn', onClick }, 'Go')  // props, as h() takes them
span(null, () => props.text)                          // no class: null first, then children
const marquee = tag('marquee')                        // a tag the file does not name
```

- A class list in an array replaces `[...].join(' ')` and `.filter(Boolean).join(' ')`, in the head or in
  `class:`. `cx(...)` is the same join for a place that wants the string.
- A class that reads a signal is a function, in the head as anywhere: `div(() => (open() ? 'a' : 'b'))`.
  `div(open() ? 'a' : 'b')` is written once and never again; `tests/tags.spec.ts` refuses it.
- A piece's props follow the house rule: a reactive one is a getter at the call
  (`get value() { return name(); }`), read inside a `() =>`; a size or a look is a key of a fixed map
  (`size: 'md'`, `look: 'primary'`), never a class handed in.

## Styling: Tailwind first

1. **A class on the element.** Spacing, layout, colour, type, borders, shadows, states, motion: all of it
   is utilities in the component. The project's own scales come first:
   - colours: `bg-void`, `bg-sunk`, `bg-field`, `bg-raised`, `text-text`, `text-muted`, `text-faint`, `accent`,
     `live`, `gold`, `win`, `danger`, ... (`shared/styles/tokens.css`, both themes)
   - type: `text-ui-2xs` through `text-ui-4xl`, plus the `title` and `label` utilities
   - radii and motion: `rounded-control`, `rounded-tile`, `rounded-panel`, `rounded-hero`, `rounded-sheet`,
     `ease-ui`, `ease-pop`, `ease-reveal`, `duration-(--duration-ui)`
   - shadows: `shadow-1`, `shadow-2`, `shadow-3`, and `shadow-glow-accent`, `-live` and `-gold`. They are
     tinted with `--shadow-ink`, so they look right in both themes.
   - variants: `coarse:`, `fine:`, `phone:`, `rail:`, `sidebar:`, `sideways:`, `slim:` (`shared/styles/base.css`)
2. **An arbitrary value** when no scale fits: `max-w-[23rem]`,
   `shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_25%,transparent)]`,
   `bg-[linear-gradient(180deg,var(--accent)_0%,var(--accent-fill)_100%)]`, `bg-(--scrim)`,
   `[transform:translate(-50%,-30%)_rotate(-12deg)]`, `[@media(min-height:46rem)]:pt-0`,
   `[&_.text-accent]:text-text`. Underscores stand for spaces. A colour inside one is a token
   (`var(--accent)`, `color-mix(...)`), so it follows the theme. A raw hex is only for art that keeps its
   colours in both themes, such as a game piece or a medal's metal (`shared/ui/variants.ts`).
3. **State without CSS:** `group`/`group-hover:`, `peer`/`peer-checked:`, `focus-visible:`, `focus-within:`,
   `aria-busy:`, `data-refused:` (true while the attribute is present), `disabled:`, `motion-safe:`,
   `placeholder:`, `rtl:`. Name the group when groups nest: `group/start` and `group-aria-busy/start:invisible`.

Tailwind's own scales stay unused wherever the project has one, because they ignore the theme and step
off the project's grid:

| Not | But |
|---|---|
| `text-xs` … `text-9xl`, `text-base` | `text-ui-2xs` … `text-ui-4xl`; anything you type in is `text-ui-input` |
| `rounded-sm` … `rounded-3xl`, `rounded-[1rem]` | `rounded-control`, `-tile`, `-panel`, `-hero`, `-sheet` (`frontend-design` says which) |
| `rounded-[999px]`, `rounded-[9999px]` | `rounded-full` |
| `shadow-sm` … `shadow-2xl` | `shadow-1`, `shadow-2`, `shadow-3` |

When none fits, the value is new: add a token in `shared/styles/tokens.css` if more than one component
will use it, or write the arbitrary value once if only one will.

Rules that keep Tailwind's scanner working:

- Every class is written out whole in the source. `` `bg-${ tone }` `` produces nothing; keep a
  `Record<Tone, string>` of full class strings instead (`shared/ui/variants.ts` is the model).
- A long list of classes is an array joined with `' '`, one concern a line, not one 300-character string.
- A long arbitrary value used once (a background of many gradients) can be a module constant
  (`const SKY = 'bg-[...]'`), as long as the whole class is in it.
- `rounded-full` is a pill on a box that isn't square. For an ellipse use `rounded-[50%]`.

## When it has to be CSS

Only these, and only when the rule above cannot express it:

| What | Where |
|---|---|
| A colour, size, easing or animation the whole app can use | `@theme` in `shared/styles/tokens.css`: `--color-*`, `--text-*`, `--ease-*`, `--animate-*` with its `@keyframes` beside it. Each becomes a utility (`bg-night`, `animate-arrive`). |
| A pattern reused across many components that a utility list can't carry (a mask, a scroll timeline) | `@utility` or `@custom-variant` in `shared/styles/base.css` |
| Anything else | not a new file, not a new rule. `shared/styles/app.css` is the old stylesheet, waiting to be emptied |

`shared/styles/app.css` only shrinks. When you change a component that still has rules there, move them onto the
element as utilities and delete the rules, then check the selector is not used anywhere else
(`grep -rn "the-class" frontend/src frontend/tests`). Don't add an `import './x.css'` to a component, and
don't add `@import` lines to `shared/styles/styles.css`.

## Where a component lives

Which folder any file goes in, and what may import what, is `frontend-structure`. For the UI:

| Folder | Holds |
|---|---|
| `shared/ui/` | The building blocks: no store, no API, no feature words. `Button`, `Panel`, `Tabs`, `Segmented`, `Field`, `Input`, `Tooltip`, `ConfirmSheet`, `PageHeader`, `When`, ... `variants.ts`, the shared class maps, and `tags.ts`, the elements (`div`, `span`, ...) and `cx`. |
| `features/<name>/components/` | Pieces of one feature (`chat`, `games`, `shop`, ...). They may use `shared/ui/`; `shared/ui/` never imports them. |
| `features/<name>/pages/` | One file per route. Composes components; holds as little markup of its own as it can. |
| `shared/icons/` | `Icon` and the registry. |

Before writing a new piece, look in `shared/ui/` for one that does it: reach for `Button`, `IconButton`,
`Panel`, `Chip`, `Badge`, `Field`, `EmptyState` and `Tabs` rather than styling a raw element to look like them.

A component belongs in `ui/` when it is used, or plainly could be used, by two or more features, and it
knows nothing about any one of them: it takes text and callbacks as props and reads no feature store.

**Anything drawn in two places or more is one piece, never two copies.** That holds inside one feature
as well: two pages that show the same card, row or list use one component, so a change made to it (a
close button, a new state) reaches both. The look goes in `shared/ui/` (`person-card.ts` is the card
for people to meet); what fills it from the stores stays in the feature as a thin component that
composes it (`user-card.component.ts`), and a list both pages show is one feature component with a
prop for how it is laid out (`suggestions.component.ts`, a row on Chats and a grid on Discover).
Behaviour two places share, such as how an item leaves a list, goes in `shared/lib/` (`leave.ts`).
Before writing a card, a row or a list, look for the one already drawn somewhere else and reuse it;
when you find a second copy, merge the two before changing either.

When you find one under a feature folder:

1. `git mv` it into `shared/ui/`, keeping its file name.
2. Rewrite every relative import of it in `frontend/src` and `frontend/tests`, and its own imports.
3. Strip the feature out of it: copy it receives as a prop, not a locale key it chose itself.
4. Run `npm run check --workspace frontend`, then `npx vitest run` in `frontend/`.

## Checking a change

- `npm run check --workspace frontend`: types.
- `npx vitest run` in `frontend/`: specs (happy-dom).
- `npm run build` at the root: the client and `tools/budgets.mjs`, which fails on
  oversized chunks and on unwrapped class binds.
- Look at it: with the dev server running, open the page at a phone width (390px) and a desktop width, in
  both themes, in a right-to-left language (`fa`), and with reduced motion. Logical utilities
  (`ps-`, `pe-`, `start-`, `end-`) keep it right in right-to-left; `left`/`right` only where the side is
  physical, like a planet at an edge.
