@AGENTS.md

## Keeping sessions light

Everything read stays in the conversation and is read again on every reply,
so read only what the task needs:
- Search first, then read the part that matters (`offset`/`limit`), not whole
  files; the big ones (`dashboard.tsx`, `settings-page.tsx`, `database.ts`,
  `tools.ts`, `schema.ts`) are thousands of lines.
- Read only the Next.js guide in `node_modules/next/dist/docs/` that the change
  touches, not the folder.
- To check the UI, take one screenshot of the part that changed. Avoid
  full-page accessibility snapshots, which can be hundreds of kilobytes each.
- Hand searches and routine edits to a Sonnet or Haiku subagent, which reports
  back a summary instead of filling this conversation.

## Getting work to main

A pull request is built up over several commits, and merged only when the user
says it is done. Merging is what releases it, so it is the user's decision:
nothing of theirs merges by itself.

**Building it up**
- Never commit on `main`. Start a short-lived branch from it, commit the first
  piece of work, push, and open a draft: `gh pr create --draft`.
- If a pull request of the user's is already open, the next piece of work goes on
  its branch as further commits, whatever it is about. Start another only when
  the user asks for one.
- Push each piece as it is finished, one commit per subject, and bring the pull
  request's title and description up to date with everything now in it.
- Keep it a draft while it grows. The Docker image and Checks workflows run on
  every push; the Security review waits until it is no longer a draft.
- Finishing a task, or passing checks, is not a reason to merge or to mark it
  ready. End by saying what is in the pull request now and that it is still open.

**Merging it, once the user says so** ("merge it", "it's done", "ship it")
1. Mark it ready with `gh pr ready <n>`, which starts the Security review.
2. Wait for Docker image, Checks and Security review to pass on its latest commit.
   A failure or a security finding stops here: report it and leave it open. If
   it is fixed, wait for all three on the new commit. If the fix changes what the
   user agreed to, ask again.
3. Merge it with `gh pr merge <n> --merge --match-head-commit <sha>`, then delete
   the branch, here and on GitHub, and say which version it is released as.

A yes covers what was in the pull request when it was given: if other work is
added before it merges, ask again.

- Never squash or rebase these: the patch notes and the version are read from
  each commit.
- Dependabot's updates are the exception, and merge themselves, together, between
  midnight and 06:00 South African time; its security fixes merge as soon as they
  pass.

## Version numbers

Every merge to `main` that changes what goes into the images is released (tests and workflows
alone build nothing, and go out with the next release; the user guides in `docs/`
are in the image, so a change to one is released),
numbered by CI (`scripts/next-version.mjs`),
so the version is decided in the commit message: when a commit deserves more
than a patch, end its message with a `Release:` trailer beside `Co-Authored-By`.

| What changed | Trailer |
|---|---|
| Fixes, small improvements, docs, internal changes | none (patch) |
| Something new a user would notice: a feature, probe type, setting, API or MCP tool | `Release: minor` |
| An upgrade that needs the user to act: settings renamed or removed, a database change that cannot be undone, an API that behaves differently | `Release: major`, only with the user's agreement |

The version number takes the biggest trailer among everything going out
together, but each commit's note is filed by its own trailer: give `Release:
minor` to every commit that adds something new, not just one of them, or the
rest are listed as fixes. Do not edit `package.json`'s version or make `v*`
tags. A note filed wrongly after it is pushed is put right in
`RELEASE_CORRECTIONS` in `scripts/release-notes.mjs`.

The commit messages are the patch notes (`scripts/release-notes.mjs`): each
commit's subject and body go onto the GitHub release and into the image, where
the version badge opens them, filed under the part its trailer says (`major`
is "Before you update", `minor` "New", none "Fixes and improvements"). Write
the subject and body for someone running ClearPing, saying what changed for
them, in the words of the dashboard and the docs.

The notes are public, so a commit message carries nothing sensitive or
internal:
- Nothing sensitive: no addresses, host names, ASNs or ISPs of a real network
  (examples use documentation ranges such as `192.0.2.0/24` and `example.net`),
  no keys or tokens, no people.
- Nothing about how ClearPing is made: no CI, workflows, tests, linting or
  build steps; no AI assistants or tools used to write it (Claude, skills,
  `CLAUDE.md`); no file paths, function names, issue or pull request numbers;
  no "this commit" or "Verified: …". The product's own features keep their
  names: MCP, the assistant tools, Node.js in the images.
- A commit with nothing in it for someone running ClearPing (CI, tests,
  tooling, the repo's guides) ends with a `Notes: internal` trailer beside
  `Co-Authored-By`, and is left out of the notes.

A note already pushed that breaks this is put right, or left out, in
`NOTE_CORRECTIONS` in `scripts/release-notes.mjs`, and the GitHub release it
went out in is edited to match.

## Documentation

The user guides are the Markdown files in `docs/`, shown inside ClearPing at
`/docs` (open to anyone who can reach it) and carried in the image. They are
read on GitHub too, so link between them as files (`monitors.md#groups`) and
keep screenshots in `docs/screenshots/`. A new guide needs a line in `GUIDES`
in `src/lib/docs/guides.ts`. The README is the installation guide only: what
ClearPing is, how to run it, and a pointer to the guides; anything about using
it goes in a guide. A change to a guide is a change to the image.

## Structure

Where files go, how they are named, and what may import what are in
`docs/structure.md`: read it before adding or moving a file, and go through its
checklist before finishing. In short: a folder names a subject and a file one
thing in it (`src/lib/probes/config.ts`, not `probe-config.ts`), tests sit
beside what they test, `@/` across folders and `./` within one, no barrels.

