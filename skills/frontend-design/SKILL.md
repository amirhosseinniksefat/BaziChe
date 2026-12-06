---
name: frontend-design
description: Use whenever anything the user sees in frontend/src is added or changed, a page, a component, a sheet, a row or a button: which shared/ui piece, colour token and button look and size each job takes, the 4px grid, the spacing step for gap, padding and margin, control heights and touch targets, radii, shadows, motion, the type sizes, and the checks a screen passes before it is done.
---

# The design rules: pieces, colour, buttons, space, size, radius, type

`frontend-ui` says how a look is written (Tailwind classes in the component). This skill says which
values to write. Every rule here is what the building blocks in `frontend/src/shared/ui/` already do,
so a new piece that follows it sits beside them without looking different. When a block in
`shared/ui/` does the job (`Button`, `Panel`, `Field`, `PageHeader`, `SectionHeading`, `EmptyState`,
`ConfirmSheet`), use it: its spacing is already right.

Every piece in `shared/ui/`, what it is for and the keys it takes, is in
[references/pieces.md](references/pieces.md). Read it before building anything a piece might already do.

## Which piece for which job

| The job | The piece |
|---|---|
| A routed page | `Page` with `PageHeader`; a form or prose is `width: 'narrow'` |
| A section of a page | `SectionHeading` over a `Panel` or a list |
| A card, a notice, a settings block | `Panel` (`tone`, `pad`, `stack`) |
| Something pressed that has words | `Button` |
| An action that is only an icon | `IconButton`, always with `label` |
| A filter that toggles | `Chip`, or `FilterBar` for a row of them |
| Two to four views of one list | `Segmented` |
| The sections of a page | `Tabs` |
| A labelled control | `Field` around `Input`, `Select`, `TextArea`; `Switch` and `Slider` carry their own label |
| A count or a status word | `Badge` |
| A person | `Avatar`, `AvatarGroup` for several |
| A time | `When` |
| Nothing to show yet | `Skeleton` when the shape is known, else `Spinner` |
| Nothing at all | `EmptyState`, with the action that fills it |
| A part that failed to load | `ErrorState` with `onRetry` |
| A form, picker or details over the page | `useOverlay().open(..., { kind: 'auto' })` with `SheetHeader` |
| "Are you sure?" | `ConfirmSheet`, `destructive` when it deletes |

The onboarding and any other full screen outside the shell is built from the screen pieces (`Screen`,
`Card`, `Action`, `TextField`, `Alert`, `Modal`), drawn in the app's tokens with Tailwind like the rest.
Those and the app pieces are never mixed on one screen. How a page is ordered, spaced and finished,
measured off the onboarding, is `frontend-page-standard`.

## Colour

