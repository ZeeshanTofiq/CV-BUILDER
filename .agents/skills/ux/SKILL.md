---
name: ux
description: UX pass for this CV builder — flows, states, copy, accessibility, mobile and print behaviour, with a review checklist tuned to a single-user editor with explicit save. Use when designing a feature's behaviour, reviewing a screen, or writing user-facing copy and error messages.
---

# UX in CV-BUILDER

One person, signed in on their own machine, editing one CV at a time out of a small
library of templates, and printing it to A4. Every UX decision follows from that: no
onboarding tours, no collaboration affordances, no notification centre. The user is an
expert in their own document and wants to get out of the tool quickly.

## The interaction model, as built

- **Explicit save.** Changes mark the workspace `dirty` (accent dot in the header);
  nothing is written until the user saves. Anything that would discard unsaved work —
  switching template, importing, signing out — opens a confirm `Modal` first.
- **One toast** for confirmation and for recoverable problems (`tone: "warn"`), gone in
  ~2.6s. It is for "that worked", never for anything the user must act on.
- **Blocking problems live inline**, next to the control that caused them.
- **An expired session is not an error.** `unauthorized` signs the user out to the login
  screen; it never shows a red failure.
- **The preview is the product.** Editing on the left, the real A4 sheet on the right,
  scaled to fit. The preview must never lie about what will print.

Keep new work inside this model. A second toast system, an autosave, or a fourth way to
confirm something is a regression even if it works.

## Designing a change

1. **Name the states before the layout**: initial, loading, empty, populated, saving,
   error, unauthorized. If a state has no design, the feature is not designed.
2. **Put the action where the object is.** This editor is dense; a control that acts on a
   row belongs on the row (see `ItemCard`), not in a far-away toolbar.
3. **Reversible by default.** Prefer undo-able edits over confirm dialogs; reserve the
   confirm for genuine data loss.
4. **Count the clicks for the common path** — filling a section, reordering a bullet,
   printing. Rare power features may cost more.
5. **Don't add a setting** to avoid making a decision.

## Copy

- Plain sentences, sentence case, a full stop. No exclamation marks, no "Oops".
- Errors say what happened and what to do:
  "That email and password do not match." — not "Authentication failed (401)."
- Never blame the user, never mention internals (status codes, SQL, tokens).
- Buttons are verbs for what happens: *Save*, *Add role*, *Print*. Not *OK*, not *Submit*.
- Empty states say what goes here and offer the first action.

## Accessibility floor

- Everything reachable and operable by keyboard, in a sensible order; visible focus ring
  (the primitives already carry `focus-visible:ring-2`).
- Every control has a real `<label>` (use `Field`) or an `aria-label`. Placeholder is not
  a label.
- Text contrast ≥ 4.5:1 — the `stone-400` end of the palette is for decoration, not
  reading. `C.muted` on white is for secondary text only, never for the CV body.
- Icon-only buttons get an `aria-label`; state changes that matter get `aria-busy` or an
  `aria-live` region rather than colour alone.
- Respect `prefers-reduced-motion`; no motion-only feedback.
- Target size ≥ 32px on touch.

## Mobile and print

- 360px is the floor. The editor collapses to one column; the preview stays a true A4
  sheet scaled down, never a reflowed approximation.
- Nothing important may sit only in a hover state.
- Before calling any preview change done, check it in print: page breaks fall between
  sections, no orphaned heading at a page end, nothing clipped at the `13mm 15mm` margin.

## Review checklist

- [ ] All seven states designed and reachable
- [ ] Destructive actions confirmed; non-destructive ones not nagged
- [ ] Copy is plain, actionable, blames nobody
- [ ] Keyboard path complete, focus visible, labels real
- [ ] 360px / tablet / desktop all sane
- [ ] Print output still correct A4
- [ ] No new notification, save, or confirm pattern introduced
