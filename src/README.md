# CV Builder

A two panel CV builder that reproduces the layout of the reference CV
(`Zeeshan Tofiq Full Stack Developer CV.pdf`) as an editable, exportable document.

Collapsible editor sidebar with Manual and Upload JSON panels.
Right panel: a live A4 sheet with dashed guides showing exactly where the PDF will break.

## Files

| File | What it is |
|---|---|
| `App.jsx` | The auth gate. Picks between the login screen and the builder. |
| `LoginPage.jsx` | Email and password form. |
| `api.js` | Every call the browser makes to the backend. |
| `queries.js` | React Query wiring for folder listings and individual CV documents. |
| `CVBuilder.jsx` | The builder itself. One file, no local state libraries. |
| `cv-sample.json` | The reference CV in the app's JSON schema. Also the schema example. |
| `README.md` | This file. |

Outside `src/`:

| File | What it is |
|---|---|
| `api/login.js`, `api/logout.js`, `api/session.js` | Sign in, sign out, "am I signed in". |
| `api/workspace.js` | Startup, folder listings, and library changes. |
| `api/template.js` | One CV document at a time, by id. Create, read, save, delete. |
| `api/_lib/session.js` | Signs and verifies the session cookie. Web Crypto only. |
| `api/_lib/db.js` | Turso schema, the index and document reads, and the writes. |
| `middleware.js` | Bounces unauthenticated browsers off `/` before the app loads. |
| `vercel.json` | Framework preset, output directory, and the `/login` rewrite. |
| `.env.example` | Every environment variable, documented. |

## Environment variables

