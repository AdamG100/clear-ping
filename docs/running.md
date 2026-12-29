# Running ClearPing

## Single process (simplest)

```bash
npm run dev      # or: npm run build && npm start
```

The probe scheduler starts with the server via `src/instrumentation.ts`, so
probing begins at boot rather than waiting for someone to open the page.

Under `npm run dev` you are always signed in: a page opened without a session
signs in as `dev`, an admin account made the first time with a random password
kept in the database. Signing out takes you to the sign-in page, where you can
sign in as someone else; opening any other page signs you back in as `dev`. Set
`CLEARPING_DEV_USER=off` to see the dashboard signed out. A production build
(`npm start`, the Docker image) never does this.

> [!WARNING]
> Anyone who can reach the dev
> server is signed in as `dev`, so keep it on your own machine.

Alerts are sent by [Apprise](https://github.com/caronc/apprise), a Python
program that has to be installed for any to go out:

```bash
pip install "apprise[all-plugins]"
```

If that leaves `apprise` somewhere that is not on the `PATH`, point
`CLEARPING_APPRISE_BIN` at it. Everything else works without it, and the Docker
image already includes it. See [Alerting](alerting.md).

## Separate prober (recommended for anything you rely on)

Run the prober as its own process and point the web app at the same database:

```bash
# terminal 1 — measures continuously, no browser required
npm run probe

# terminal 2 — UI only
CLEARPING_EXTERNAL_PROBER=1 npm run dev
```

Why bother:

- **Probing survives the UI.** Restarting, rebuilding or crashing the web app
  no longer creates a hole in your data. This needs [a PostgreSQL server of your
  own](database.md#using-your-own-server): the built-in one stops with the web
  app that runs it.
- **No shared event loop.** Probe timing is not perturbed by request handling.
- **The web app can scale.** Several Next.js workers can serve the UI without
  each one starting its own scheduler and multiplying the probe rate.

Give both processes the same settings. With the built-in PostgreSQL the web app
starts it, and the prober waits for that and uses it; it has to be on the same
machine, as the same user, with the same `CLEARPING_DB_PATH`.

The separate prober runs on the same machine as the dashboard. To take
readings from another machine, such as a VPS in another country, run a
[probe agent](probe-agents.md) there.

## Docker

The image runs the web app, the scheduler and PostgreSQL in one container, with
`ping`, `traceroute` and Apprise installed.

```bash
# from the repository root
docker build -f docker/Dockerfile -t clearping .
docker run -d --name clearping -p 3000:3000 -v clearping-data:/data clearping
```

Or pull the published image, built for every release:

```bash
docker run -d --name clearping -p 3000:3000 -v clearping-data:/data ghcr.io/adamg100/clear-ping:latest
```

That image is published for x64 and for 64-bit ARM (a Raspberry Pi 4 or 5 on a
64-bit OS, an ARM cloud server, Apple silicon), and Docker pulls the one that
matches the machine. 32-bit ARM is not supported.

> [!IMPORTANT]
> **Keep the volume.** The database is in `/data/postgres`. Without `-v`,
> the measurement history is lost when the container is removed.

- **IPv6 needs IPv6 in the container.** Docker's default network is IPv4 only,
  so IPv6 monitors, and the IPv6 half of a monitor set to *Both*, fail there.
  Either enable IPv6 for the Docker network, or on Linux run the container with
  `--network host`.
- **Latency is measured from inside the container.** With the default bridge
  network that adds a small, constant amount to every reading; `--network host`
  removes it.
- The settings in the table below are passed with `-e`, for example
  `-e CLEARPING_RETENTION_DAYS=30`.

[compose.example.yaml](../compose.example.yaml) in the repository root is the
same thing as a Compose file. To serve it over HTTPS behind Caddy, nginx,
Traefik, a Cloudflare Tunnel or Tailscale, see [Behind a reverse proxy](reverse-proxy.md).

> [!NOTE]
> The container runs as uid 1000. When Compose mounts `./data`, Docker creates
> that folder as root if it is not already there, and ClearPing cannot create
> its database. Startup stops and the log gives the command that fixes it, run
> on the host next to the Compose file: `sudo chown -R 1000:1000 ./data`. A
> named volume, as in the `docker run` examples, is created writable and does
> not need this. A folder shared from Windows or macOS into Docker Desktop, and
> some network drives, cannot hold a PostgreSQL database at all: use a named
> volume there.

## Installing it as an app

ClearPing can be installed to a phone's home screen, or as a desktop app, and
then opens in a window of its own without the browser around it.

On a phone or tablet it offers this itself, in a card along the bottom of the
screen, the first time it is opened. Dismissed, the card does not come back on
that device; the browser's own menu still installs it:

- **Android (Chrome):** the card's *Install* button, or menu → *Add to Home
  screen* → *Install*.
- **iPhone and iPad (Safari):** *Share* → *Add to Home Screen*. iOS gives a
  page no way to do this for you, so there the card says where to tap.
- **Desktop (Chrome, Edge):** the install icon at the end of the address bar.
  No card is shown.

> [!IMPORTANT]
> **Android and desktop need HTTPS.** Browsers only offer to install a site, and
> only run the part that works offline, on a secure address: `https://`, or
> `localhost` on the machine itself. Reached as `http://192.168.1.10:3000` the
> app works exactly as it does in a tab, but there is no *Install*, only a plain
> shortcut, and on Android the card says so instead of offering. Put it behind a reverse proxy with a certificate,
> or a tunnel that provides one ([Behind a reverse proxy](reverse-proxy.md)).
> iOS adds it to the home screen over plain HTTP as well.

![ClearPing on a phone: the Overview](screenshots/phone.jpg)

Installed, the app still needs the server: every reading is fetched live, and
none are kept on the device. When the server cannot be reached it says so on a
page of its own, and reloads by itself once the server answers.

What makes it installable, for anyone changing it:

- `src/app/manifest.ts` is the name, colours and icons, served as
  `/manifest.webmanifest`.
- `public/icons/` holds the icons. The two `.svg` files are the drawings the
  `.png` files were made from; `icon-maskable` has the margin Android needs to
  crop it to the launcher's shape.
- `src/app/_components/shell/install-prompt.tsx` is the card, and
  `use-install-prompt.ts` beside it decides whether there is anything to
  offer on the device in hand.
- `public/sw.js` is the service worker and `public/offline.html` the page it
  shows. It caches that page and nothing else, on purpose: a stored copy of
  the dashboard would show old readings as if they were current. It is only
  started in a production build.

## Versions

Every release has a number of its own, `MAJOR.MINOR.PATCH`, and a GitHub
release `v1.2.3` listing what changed. The image is tagged with it
(`ghcr.io/adamg100/clear-ping:1.2.3`) beside `:latest`; to stay on one
version, or go back to an earlier one, run its tag instead of `:latest`. A
minor release adds something new; a major one needs you to do something before
updating, and its patch notes say what.

The dashboard shows the version it is running as **Patch notes**, under Help
in the sidebar, and every quarter of an hour asks the registry what
`:latest` is (and again when you come back to a page left open):

- the version in **green** is the latest;
- when a newer one has been published, a notice under the name says which
  ("v0.15.0 is available") and opens the patch notes;
- **Updated to …, reload** under the name means the server has been updated
  while the page was open.

The version badge, or that notice, opens the **patch notes**: a timeline of
every release, newest first, each with when it came out, how many new things
and fixes it has, and the one you are running marked. Each change is marked
as new, a fix, or something to do before updating, which stands out. At the
top it says where your server stands (on the latest version, or which newer one
is out, with the command to update ready to copy), the notes can be searched
or narrowed by kind, and on a wide screen the versions are listed down the
side. The notes are the commit messages of each release, written for someone
running ClearPing, and a build carries the notes up to its own version, so a
newer version's notes can be read after updating to it. `GET /api/release-notes`
answers the same as JSON.

`GET /api/version` answers the same as JSON. The registry is asked without any
credentials, because the image is public. Turn off **Check for updates** under
Settings → Privacy, or set `CLEARPING_UPDATE_CHECK=off`, to
never ask, and a build made by hand, not by CI, calls itself a development
build and is not compared with anything.

## Upgrading

Pull the new image and recreate the container. Nothing else is needed:

```bash
docker pull ghcr.io/adamg100/clear-ping:latest
docker rm -f clearping
docker run -d --name clearping -p 3000:3000 -v clearping-data:/data ghcr.io/adamg100/clear-ping:latest
```

or, with Compose, `docker compose pull && docker compose up -d`.

The database stays where it is, in the volume or the directory mounted at
`/data`, and the new version brings it up to date when it starts. Running from
source is the same: pull, install, start.

**From version 1 to version 2** it also moves everything from SQLite to
PostgreSQL, by itself. [The database](database.md#coming-from-a-version-with-sqlite)
says how long that takes, how much disk space it needs, and how to go back.

How an upgrade works, for when it matters:

- **It happens at start, before anything is probed.** The database records
  which changes it has had, and every change newer than that is applied once,
  in order. The log says which. Meanwhile any page you open shows what is being
  done and how far through it is, and moves on to the page you asked for when it
  is done. The API answers `503` with `Retry-After` until then, and the health
  check stays healthy so the container is not restarted part-way. Afterwards,
  **Settings, Maintenance, Database upgrades** lists each upgrade: when, from
  which version to which, how long it took and what it did.
- **Each change is all or nothing.** It runs inside a transaction. If one
  fails, the database is left exactly as it was and ClearPing stops with the
  error, rather than running against a database in a shape it does not expect.
- **With a separate prober**, either may get there first. The other waits for
  it and finds nothing left to do.
- **Going back to an older image** within version 2 works: it starts, and logs
  that the database is newer than it understands. It will not see things that
  only exist in the newer shape.

For anyone changing the schema: add an entry to `MIGRATIONS` in
`src/lib/db/schema.ts`. Entries already in the list are never edited, since
databases that have run them will not run them again. The changes from the
time of SQLite are in `src/lib/db/sqlite/`, and nothing is added to them;
`src/lib/db/sqlite/import.test.ts` opens a database in the oldest shape there
is and checks that everything survives the trip.

## Maintenance

**Settings → Maintenance** (admins only) checks that what ClearPing keeps is in
order and clears out what no longer belongs.

![The maintenance settings, with the steps of a run and its schedule](screenshots/maintenance.jpg)

A run goes through these steps, in order:

1. **Check the database** for damage: every table is read from end to end, and
   what is on the disk compared with the checksums it was written with.
2. **Groups and their saved order**: a group a monitor is in is restored if it
   went missing, and the saved position of a group that is gone is dropped.
3. **Monitors marked as measured in the future**: a clock that was wrong and then
   corrected leaves a last-probe time that is still to come, and the monitor is
   not probed until it arrives. They are made due now.
4. **Readings and routes past their retention**
   (`CLEARPING_RETENTION_DAYS`).
5. **Database upkeep**: makes the space of deleted rows free to use again, and
   refreshes the statistics queries are planned by. With **Reclaim disk space**
   on, a table that is at least a fifth empty (and 20 MB) is also written again to
   give the space back to the disk. That is off by default: nothing can write to a table
   while it is done, so probes wait, and it needs room for a second copy.
6. **Reading scheduler**: reloads its list, so what is probed is what is in the
   database.

Each step stands alone: one that fails is reported and the rest still run.

**Run now** is safe at any time: probing carries on while it runs. Each step
spins while it runs and then says how it went (nothing to do, fixed, skipped,
or a problem), with a progress bar above, and the run carries on in the
background if you leave the page. A notification says when it has finished:
passed, passed with a warning (the report could not be sent), or found a
problem. The last runs are listed.

It also runs on a schedule, **every Sunday at 03:00** by the server's clock
unless you change it (a schedule you turned off before stays off). Choose daily,
weekly (on any day) or monthly (the first of that day in the month), and the
hour. The report can be sent through one of your [alerts](alerting.md): to
that alert's notification URLs, after every run or only when something was
wrong.

## Configuration

Every setting is an environment variable, and all are optional. The full list
is in [Configuration](configuration.md); running from source,
[.env.example](../.env.example) has them with notes.

## Development

Running it from source for changing it, and the tests, are in
[Contributing guide](../CONTRIBUTING.md).
