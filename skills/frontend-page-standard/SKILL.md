---
name: frontend-page-standard
description: Use when building a page in frontend/src, reworking one, or judging whether one is finished: the standard the onboarding page (/) sets, the shape of the file, the column and its rhythm, the one primary action, how the page says what is wrong, and the screenshots that prove it.
---

# The page standard: build every page the way the onboarding is built

`frontend/src/features/account/pages/onboarding.page.ts` (served at `/`) is the **model page**. Every
other page meets the same standard. This skill is that standard, measured off the model; the values
behind it (tokens, steps, sizes) are in `frontend-design`, and how a look is written is `frontend-ui`.
Read the model page before you start: it is short, and every rule below points at a line of it.

## 1. The file

- **Composed, never drawn.** The page is built only from `shared/ui` pieces: no `h()`, no tag from
  `tags.ts`, no `class:`. When a piece is missing, add it to `shared/ui` (knowing nothing of the
  feature), then use it.
- **A doc comment that says why.** Above the component: who lands here, what each action does, and
  any state the page must keep (the model says why it never signs in by itself).
- **A title.** `useHead({ title: () => \`${ locale.t('<page>.title') } · ${ locale.t('brand.name') }\` })`,
  plus the page's one hidden `h1` (`Screen`'s `title`, or `PageHeader`).
- **Every word from the catalogue.** Each string is `locale.t(...)`, and each new key is in all ten
  locales under `frontend/src/locales/`.
- **Reactive props as getters** (`get busy() { return busy(); }`), constant ones as plain values.
- **Heavy parts on demand.** A dialog or panel only some readers open is `import()`ed the first time
  it is needed, held in a plain `let` with a loaded flag, and shown in a `Show` (the model's wallet dialog).

## 2. The column and its rhythm

One centred column, never wider than `max-w-md` (448px), padded `px-4` on a phone. Down it, from top
to bottom, the model's order:

1. the brand or the page's art (`Img`, size written down);
2. a note, when there is news for the reader (`Alert` `note`);
3. the card, holding the work: what is chosen or shown, then what is typed, then the actions, then
   the failure (`Alert` `box`) last.

The gaps are the model's, and only these:

| Between | Gap | In the model |
|---|---|---|
| The column's blocks (art, note, card) | `gap-6` (24px) | `Screen` |
| The card's blocks, inside `p-6` | `gap-6` | `Card` |
| A control and the message about it | `gap-3` | `Stack` `gap: 3` (the faces and their alert) |
| The primary action and the one under it | `gap-2` | `Stack` `gap: 2` |
| A label, its field and its error | `gap-1.5` | `TextField` |

The space inside a group is always smaller than the space around it, so the groups read without lines.

**Which pieces.** A full screen outside the app's frame uses the screen pieces, as the model does:
`Screen`, `Card`, `Stack`, `TextField`, `PhraseField`, `Action`, `Alert`, `Img`, `PicturePicker`,
`PictureChoices`, `Modal`, `LinkCard`, with `LanguageSwitch` `iconOnly` in `Screen`'s `corner`. A page
inside the shell keeps the same order, gaps and rules, with the app's pieces: `Page` for the column, a
`Panel` with `pad: 'lg'` for the card, `Button` for `Action`. The two sets never meet on one page
(`frontend-design/references/pieces.md`).

## 3. Actions

- **One primary, first.** The action the page exists for is `look: 'primary'`, `size: 'lg'`, `block`,
  with `aura` when the whole screen leads to it. It is the card's submit (`Card` `onSubmit`, `submit:
  true`), so Enter in a field sends it too.
- **The second action under it**, `look: 'ghost'`, `size: 'lg'`, `block`. No third button in the
  pair; anything further is a link or lives in a dialog.
- **Words are verbs** for what happens ("Start playing"), in the reader's own voice for a way out
  ("I already have an account").
- **Busy holds still.** While the primary works, its `busy` shows the spinner in place of the words,
  and every other control on the page is `disabled` by the same signal, so nothing races it.

## 4. Saying what is wrong

- **Not before the first try.** A field is judged only after the primary was pressed (the model's
  `tried`); then the error follows what is typed. On a refusal the caret goes back to the field.
- **Where the reader is looking.** A field's error is its `error` (red edge, a line under it). A
  choice's error is an `Alert` `line` under the choice, `center`ed under a centred row. A failure of
  the whole page is an `Alert` `box` at the end of the card. News that is not a failure is an
  `Alert` `note` above the card.
- **What was chosen stays.** A refused upload leaves the earlier choice in place and says why; a
  failed submit keeps everything typed.
- **Fields help the keyboard:** `maxlength` from a named constant, `autocomplete`, `enterkeyhint`,
  `name`, and a label with a short hint beside it. A placeholder is an example, never the label.

## 5. Pictures

Every picture is a file in `frontend/public` (`.svg`, `.png`, `.jpg`, `.webp`) drawn through `Img` or
a piece that takes `src`, with its `width` and `height` written down; every icon is lucide through
`Icon`. No picture or icon is drawn in code.

## 6. Done

The page is done when every line below holds, checked, not assumed:

1. Each rule in sections 1 to 5 holds; the one primary is the only one in view.
2. `npm run check --workspace frontend`, and a read of the page's file: no `h()`, no `tags.ts`, no `class:`,
   no import upward (nothing checks these for you).
3. Screenshots, looked at: 390×844 and 360×640 (a small phone, the column scrolls instead of
   squeezing), 1440×900, Persian (`fa`, right to left: labels, fields and rows start on the right),
   the error state (press the primary with the field empty), and every capped field at its `maxlength`,
   on the running dev server (`npm run dev` in `frontend/`, port 3100).