Set the signing secret and the Turso connection on the server. See `.env.example` and the [first administrator setup](../README.md#first-administrator-and-existing-cvs).

| Variable | What it is |
|---|---|
| `AUTH_SECRET` | Signs the session cookie. `openssl rand -base64 32`. |
| `TURSO_DATABASE_URL` | `turso db show <name> --url` |
| `TURSO_AUTH_TOKEN` | `turso db tokens create <name>` |

Nothing is baked into the bundle. None of these are `VITE_` prefixed, which is the point:
Vite only exposes `VITE_*` to client code, so none of them can reach the browser even by
accident.

Rotating `AUTH_SECRET` invalidates every existing session at once, which is how you sign
out a lost laptop.

## Running it locally

```bash
npm install
cp .env.example .env.local     # then fill in real values
npm run dev                    # vercel dev, on http://localhost:3000
```

**`npm run dev` is `vercel dev`, not plain Vite, and this matters.** Serverless functions
only exist under `vercel dev`. On a bare Vite server `/api/login` is not a route at all, so
signing in returns a 404 that looks like an application bug rather than a missing backend.
Making the habitual command the correct one is cheaper than remembering which port has an
API.

`npm run dev:ui` still runs Vite alone on 5173 for pure UI work. `vite.config.js` proxies
its `/api` to port 3000, so it works when `vercel dev` is also running and fails with a
connection error, rather than a misleading 404, when it is not.

Note the port: `vercel dev` serves on **3000**, Vite on 5173.

For a local database, point `TURSO_DATABASE_URL` at a file instead of a Turso URL:

```
TURSO_DATABASE_URL=file:local.db
```

`@libsql/client` speaks both, so the same code path runs against a local SQLite file and
against Turso, and the tables are created on first use either way.

## Deploying to Vercel

1. Push the repository to GitHub and import it at vercel.com. The framework preset is
   detected as Vite; `vercel.json` pins the output directory and the `/login` rewrite.
2. Add all five environment variables under **Settings -> Environment Variables** for
   Production and Preview.
3. Deploy. `api/*.js` become serverless functions and `middleware.js` becomes edge
   middleware automatically; no extra configuration.

The schema is created on first use with `CREATE TABLE IF NOT EXISTS`, so there is no
migration step and no setup script to remember.

### Why the rewrite is one route and not a catch-all

The obvious SPA rewrite is `/((?!api/).*)` to `/index.html`, and it is wrong here. In
production Vercel checks the filesystem before applying rewrites, so `dist/assets/*` wins and
the catch-all only ever sees real routes. Under `vercel dev` there is no build output to
check, so the catch-all matches everything the Vite dev server needs to serve: `/src/main.jsx`
and `/@vite/client` come back as `text/html`, the module fails to parse, and the app never
boots.

This app has exactly two routes, so `/login` is the only one that needs a rewrite; `/` serves
`index.html` on its own. Naming it explicitly cannot collide with an asset in either
environment. Add another line here if the app ever grows a third route.

## Persistence

Everything lives in Turso. There is no `localStorage`, no `sessionStorage` and no
in-memory fallback: if the database cannot be reached the app says so rather than
pretending to have saved.

Accounts and sign-in sessions are stored in `users` and `user_sessions`.
The active CV library uses `user_folders`, `user_folder_parents`, `user_templates`,
and `user_workspace`. Each library row belongs to an account. Composite keys keep
folder links and selected CVs within that account. The first administrator setup
copies the original single-account tables into the new library.

### Nothing loads a CV you are not looking at

The editor starts with `GET /api/workspace?current=1`, which reads the selected CV.
The library fetches `GET /api/workspace?folder=` when opened and requests each folder
as the user enters it. Folder responses contain direct children and CV metadata.
Search can filter the current listing or request matching names and their locations
across the library with `GET /api/workspace?q=…`. The library reads a CV document
by ID only when the user opens it.

### Writes

`PATCH /api/workspace` creates, renames, or deletes one folder, or renames or moves
one CV. `PUT /api/workspace` with `{ activeId }` records which CV is open.
Creating, saving, and deleting CV documents use `api/template.js`.

Duplicating is worth a note: the copy is made with `INSERT ... SELECT` inside the database,
so duplicating a CV you have never opened downloads nothing and uploads nothing.

### Loading never destroys anything

The load path has one rule: **never seed a fresh workspace because the load failed.** Seeding
on error would show an empty builder, and the first save would then write that emptiness over
real data. Only a genuine empty result from the server creates a blank CV. A network error,
a 500, a Turso outage: all of them stop at a retry screen with no editor behind it, so there
is nothing to accidentally save over what is still sitting in the database.

The same rule covers the documents. If the selected CV's document cannot be read, the app stops at the same retry screen rather than opening an editor over a CV it
could not read.

## Authentication

The login endpoint verifies a salted scrypt hash from Turso. Passwords are never
stored in plaintext. Sign-in attempts are limited by account email and client.

The session cookie holds account and session IDs, an expiry, and a signature keyed
by `AUTH_SECRET`. The middleware can verify that signature at the edge. API routes
also check the session and current account role in Turso. Sign-out revokes the
database session. The cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` over HTTPS.

The server authorizes every library operation from the authenticated account.
Administrators can list and create accounts through `/api/users`. They use the
same CV ownership rules as regular users.

## How the PDF is produced

Download PDF calls the browser print pipeline against a dedicated `@media print`
stylesheet, with `@page { size: A4; margin: 0; }`.

This is deliberate. It gives you:

- real vector text that stays selectable and searchable, never a rasterised screenshot
- the browser's own pagination, so multi page CVs flow correctly
- `break-inside: avoid` on every job, project, education entry and skill row, so nothing
  is sliced across a page boundary
- `break-after: avoid` on section headings, so a heading never strands at the foot of a page

In the print dialog, pick "Save as PDF" and leave margins on Default. Nothing else needs
touching: the stylesheet handles the rest, headers and footers included.

### Why `@page` margin is zero

Chrome draws the print dialog's header and footer, the date and page title along the top and
the URL and page number along the bottom, inside the `@page` margin box. There is no CSS
switch to disable them. Leaving no margin box leaves nowhere to draw them, so they vanish
without the reader having to find a checkbox.

The page margins then have to come from the content. Horizontal is easy: padding on
`.cv-page` repeats on every page fragment for free. Vertical is not, because padding applies
once at the start and once at the end of the whole flow, so page two would begin flush against
the paper edge. Verified, not assumed: a three page render with `@page { margin: 0 }` and
plain padding put page two's first line hard against the top of the sheet.

The fix is `.print-frame`, a table wrapping the document whose `thead` and `tfoot` hold a
13mm `.print-gutter`. A table header and footer group repeat on every page a table spans,
which is exactly the per page vertical margin `@page` can no longer provide. On screen the
gutters collapse to zero height and `.cv-page` padding does the work as before.

The wrapper is a table because that is the one construct browsers reliably repeat across page
breaks. It does not disturb the pagination it wraps: `break-inside: avoid` on entries and
`break-after: avoid` on headings still hold inside the cell, confirmed by rendering all three
pages through headless Chrome.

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

**Folders.** Open a folder and select **New folder** to create a subfolder. The
breadcrumb lets you go back to a parent. Use the CV tile’s **Move to folder**
action to browse to a destination. A new CV created in the library goes into the
folder you’re viewing, and a duplicate stays beside its source.

Deleting a folder moves its direct CVs and subfolders up one level. At the top
level, those CVs become unfiled. Existing folders without a parent remain at the
top level. Folder placement stays outside the exported CV JSON.

**Reordering.** Up and down buttons rather than drag and drop. They work on touch, they
work with a keyboard, and they do not need a drag library.

**Fit and responsiveness.** `zoom` is `null` by default, meaning "track the container": a
`ResizeObserver` on the preview stage measures the space actually available and the sheet is
scaled to it, so the preview refits on a window resize or a phone rotation. Zooming in or out
pins an explicit number and Fit hands control back, which is why the Fit button renders solid
while it is in charge and outlined once you have taken over. Fit is capped at 100%, because
fit means fit inside, not magnify an A4 sheet past its real size on a wide monitor.

Fit used to be the constant `0.82`, which is only "fit" on a desktop. On a phone it left a
650px sheet inside a 390px column. That alone would have been a scroll bar, but the flex
children had no `min-width`, and a flex item defaults to `min-width: auto` and refuses to
shrink below its content. So the overflow pushed the whole shell sideways instead, carrying
the header and the Edit/Preview bar off screen with it. `min-w-0` on the preview and the form
panel is what keeps overflow inside the scroll container where it belongs.

Verified across 320, 375, 414, 640, 768, 1024 and 1440 CSS pixels: the sheet fits its column
exactly at every one, with symmetric gutters, no horizontal scroll anywhere, and no header
overflow.

**A trap in `Btn`.** `hidden` and `inline-flex` are both display utilities, and CSS resolves
them by stylesheet order, not by the order they appear in the class attribute. Tailwind emits
`.inline-flex` after `.hidden`, so the `inline-flex` baked into the button base silently beat
every `hidden md:inline-flex` a caller passed, and those buttons never hid at any width. `Btn`
now stands its base display down when the caller's className contains `hidden`. Worth
remembering before adding a responsive display class to any shared component here.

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

**In-flight feedback.** Every write is a round trip to Turso, so the button that started it
spins until it lands. A single `busy` key in state names the one operation in flight, and
buttons compare against it: `save`, `name`, `new:blank`, `dup:<id>`, `move:<id>`, `confirm`.
One at a time is the truth rather than a simplification, because all of them end in the same
full workspace PUT and there is nothing to run in parallel.

`Btn` takes a `loading` prop and handles the rest. The spinner takes the place of the
button's own icon, using a `display: contents` wrapper so the flex gap and the label do not
move: a button never changes width mid-save. It also disables itself, sets `aria-busy`, and
forces opacity back to 1, since the inherited `disabled:opacity-40` would fade the spinner
until it read as broken rather than working. `run()` clears the key in a `finally`, so a
failed request leaves the button clickable rather than spinning forever.

The confirm dialog awaits its own `onYes` before closing, so deleting a template or a folder
holds the dialog with a spinner until the write actually lands instead of closing over an
operation that might still fail.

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
