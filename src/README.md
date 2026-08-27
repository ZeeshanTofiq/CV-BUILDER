# CV Builder

A two panel CV builder that reproduces the layout of the reference CV
(`Zeeshan Tofiq Full Stack Developer CV.pdf`) as an editable, exportable document.

Left panel: structured forms and JSON import.
Right panel: a live A4 sheet with dashed guides showing exactly where the PDF will break.

## Files

| File | What it is |
|---|---|
| `CVBuilder.jsx` | The whole application. One file, no local state libraries. |
| `cv-sample.json` | The reference CV in the app's JSON schema. Also the schema example. |
| `README.md` | This file. |

## Running it locally

The app has no build-time dependencies beyond React, Tailwind and `lucide-react`.

```bash
npm create vite@latest cv-builder -- --template react
cd cv-builder
npm install lucide-react
npm install -D tailwindcss @tailwindcss/vite
```

Wire Tailwind into `vite.config.js`:

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({ plugins: [react(), tailwindcss()] });
```

Put `@import "tailwindcss";` at the top of `src/index.css`, drop `CVBuilder.jsx` into
`src/`, and render it:

```jsx
// src/main.jsx
import React from "react";
import ReactDOM from "react-dom/client";
import CVBuilder from "./CVBuilder.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(<CVBuilder />);
```

Then `npm run dev`.

### One change for local use

Template persistence goes through a small `storage` object near the top of the file.
In the hosted artifact environment it uses `window.storage`; running locally it silently
falls back to in-memory storage, so templates disappear on refresh. Swap the two methods
for `localStorage` to make them stick:

```js
const storage = {
  async get(key) {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  },
  async set(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  },
};
```

## How the PDF is produced

Download PDF calls the browser print pipeline against a dedicated `@media print`
stylesheet, with `@page { size: A4; margin: 13mm 15mm; }`.

This is deliberate. It gives you:

- real vector text that stays selectable and searchable, never a rasterised screenshot
- the browser's own pagination, so multi page CVs flow correctly
- `break-inside: avoid` on every job, project, education entry and skill row, so nothing
  is sliced across a page boundary
- `break-after: avoid` on section headings, so a heading never strands at the foot of a page

In the print dialog, pick "Save as PDF", leave margins on Default, and switch off headers
and footers. Everything else is already handled by the stylesheet.

If a CV lands slightly over a page boundary, open Page layout in the left panel and nudge
Text size down a few percent, or pull Section spacing back. Switching Technical skills layout
to Inline label also reclaims the left gutter. The page count readout above the preview
updates live.

## JSON schema

Top level keys: `schemaVersion`, `settings`, `personal`, `summary`, `skills`,
`aiDevelopment`, `experience`, `education`, `projects`.

Required fields are `personal.name`, `skills[].category`, `aiDevelopment[].heading`,
`experience[].company`, `education[].degree` and `projects[].name`. Everything else is
optional, and empty sections are omitted from the rendered document rather than printed
as empty headings.

Array order is document order, so reordering in the form or in the file changes the page.

Import runs `validateCV` before anything is replaced. Errors block the import and are
listed with their exact path, for example `experience[2].bullets must contain strings
only`. Warnings, such as a missing section, let the import proceed. After validation,
`normalizeCV` fills in defaults and assigns stable ids, so a hand written file with no
`id` fields imports cleanly. A legacy `description` string on an experience entry is
accepted and split into bullets on newlines.

See `cv-sample.json` for a complete valid file, or use View JSON format guide in the app.

## Markdown in text fields

Every string in the schema is inline markdown, whether it was typed into the manual form or
imported from JSON. It is parsed once and the same nodes render to the screen preview and to
the printed PDF, so what you see in the A4 sheet is what lands in the file.

| Syntax | Result |
|---|---|
| `**bold**` | Bold |
| `*italic*` | Italic. `_italic_` works too, but not inside a word, so `snake_case` and `API_KEY` are left alone |
| ``​`code`​`` | Monospace, for API names, flags and commands |
| `~~strike~~` | Struck through |
| `[label](https://example.com)` | A link, clickable in the preview and a real link in the PDF |
| `\*literal\*` | A backslash prints the marker instead of applying it |

Inline only, deliberately. Sections, bullets and skill rows are already structure in the
schema, so a `#` heading or a nested list written into a string is left as text rather than
silently restructuring the document. Two exceptions to that, both in service of pasting:

- In the bullet textareas a leading `-`, `*` or `+` is treated as the list marker and dropped,
  so a markdown list pasted from elsewhere imports as bullets rather than literal dashes.
- In `summary.text` and any other long field, a blank line starts a new paragraph and a single
  newline is a hard break.

Markdown is parsed into React nodes, never into HTML, so an imported file cannot inject markup.
Link hrefs are restricted to `http:`, `https:`, `mailto:`, `tel:` and page-relative paths;
anything else is forced onto `https://`, which neutralises a `javascript:` URL in a hand written
file. In print, `code` drops its background shading and keeps only the monospace face, because
the print dialog has background graphics off by default and half-printed shading looks worse
than none.

## Feature notes

**Templates.** Each saved template holds its own full CV payload plus the layout settings,
so a React focused version and a UK version can differ in text size and header alignment.
Switching away with unsaved edits prompts first. Deleting the last template leaves a blank
one behind rather than an empty picker.

The pencil beside the template name in the header renames the open template without going
through the Templates modal, which is the one template action you reach for mid-edit.

**Folders.** A folder is a label on a template, not a container that owns it: `folderId` is a
field on the template and `folders` is a flat sibling list in the workspace. Two things follow
from that, both deliberate:

- Deleting a folder never deletes a CV. Its templates lose their `folderId` and reappear under
  No folder, and the confirm dialog says how many will move.
- A template pointing at a folder that no longer exists falls back to No folder rather than
  vanishing from the list. `groupTemplates` is the single pure function responsible, and it is
  written so that every template in equals a template out, whatever the folder state.

New folders come from New folder in the Templates modal. Moving a template is the folder
dropdown on its row. A new template inherits the folder of the one you were working in, and a
duplicate stays beside its source, since that is where you almost always want them.

Every group is an accordion and every one starts collapsed, No folder included, so the modal
opens as a short list of folder names and counts however many CVs the workspace holds. A
collapsed group renders none of its rows at all rather than hiding them with CSS. Expanded
state lives in component state, not storage: it survives closing and reopening the modal
during a session and resets on reload, which is what makes collapsed-by-default hold.

Because nothing is open on arrival, the group holding the current CV carries an *Open now*
chip on its header, so you can see where you are without expanding each folder to look. The
chip drops away once that group is expanded, since the row inside already says the same thing.

Folders are display grouping only. They do not appear in the exported JSON, which is a single
CV rather than the workspace, and they never touch the rendered document.

**Workspace shape.** One key in storage, `cvbuilder:v1:workspace`, holding
`{ activeId, templates, folders }`. Workspaces saved before folders existed have neither
`folders` nor `folderId`; both are filled in on load, so an older workspace opens without
migration. Every write passes the whole workspace explicitly rather than reading it back out
of a closure, so two updates landing in the same tick cannot overwrite each other with stale
arrays.

**Reordering.** Up and down buttons rather than drag and drop. They work on touch, they
work with a keyboard, and they do not need a drag library.

**Header alignment.** The reference PDF's text extraction does not preserve alignment, so
Page layout offers left and center. Left is the default. Flip it if the original is
centered.

**Contact line.** Email, phone and location share one line, separated by pipes. Location is
optional and simply drops out of the join when empty, so the header stays the same depth
whether or not it is filled in.

**Section spacing.** A multiplier on the gap above every section heading, driven by the
`--gap` custom property on `.cv-root` and applied in the same `calc()` as the font scale, so
the two compose rather than fight. Range 40% to 250%. This is the first knob to reach for
when a CV overruns by a few lines: it buys back space without shrinking the type.

**Technical skills layout.** Four forms, picked from a dropdown in Page layout:

| Value | Layout |
|---|---|
| `columns` | Category in a fixed 27% left gutter. The default. |
| `ruled` | The same two columns with a hairline under each row. |
| `inline` | `Category: skills` on one flowing line. Narrowest, best for long skill lists. |
| `bullets` | A bulleted list, matching the bullets used elsewhere on the page. |

All four render from the same `skills` array, so switching between them never touches the
data. `SkillsBlock` in `CVBuilder.jsx` holds all four; `SKILL_STYLES` near the top is the one
list that drives the dropdown, the validator and the JSON guide.

**Entry meta.** One `.cv-meta` class carries the secondary half of an entry heading: a job's
role and dates after the company, a project's role and description after the project name.
Grey, italic and normal weight, so it reads as secondary even inside a bold heading and the
company or project name is what the eye lands on when scanning. Grey via `color` rather than a
background, so it survives a print dialog with background graphics off. Markdown `**bold**`
still bolds inside it, because `.cv-root strong` targets the element rather than inheriting.

**List markers.** Tailwind's preflight sets `list-style: none` on every `ul`, which strips the
markers from the experience, project, AI and bulleted-skills lists. `.cv-list` sets
`list-style: disc outside` explicitly to put them back. Worth remembering if a future list
loses its dots: the reset is upstream, not in this file.

**Keyboard.** `Cmd/Ctrl + S` saves the current template. `Cmd/Ctrl + P` opens the PDF
dialog.

**Markdown.** Handled by `mdNodes` and the `Md` / `MdParagraphs` components near the top of
`CVBuilder.jsx`, in about sixty lines and with no parser dependency. `mdPlain` strips the
markers for the left panel card titles, which are plain labels rather than rendered text.

## Where to extend it

The document renderer is a single pure component, `CVDocument`, driven entirely by the
data object. Adding a section means adding an array to the schema, one `<Section>` block
in `CVDocument`, one `<Accordion>` in `ManualForm`, and one rule in `arrayRules` inside
`validateCV`. Nothing else needs to change. Wrap any new text field in `<Md text={...} />`
so it picks up markdown along with the rest.

To add a mark to the markdown syntax, add one alternative to `MD_SRC` and one branch to the
`if` chain in `mdNodes`. The group numbers are positional, so a new alternative goes at the
end unless you renumber the branches with it.