Every colour is a token from `shared/styles/tokens.css`, which has a value for the dark theme and one
for the light. A raw hex or `white`/`black` is only for art that keeps its colours in both themes (a
game piece, a medal's metal).

**Surfaces**, from the back of the page forward:

| Token | For |
|---|---|
| `bg-void` | The page itself, behind everything |
| `bg-sunk` | A well cut into a surface: an input, a track, a chat's background |
| `bg-field` | A surface on the page: `Panel`, a card, a row |
| `bg-raised` | A surface on a surface, and hover on a row: a secondary button, a neutral chip or badge |
| `bg-lifted` | What floats over everything: a popover, a menu, a select's list |
| `bg-(--scrim)` | The dimmed page behind an overlay |

In dark, each step is lighter than the last. In light, `field` is the whitest and `raised` is a pale
blue tint, so `raised` reads as tinted rather than higher. Use the token for its job, not for its
lightness.

**Text:** `text-text` for what is read, `text-muted` for what is secondary (a lead, a row's second
line, a ghost button), `text-faint` for the least (a hint, a timestamp, a placeholder, an empty icon).
All three pass contrast on every surface, so pick by importance, not by looks.

**Lines:** `border-line` for dividers and the edge of a panel or field. `border-line-strong` for a
hover edge, an outline button, and any edge that is the only sign a control is there.

**The accent** is the brand blue and means "this is the way" or "this is chosen":

- `bg-accent-fill text-accent-ink` (through `action-primary`) for the one primary action;
- `text-accent` for a link, a selected item, a current tab, a focus ring;
- `bg-accent/15 text-accent` for a selected chip or a pressed toggle.

**Status tones.** Each has a meaning; use the tone for its meaning and never for decoration.

| Tone | Means | Seen on |
|---|---|---|
| `live` | Online, live now, connected, available | presence dots, a call in progress, "join" (`Button` `live`) |
| `win` | A win, a good result | a match won, a positive record |
| `gold` | Money and coins, a warning, a draw, staff, "coming soon", a legendary item | balances, the warning toast, the admin's marks |
| `danger` | An error, a loss, something that deletes | errors, `destructive` buttons, an unread count |
| `madder` | A stake: what is wagered on a game | stake badges in lobbies and match rows |
| `epic` | The epic tier, and system accounts | shop tiers (common `neutral`, rare `accent`, epic `epic`, legendary `gold`) |
| `neutral` | Nothing in particular | a plain count, a quiet tag |

A tone comes in strengths, from `shared/ui/variants.ts`; take the map instead of writing the classes:

| Map | Classes | For |
|---|---|---|
| `TONE_FILL` | `bg-<tone> text-bright-ink` | A solid badge; the strongest, use sparingly |
| `TONE_SOFT` | `bg-<tone>/15 text-<tone>` | The usual tinted badge, chip or icon tile |
| `TONE_OUTLINE` | `border border-<tone>/50 text-<tone>` | A tag that must stay quiet |
| `TONE_PILL` | `border-<tone>/30 bg-<tone>/12` | A status pill on a row |
| `TONE_DOT` | `bg-<tone>` | A dot |

Tint steps for a tone or the accent, and nothing between: `/5` a panel's wash, `/10` a hover over a
tinted thing, `/12` a pill, `/15` soft, `/25` hover over soft, `/30` a pill's edge, `/40` a tinted
panel's edge, `/50` an outline's edge, `/60` a selected edge.

## Buttons

`Button` for words, `IconButton` for an icon alone. The look is `variant`, the height is `size`.

| `variant` | For | Rule |
|---|---|---|
| `primary` | The one action the screen or sheet exists for: Save, Play, Send | At most one per screen, sheet or dialog |
| `outline` [Button's default] | A real action beside the primary, or the main one where nothing leads | The usual second button |
| `secondary` | A filled but quiet action: in a toolbar, on a card | When `outline` would be too light on its surface |
| `ghost` [IconButton's default] | Cancel, Back, toolbar actions, icon buttons | The most used look |
| `bare` | Words that act, inline in text, no box | Rare |
| `destructive` | The confirm of a delete, a leave, a ban | Inside `ConfirmSheet`, after asking |
| `destructive-ghost` | The way to start a destructive action: "Delete chat" in a menu or at the end of a sheet | Leads to a `ConfirmSheet` |
| `live` | Join or accept something live (a call) | Only for live things |

| `size` | Height | For |
|---|---|---|
| `xs` | 32px, its reach widened under a finger | Inside a row or a dense list |
| `sm` | 32px, 44px under a finger | A toolbar, a card's actions, a header |
| `md` [default] | 40px, 44px under a finger | Forms, sheets, most buttons |
| `lg` | 48px | The primary action of a sheet or a screen, usually `block` |

- A pair of buttons is laid out as `ConfirmSheet` does it: `flex flex-col gap-2 sm:flex-row-reverse`,
  both `block`, primary first in the code. On a phone they stack with the primary on top; wider, the
  primary sits at the end of the row.
- A button's words are a verb for what happens: "Save changes", "Leave game". The toast that follows
  uses the same verb ("Saved").
- `loading` keeps the button's width and disables it while the action runs; don't swap the words for
  "Saving…".
- An icon before the words is `leading`; an icon alone is an `IconButton` with `label`, which also
  becomes its tooltip.

## Elevation and layers

| Shadow | For |
|---|---|
| none | Everything that sits on the page: panels, rows, cards. The border does the work |
| `shadow-1` | A small part raised off its track: a segment's thumb, a switch's knob, a slider's thumb, a day divider |
| `shadow-2` | What floats over the page while it is used: the bottom nav, the composer, a tooltip, a select's list, a pinned bar |
| `shadow-3` | Overlays: a sheet, a modal, a toast, the drawer, a call card |
| `shadow-glow-accent`, `-live`, `-gold` | One highlighted item (`Panel` `glow`), never a list of them |

Layers come from tokens in this order, nav lowest: `--z-nav`, `--z-topbar`, `--z-banner`,
`--z-overlay`, `--z-anchor`, `--z-toast`. Write `z-(--z-overlay)`, never a number.

## Motion

- A control answering a press or hover: `transition duration-150 ease-[var(--ease-ui)]`, and
  `active:scale-[0.985]` on something pressed (what `Button` does).
- Something that appears or opens: `ease-reveal` with `duration-(--duration-sheet)` for a sheet,
  `duration-(--duration-page)` for a page, `animate-toast-in` for a toast, `animate-arrive` for one
  thing arriving.
- `ease-pop` (it overshoots) for a small mark that lands: the check on a chosen picture
  (`PictureChoices`). Not for anything a reader waits on.
- Live states: `animate-pulse-live` for something live now, `animate-shimmer` for a skeleton.
- Motion runs only when it shows what changed. Wrap anything that moves on its own in `motion-safe:`,
  so reduced motion turns it off.

## States

| State | How it looks |
|---|---|
| Hover | The edge to `border-line-strong`, or the surface to `bg-raised`; text to `text-text` |
| Focus | The global `:focus-visible` ring: 2px `accent`, 3px out. Don't remove it or draw another |
| Pressed or selected | `border-accent/60 bg-accent/15 text-accent` (`pressed`, `selected`, `current`) |
| Disabled | `opacity-50 cursor-not-allowed`, through `disabled`; don't hide a control a reader could expect |
| Busy | The piece's own `loading` or `busy` |
| Invalid | The control's `invalid` or `error`, red edge and the reason under it, in `Field` |

## The grid

- Tailwind's spacing unit is `0.25rem`, 4px. Every space, padding, margin and size is a step of it.
- The steps in use, smallest to largest: `0.5` (2px), `1` (4), `1.5` (6), `2` (8), `2.5` (10),
  `3` (12), `4` (16), `5` (20), `6` (24), `8` (32), `10` (40), `12` (48), `16` (64).
- The half steps `0.5`, `1.5` and `2.5` are for the inside of small things: a chip, a badge, the gap
  between an icon and its label. Between blocks, use whole steps.
- Don't use steps outside that list (`3.5`, `5.5`, `7`, `9`, `11` as spacing) or an arbitrary length
  (`p-[13px]`, `mt-[0.6rem]`). The one exception is a screen drawn by the designer and rebuilt from
  their art, like `features/account/pages/onboarding.page.ts`: there a value measured off the drawing
  is fine, with a comment saying what it was measured from.

## Spacing by job

The space inside a group is always smaller than the space around it. That is what makes the
grouping readable without any lines.

| Job | Step | Where the code does it |
|---|---|---|
| Icon and label inside a control | `gap-1.5` (sm), `gap-2` (md), `gap-2.5` (lg) | `BUTTON_SIZE` in `shared/ui/variants.ts` |
| Items in one line: meta, chips, small actions | `gap-1` to `gap-2` | `SectionHeading` actions use `gap-1` |
| Label, input, hint and error of one field | `gap-1.5` | `shared/ui/field.ts` |
| Rows of a list, cards in a grid | `gap-2` or `gap-3` | the two most used gaps in the app |
| Blocks inside a panel | `gap-3` (dense) or `gap-4` | `PANEL_STACK` (`stack: 'sm' \| 'md'`) |
| Title and lead text | `mt-1.5` or `mt-2` | `EmptyState`, `SheetHeader` |
| Heading and the section under it | `mb-3` | `SectionHeading` |
| Header and the page under it, sections of a page | `gap-6` / `pb-6` | `PageHeader` |
| Blocks of a sheet or a dialog | `gap-5` inside `p-5` | `ConfirmSheet` |

## Padding

- **A surface: use `Panel` and pick its `pad`, don't write `p-*` on it.** `pad: 'sm'` is `p-3`
  (dense rows, small tiles), `'md'` is `p-4` (the default), `'lg'` is `p-6` (a hero, a feature
  block). See `PANEL_PAD`.
- A panel's padding is never smaller than the gap between its children: a `p-3` panel takes
  `gap-3` or less inside it, never `gap-4`.
- **Controls:** horizontal padding comes with the height. `h-8` takes `px-3`, `h-10` takes `px-4`,
  `h-12` takes `px-6`. A chip or tag takes `px-2.5` (`COPY_CHIP`), a badge `px-1` or `px-1.5`
  (`BADGE_SIZE`). An input is `h-12 px-3` (`shared/ui/input.ts`).
- **A page doesn't pad itself.** `Page` (`shared/ui/page.ts`) sets `--page-pad` to `1rem`,
  `1.5rem` from `sm` and `2rem` from `lg`, and pads the column with it (plus `pb-8`). Inside a page,
  don't add an outer `px-*`. To let a rail run to the screen's edge use `bleed` (pulls out by the
  page padding) with `bleed-pad` (pads it back in), from `shared/styles/base.css`.
- **A full screen outside the shell** (the onboarding) handles the notch and the home bar
  itself: `safe-t` / `safe-b`, or `pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]` when it needs
  room on top of the inset.
- Empty and error states: `px-6 py-10`, centred (`EmptyState`).

## Margin

- **Space between siblings is the parent's `gap`**, not margins on the children. A `flex flex-col
  gap-*` (or `grid gap-*`) is the default for any stack.
- A margin is for one child that sits apart from the rhythm: the lead under a title (`mt-1.5`), the
  action under an empty state (`mt-5`). Put it on top (`mt-*`) of the later element. Don't give one
  sibling `mb-*` and the next `mt-*`: two margins on one gap can't be read from either element.
- Sideways, only logical sides: `ms-*` / `me-*`, `ps-*` / `pe-*`, `start-*` / `end-*`. `ml` / `mr`
  / `pl` / `pr` break in right-to-left (`fa`, `ar`); keep them for what is physically on one side.
- `m-0` is a reset for the browser's own margins on `p`, `fieldset`, `h1`-`h6` and `figure`. Write
  it whenever such an element sits in a `gap` stack.
- A negative margin is used for two things only: pulling a link's hit area back so its text lines
  up with the edge (`-me-2` in `SectionHeading`), and `bleed`.

## Sizes and touch

- Control heights: `h-8` (`xs`, `sm`), `h-10` (`md`), `h-12` (`lg`), the `ButtonSize` in
  `shared/ui/variants.ts`. Icon buttons are square at the same heights (`ICON_BUTTON_SIZE`).
- Under a finger (`coarse:`) anything that can be pressed reaches at least 44px (`h-11`): either it
  grows (`coarse:h-11`) or, when the row must keep its height, an invisible `before:` widens its
  reach (`coarse:before:absolute coarse:before:-inset-y-3`, see `ROW_LINK` and `COPY_CHIP`).
- A tappable row is `min-h-11`. A row with an avatar or an icon and two lines is
  `flex min-h-14 items-center gap-3 px-3 py-2` (`app/shell/sidebar.component.ts`,
  `features/account/components/connect-dialog.component.ts`).
- Avatars come from `AVATAR_SIZE` (`h-6` to `h-24`), badges from `BADGE_SIZE`; don't size them by
  hand.
- Width caps: a form or prose is `Page` with `width: 'narrow'` (`max-w-[44rem]`); a paragraph is
  capped at `max-w-[40rem]` (`PageHeader` lead) or `max-w-[34ch]` when centred (`EmptyState`).
- Inside a fixed-ratio piece (the onboarding column, a game table) size in container units
  (`@container` on the box, `size-[47.5cqw]` inside) so the parts keep their proportions on any phone.

## Radii

| Radius | Value | For |
|---|---|---|
| `rounded-control` | 8px | buttons, icon buttons, inputs, chips, segmented controls |
| `rounded-tile` | 10px | a tile or row inside a panel, popovers |
| `rounded-panel` | 14px | `Panel`, cards |
| `rounded-hero` | 16px | a hero surface |
| `rounded-sheet` | 18px | the top corners of a sheet, a modal |
| `rounded-full` | | avatars, dots, pills, round icon buttons |

- **Nested corners:** an inner radius is the outer radius minus the padding between them, so the
  two curves run parallel. `Segmented` is the model: a `rounded-control` (8px) track with `p-0.5`
  (2px) holds segments of `rounded-[0.375rem]` (6px).
- An arbitrary radius is only for a shape that none of these name, or one measured from art.

## Type

- Sizes are the `text-ui-*` scale in `shared/styles/tokens.css`. Body text is `text-ui-base` (14px),
  secondary `text-ui-sm`, captions and hints `text-ui-xs`. `text-ui-2xs` is for badges only.
- Anything you can type in is `text-ui-input` (16px): smaller and iOS zooms the page on focus.
- Headings carry the `title` utility: `text-ui-3xl` for a page (`PageHeader`), `text-ui-xl` for a
  sheet or dialog (`SheetHeader`, `ConfirmSheet`), `text-ui-lg font-semibold` for a section
  (`SectionHeading`). Labels carry `label` or `font-semibold`.
- Numbers that change in place (scores, balances, timers) carry `tally`, so they keep their width
  and read left to right in every language.

## Alignment

- One row lines up on one axis: `items-center` for controls, `items-baseline` for text of different
  sizes (a label with a hint beside it).
- Text and the edges of controls line up on the same left edge (the start edge in right-to-left).
  When a control has inner padding, its text, not its box, lines up with the text above it.
- Something that can grow (a name, a title) gets `min-w-0` and `truncate`, or `flex-wrap` on its
  row, so it never pushes a control off the screen.

## Before it is done

1. Every piece is the `shared/ui` one for the job, every colour a token used for its meaning, at most
   one primary button in view.
2. Every spacing class is on the grid and its step fits the job in the table above.
3. Siblings are spaced by the parent's `gap`; no `mb` meets an `mt`.
4. Nothing pressable is under 44px with `coarse:`.
5. Look at it with the dev server: 390px wide and desktop, dark and light, `fa` (right-to-left),
   and a long name in every text slot.
6. `npm run check --workspace frontend`.
