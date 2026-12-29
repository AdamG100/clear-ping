# ClearPing

A self-hosted network monitor in the spirit of Smokeping. It measures your
hosts, websites, DNS and game servers on a schedule, from your own network and
from probe agents anywhere else, keeps the history in PostgreSQL, and
draws latency as a spread rather than a single line, so a path that is merely
slow looks different from one that is unstable. It also sends alerts, watches
your routes in BGP, and can be asked questions by an AI assistant. One
container, with the database in it; images for x64 and 64-bit ARM.

[![Latest release](https://img.shields.io/github/v/release/AdamG100/clear-ping)](https://github.com/AdamG100/clear-ping/releases)
[![Docker image](https://img.shields.io/badge/image-ghcr.io%2Fadamg100%2Fclear--ping-blue)](https://github.com/AdamG100/clear-ping/pkgs/container/clear-ping)

![The overview: one monitor not answering, a probe agent offline, and the last 24 hours](docs/screenshots/overview.jpg)

- [Quick start](#quick-start)
- [First steps](#first-steps)
- [Upgrading](#upgrading)
- [Documentation](#documentation)
- [Contributing](#contributing)

## Quick start

### Docker

```bash
docker run -d --name clearping --restart unless-stopped \
  -p 3000:3000 -v clearping-data:/data \
  ghcr.io/adamg100/clear-ping:latest
```

Open `http://<this machine>:3000`. The image has everything ClearPing uses:
the dashboard, the scheduler that takes readings, PostgreSQL, `ping`,
`traceroute` and Apprise. Keep the volume: the database lives in `/data`, and
without a volume the history goes when the container does. To keep it on a
PostgreSQL server of your own, see
[docs/database.md](docs/database.md#using-your-own-server).

### Docker Compose

```bash
curl -o compose.yaml https://raw.githubusercontent.com/AdamG100/clear-ping/main/compose.example.yaml
mkdir -p data && sudo chown -R 1000:1000 data
docker compose up -d
```

[compose.example.yaml](compose.example.yaml) publishes port 3000 and keeps the
database in `./data`. The container runs as uid 1000, which is why the folder
is handed over first.

### Behind a reverse proxy

To reach ClearPing from outside your network, or install it as an app, serve
it over HTTPS. [docs/reverse-proxy.md](docs/reverse-proxy.md) has it step by
step for **Caddy**, **nginx** (and Nginx Proxy Manager), **Traefik**,
**Cloudflare Tunnel** and **Tailscale**. Whichever you use, set two things on
the container:

```yaml
CLEARPING_ALLOWED_HOSTS: ping.example.com   # the name it is reached at
CLEARPING_TRUST_PROXY: 1                    # one proxy in front
```

### Without Docker

Needs Node.js 26.12.1 or newer, PostgreSQL 14 or newer (installed is enough:
ClearPing runs its own copy, see
[docs/database.md](docs/database.md#without-docker)), and `ping` and
`traceroute` (`tracert` on Windows) on the machine.

```bash
git clone https://github.com/AdamG100/clear-ping.git
cd clear-ping
npm install
npm run build
npm start
```

For anything you rely on, run the scheduler as its own process so restarting
the dashboard leaves no gap in the readings; see
[docs/running.md](docs/running.md#separate-prober-recommended-for-anything-you-rely-on).
Alerts need Apprise: `pip install "apprise[all-plugins]"`.

## First steps

1. **Create the first account.** The dashboard asks for it the first time it
   is opened. Besides a password it asks for a setup code, so that whoever
   reaches a new install first cannot take it over:

   ```bash
   docker logs clearping 2>&1 | grep -i "setup code"
   ```

2. **Turn sign-in on** under Settings (**Settings** in the sidebar) →
   **Access**. Until then anyone who can reach ClearPing can use all of it,
   including the passwords in your alerts' notification URLs. If it never
   leaves your own network you can say so instead, and the prompt goes away.
3. **Add a monitor.** **Monitors** → **Create monitor**: type an
   address and press Enter. Your router and something beyond it, such as
   `1.1.1.1`, are a good start: together they show whether a fault was inside
   your network or outside it.
4. **Make an alert.** **Alerts** → **New alert**, tick the monitors it
   watches, and paste where it should go, such as
   `discord://webhook_id/webhook_token`. **Send test** checks it.
5. **Measure from somewhere else** (optional). Settings → **Probes** → **Add
   probe agent** gives a Docker command or a one-line Linux install to run on
   another machine. See [docs/probe-agents.md](docs/probe-agents.md).

## Upgrading

```bash
docker compose pull && docker compose up -d
```

or, with `docker run`, pull the image, remove the container and run the same
command again. The database is brought up to date by itself and history is
kept. **From version 1 to 2** it is also moved from SQLite to PostgreSQL, by
itself: [docs/database.md](docs/database.md#coming-from-a-version-with-sqlite)
says how long that takes and what to change if you back up the file. Going back to an older version, and what the patch notes show, are in
[docs/running.md](docs/running.md#upgrading).

## Documentation

Everything else is in the guides: what ClearPing does, every kind of check,
alerts, probe agents, routing, accounts and sign-in, the AI assistant, the API
and every setting. They are part of ClearPing, for the version you are
running: open **Documentation** in the sidebar, or `/docs` on your server. They
need no sign-in. The same files are in [docs/](docs/).

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md)
says how to run it from source, run the tests, and write a commit message
that becomes a good patch note.

Built with Next.js, React, TypeScript, Tailwind CSS, PostgreSQL and
[Better Auth](https://www.better-auth.com), with
[Arc UI](https://uiarc.dev) components.