## Database

PostgreSQL (`docs/database.md`), asked through `getDatabase()` in
`src/lib/db/open.ts`: `all`, `get`, `run`, `transaction`, with `?` for values.
A change to the tables is a new entry in `MIGRATIONS` in `src/lib/db/schema.ts`.
`src/lib/db/sqlite/` only moves an install over from version 1; add nothing to it.

It runs on SD cards, so what is done for every reading matters: no index,
column or write there that does not earn its place. Column names with capitals
(Better Auth's) and `"user"` need double quotes.

## Security: Better Auth

Everything to do with signing in is Better Auth's (`src/lib/security/auth.ts`)
and its plugins: accounts, passwords, sessions, keys, roles (admin), Authentik
(generic OAuth), authenticator apps (two-factor) and passkeys. Add a feature
by adding the Better Auth plugin that does it, called from ClearPing's own
routes on the server; never write sign-in, session or credential handling by
hand. Better Auth's HTTP endpoints stay closed to the browser (the `before`
hook), so ClearPing's rules always apply.

## Probe agents

A probe agent (`probe-agent/`) is a small program on another machine that the
dashboard connects to for readings from there (`docs/probe-agents.md`). Never
call it a bare "agent" in the UI or docs: it is a "probe agent", and has
nothing to do with AI agents or the assistant.

- It bundles the dashboard's probe modules (`src/lib/probes/`,
  `src/lib/traceroute/run.ts`, …) with esbuild. Anything those import must
  stay free of the database (`src/lib/db/`), Next.js and Better Auth;
  `scripts/build-probe-agent.mjs` fails the build if any of them gets in. Put
  dashboard-only work in `src/lib/probe-agents/client.ts`, not in the probe modules.
- `src/lib/probe-agents/protocol.ts` is the contract both ends share. Raise
  `PROBE_AGENT_PROTOCOL` when what `/v1/*` takes or gives changes.
- Its token is a pairing secret for a program that has no Better Auth, not a
  sign-in: the routes that manage probe agents are Better Auth admin routes.

## Words

One word for one thing, in the UI, the docs and what an assistant is told
(`docs/overview.md` has the list for people): a **monitor** is what is
measured (the API, its JSON and the MCP tools call it a monitor too; inside
the code, the database, the probe agent protocol and the export file it is
still a *target*, and `/api/targets/…` and the old MCP tool names stay as
aliases, `src/lib/targets/monitor-names.ts`); a **probe** is a place readings are taken from; a **probe
agent** is the program on another machine; the **local probe** is the
dashboard's own machine (never "this server" for where readings come from);
the **dashboard** is the web app; a **reading** is one measurement (so "3
readings in a row", never "3 probes in a row"). The stored and public
identifiers do not change: activity keys, the export file's `kind`, the `/v1/*`
protocol, `CLEARPING_*` variables, and the old API routes and MCP tool
names, which keep answering.

## UI: Arc

The UI is built from Arc UI (https://uiarc.dev) components in
`src/components/arc/`, installed with `npx shadcn@latest add @uiarc/<name>`.
Use an Arc component wherever one fits before writing UI by hand; the charts
and the traceroute diagram are the custom exceptions. Colours are Arc's tokens
(`globals.css` maps the Tailwind names onto them); dark mode is
`data-theme="dark"` on `<html>`, page `#0b0c0d`, surfaces `#141719`.

Things that bite:
- Arc's CSS modules are unlayered, so they beat Tailwind utilities: a class
  passed to an Arc component cannot change what its module sets (font, padding,
  height, margin). Wrap it in an element and style that, or use `style`.
- Arc fields take a visible `label`; `SegmentedControl` only says its label to
  a screen reader, so in a form use `SegmentedField` (`src/components/segmented-field.tsx`).
- Inside Arc `TabsContent` text is the secondary colour; give content in a tab
  `text-foreground`, or field labels come out grey.
- Buttons and segmented controls are inline: put each on a line of its own in
  a stacked form, or they sit side by side.
- Notifications are `useToast()` from `@/components/notifications` (Arc's toast stack).
- Some installed Arc files are edited, and `shadcn add --overwrite` would undo
  them: dialog (a plain dim overlay, no backdrop blur, which cost a whole page of painting), drawer (the same plain dim overlay), tabs (a panel's height is animated by hand, so it does not stay at the height it opened at when its content grows), tooltip (dark colours), breadcrumb (a `title` on a crumb, for the full name of a shortened one), code-block (no `//` comments in shell),
  confirm-morph (a face reports the width it wants, not the width the room
  clamps it to, so the pill does not flicker between the two),
  expandable-card (a `leading` slot for a status dot), slider (a `hideLabel`, for a slider beside a field that shows the label), dropdown-menu (a
  `trigger` of the caller's own, an `align`, and a `trailing` slot and
  `ariaLabel` on an item, for a menu that lists pages, with a count), context-menu (a `trigger` of `contextmenu`, for a right-click on a row that opens on a click), timeline (a `unit` for
  what its day count counts), accordion (a title can be more than text, and an `onOpenChange`), alert (its body can hold paragraphs and lists, and a circled tick
  for success, like the circled icons of the other tones), lib/use-copy-feedback
  (copies through `src/lib/clipboard.ts`, which works over plain HTTP), and the fields (input,
  textarea, password, search, number, tag input, select), whose focus border is
  `--focus-color`, the colour of every other focus ring, instead of white.
  Input, textarea, password and select also show a "Required" tag
  (`src/components/required-mark.tsx`) beside the label when given `required`:
  give it to every field that has to be filled in, and `noValidate` to its form
  so ClearPing's own messages are the ones shown.
