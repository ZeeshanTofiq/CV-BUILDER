---
name: frontend
description: How to build or change UI in this CV builder — the existing primitives (Btn, Field, Text, Area, Modal, Accordion, ItemCard), the C palette, Tailwind v4 without a config file, and the A4 document/print layer. Use before writing any component, style, or state change under src/.
---

# Frontend work in CV-BUILDER

React 19 + Tailwind v4 + Vite. Plain JS with JSX. Everything the user sees lives in
`src/`, and almost all of it in `src/CVBuilder.jsx`.

## Read this before you write a line

`src/index.css` is a single line: `@import "tailwindcss";`. **There is no
`tailwind.config.js` and no `@theme` block.** Do not create either. Brand colour comes
from the `C` object at the top of `src/CVBuilder.jsx`, applied as an inline `style`:

```js
const C = { workspace:"#E7E5E0", ink:"#1C1917", accent:"#0F4C4C",
            accentSoft:"#E6EFEF", muted:"#78716C", line:"#DAD7D1", danger:"#B91C1C" };
```

Everything else is stock Tailwind utilities, overwhelmingly the `stone` scale. A new
colour that is not in `C` and not a stone/neutral utility needs a reason.

## Use the primitives, don't re-roll them

| Need | Use | Notes |
|---|---|---|
| Button | `<Btn variant size loading>` | variants: `primary`, `solid`, `outline`, `ghost`, `danger`. Handles focus ring, disabled, and a spinner that never changes the button's width. |
| Labelled control | `<Field label hint>` | wraps any input |
| Inputs | `<Text>`, `<Select>`, `<Area rows>` | all share `inputCls` — don't hand-write input classes |
| Collapsible group | `<Accordion title count open onToggle>` | |
| Repeatable row | `<ItemCard title index total onUp onDown onDelete>` | gives reorder + delete for free |
| Dialog | `<Modal open title onClose wide>` | |
| Document heading | `<Section title>` | inside the CV document only |

`Btn` has a subtlety worth keeping: pass `hidden md:inline-flex` and it stands its own
`inline-flex` down so your responsive classes win. Don't "fix" that.

## State and data flow

- Server state lives in react-query, wired up in `src/queries.js`. Two caches, and the
  split is the whole point: `["workspace"]` is the index (folders, CV names, which one
  is open) and `["template", id]` is a single CV document, fetched the first time
  something opens that CV. **Never add a call that loads every document.**
  `src/cv-sample.json` is the document shape.
- `CVBuilder` holds only the editing draft (`data`, `dirty`) and `activeId`. Folders and
  CV names come from the index query; writes go through the mutations in `queries.js`,
  which patch the cache instead of refetching everything.
- Saving is **explicit, not autosave**: `dirty` drives the accent dot in the header and the
  confirm modal when the user would lose changes. Any new mutation must `setDirty(true)`.
- Feedback is a single toast: `setToast({ msg, tone })`, `tone: "warn"` for problems. It
  clears itself after 2600ms — don't add a second notification system.
- A destructive or lossy action opens `Modal` with a confirm, never a bare `window.confirm`.
- Every server call goes through `src/api.js`, and every catch does
  `if (e.unauthorized) { onSignOut(); return; }` before anything else.
- Imported JSON is never trusted: it goes through `validateCV` then `normalizeCV`.

## The document layer is not ordinary UI

`CVDocument` + `DocStyles` render the CV itself at real-world sizes: `.cv-page` is
`210mm` wide with `13mm 15mm` padding, `@page { size: A4; margin: 0; }`, and a
`@media print` block that unsets the screen-only framing. The preview is scaled by a
computed `fitZoom` so an A4 sheet fits a 390px phone.

So, when touching the preview:

- Use `mm`/`pt` inside `.cv-root`, Tailwind utilities everywhere outside it.
- Change screen spacing and you have changed the PDF — check the `@media print` rules and
  the `.print-gutter` page-break markers in the same edit.
- Never hardcode a zoom or fight `fitZoom`.

## Done means

1. `npm run lint` clean.
2. Keyboard reachable, visible focus ring, real `<label>` or `aria-label`.
3. Sane at 360px, tablet, and desktop.
4. Loading, empty, and error states all exist.
5. If the preview changed: still one A4 page width, print rules still correct.

Do not run builds or tests, and do not write test files — the user does that.
