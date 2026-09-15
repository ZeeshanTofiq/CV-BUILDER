# CV Builder

A two panel CV builder that reproduces the layout of the reference CV
(`Zeeshan Tofiq Full Stack Developer CV.pdf`) as an editable, exportable document.

Left panel: structured forms and JSON import.
Right panel: a live A4 sheet with dashed guides showing exactly where the PDF will break.

## Files

| File | What it is |
|---|---|
| `App.jsx` | The auth gate. Picks between the login screen and the builder. |
| `LoginPage.jsx` | Email and password form. |
| `api.js` | Every call the browser makes to the backend. |
| `queries.js` | react-query wiring: the index, and one CV document at a time. |
| `CVBuilder.jsx` | The builder itself. One file, no local state libraries. |
| `cv-sample.json` | The reference CV in the app's JSON schema. Also the schema example. |
| `README.md` | This file. |

Outside `src/`:

| File | What it is |
|---|---|
| `api/login.js`, `api/logout.js`, `api/session.js` | Sign in, sign out, "am I signed in". |
| `api/workspace.js` | The index: folders, CV names, which one is open. No documents. |
| `api/template.js` | One CV document at a time, by id. Create, read, save, delete. |
| `api/_lib/session.js` | Signs and verifies the session cookie. Web Crypto only. |
| `api/_lib/db.js` | Turso schema, the index and document reads, and the writes. |
| `middleware.js` | Bounces unauthenticated browsers off `/` before the app loads. |
| `vercel.json` | Framework preset, output directory, and the `/login` rewrite. |
| `.env.example` | Every environment variable, documented. |

## Environment variables

All five are required. There are no defaults and no fallbacks: a missing one produces a
clear 500 rather than a silently insecure app. See `.env.example` for the annotated copy.

| Variable | What it is |
|---|---|
| `AUTH_EMAIL` | The one account allowed in. |
| `AUTH_PASSWORD` | Its password. Compared on the server, never sent to the browser. |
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

Three tables, created on first use:

```sql
folders    (id, name, position, created_at)
templates  (id, name, folder_id, position, updated_at, data)
workspace  (id = 1, active_id)
```

A folder and a template are real rows, so they can be counted, inspected and deleted from
the Turso shell. Only `templates.data` is JSON, because the CV document is a free form tree
the database has no reason to understand. `position` carries array order, which is document
order in the app.

There is exactly one workspace, because there is one set of `AUTH_` credentials. Adding a
second user means a user column on all three tables and a `WHERE` on every query.

### Nothing loads a CV you are not looking at

The index and the documents are separate requests, and that is the single most important
thing about this layer.

`loadIndex` selects every column of `templates` **except `data`**: folder names, CV names,
when each was last saved. That is what the app fetches on load and what the browser draws
its folder grid from, so opening the app costs one small row per CV however many there are
and however long they get. `loadTemplate(id)` is the only thing that reads `data`, and it
reads exactly one row.

A CV document therefore crosses the network when, and only when, someone opens that CV.
`src/queries.js` caches each one under `["template", id]`, so going back to a CV you have
already looked at costs nothing, and the first load carries the open CV's document with the
index (`?withActive=1`) rather than spending a second round trip on the one document it is
certain to need.

### Two kinds of write, on purpose

`saveStructure` handles folders, CV names, filing, order and which CV is open — everything
except the documents. Both of its arrays are optional, so opening a CV sends `{ activeId }`
and nothing else. It reconciles what it is given: folders that vanished are deleted, the
rest are inserted or updated, and array indices are written to `position`, all in one
`batch(..., "write")` that libsql runs as a transaction.

It updates template rows but never inserts or deletes one, because it carries no `data`: a
row it created would be a CV with no document, and a row it deleted would take a document
the client never held with it. Creating, saving and deleting a CV are `api/template.js`,
by id.

Duplicating is worth a note: the copy is made with `INSERT ... SELECT` inside the database,
so duplicating a CV you have never opened downloads nothing and uploads nothing.

### Loading never destroys anything

The load path has one rule: **never seed a fresh workspace because the load failed.** Seeding
on error would show an empty builder, and the first save would then write that emptiness over
real data. Only a genuine empty result from the server seeds the example CV. A network error,
a 500, a Turso outage: all of them stop at a retry screen with no editor behind it, so there
is nothing to accidentally save over what is still sitting in the database.

The same rule covers the documents. If the index loads but the open CV's document cannot be
fetched, the app stops at the same retry screen rather than opening an editor over a CV it
could not read.

## Authentication

One account, from `AUTH_EMAIL` and `AUTH_PASSWORD`, compared on the server in
`api/login.js`. Both comparisons are constant time and both always run: `&&` would short
circuit on a wrong email and make a wrong password measurably faster, which leaks which
half was right.

The session is a cookie holding `<payload>.<hmac>`, where the payload is an email and an
expiry and the HMAC is keyed on `AUTH_SECRET`. The payload is readable by anyone holding the
cookie, which is fine, it carries nothing secret. What it cannot be is forged. The cookie is
`HttpOnly`, `SameSite=Lax`, `Path=/` and `Max-Age=604800`, seven days. `Secure` is set from
the request scheme rather than `NODE_ENV`, so it is on for any https deployment and off on
`vercel dev`, where a Secure cookie over plain http would simply be dropped.

Nothing authentication related is in `localStorage`. `HttpOnly` means JavaScript cannot read
the cookie at all, which is the property that makes an XSS bug unable to steal the session.

`api/_lib/session.js` is written against Web Crypto with no Node built-ins, so the same code
verifies a session in the Node runtime the API routes use and in the Edge runtime middleware
uses. One implementation, one thing to get right.

### Three layers, each sufficient alone

| Layer | Stops |
|---|---|
| `middleware.js` | An unauthenticated browser ever receiving the app shell for `/`. |
| `requireSession` in `api/workspace.js` | Any CV data being read or written without a session. |
| The gate in `App.jsx` | A session that expires while the tab is already open. |

The middle one is the load bearing layer. The shell is only markup; every byte of CV data
enters and leaves through `/api/workspace`, and that route answers nobody without a valid
cookie. Middleware is a courtesy so the login screen appears without a flash of the app, and
the client gate handles the case neither of the others can see.

A 401 arriving mid session anywhere in the app calls `onSignOut`, so an expired cookie lands
you on the login screen rather than on a builder whose saves silently fail.

### Signing out

The Logout button in the header clears the cookie server side. If the current template has
unsaved changes it says so and asks first, because signing out with unsaved work is a real
way to lose it.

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
