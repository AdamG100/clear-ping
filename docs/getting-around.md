# Getting around

Where things are in ClearPing, and the quickest ways to reach them.

## The sidebar

Where to go, and nothing else: **Overview**, **Monitors** (with how many are
failing), **Alerts** (with how many are firing), **Routing** and **Game Server
Ping**, and **Settings**; then **Documentation** (these guides) and the **patch
notes**; and at the foot, who is signed in, with sign out. The theme and
collapse buttons are at the top. Collapsed, it is a strip of the same icons. On
a phone the sidebar is a drawer behind the ☰ button.

## Breadcrumbs

Breadcrumbs at the top of every page but the Overview say where you are:
Monitors › a group › a monitor, Settings › a section, Alerts › New alert. Each
one but the last takes you back there. On a phone they are a way back to the
parent and the page.

Every page has an address of its own, so any of them can be bookmarked,
shared or reloaded: a monitor is at `/monitors/` and its id, a group's chart at
`/groups/` and the group's name, and the browser's Back and Forward buttons
move between them.

## The quick switcher

![The quick switcher, offering the places opened last](screenshots/quick-switcher.jpg)

Press Ctrl K (⌘ K on a Mac), or the search button at the top of the sidebar or
the phone's top bar, and type a few letters of a page, a Settings section, a
monitor (by name or address), a group, or an action: create a monitor, a group
or an alert, toggle the theme, collapse the sidebar. Arrow keys move, Enter
opens, Esc closes. Before you type it offers the places you opened last. A tool
that is switched off, such as Routing, is greyed with the reason.

## Keyboard shortcuts

They are left alone while you type or a dialog is open. `?` lists them.

| Keys | Does |
|---|---|
| `g` then `o`, `m`, `a`, `r`, `s` | Go to Overview, Monitors, Alerts, Routing, Settings |
| `/` | Search the monitors (on the Monitors page) |
| `[` and `]` | The previous and next monitor, in the order of the Monitors page (on a monitor's page, which also has buttons for them) |
| `?` | Show the shortcuts |

## Your place on the Monitors page

Your place on [Monitors](monitors.md#the-monitors-page) is kept while you look
at a monitor and come back, by the breadcrumb or the browser's Back button: the
search, the filter and how far down you had scrolled. A reload starts afresh.

## Charts

Tapping a chart shows the reading at that point, and dragging across it zooms
in. [Monitors](monitors.md#a-monitors-page) says what each part of a monitor's
page shows.

## Settings

- **Security**: **Access** (whether sign-in is required, whether changing
  things needs sign-in or a key, and which other websites may call the API),
  **Sign-in** (your own password and second factors), **Keys**, **Single
  sign-on**, **Accounts** and **Privacy**.
- **Monitoring**: **Probes** (the local probe and [probe
  agents](probe-agents.md)), **Blacklists** (the [Microsoft SNDS
  key](blacklists.md#microsoft-snds-outlook-hotmail-and-live)), **Routing** ([BGP monitoring](bgp-monitoring.md))
  and **Maintenance** ([Maintenance](running.md#maintenance)).
- **More**: **Activity** (a record of every change and who made it) and **AI
  assistant** ([Connecting an AI assistant](mcp.md)).

An admin sees every section; editors and viewers see only their own sign-in and
keys. See [Security](security.md).

## The documentation

**Documentation** in the sidebar, or `/docs` on your server, opens these
guides. They are part of ClearPing, so they are the ones for the version you
are running, and they open without signing in. The box above the list of guides
searches their titles and headings.
