# What ClearPing does

A self-hosted network monitor in the spirit of Smokeping. It measures your
hosts, websites, DNS and game servers on a schedule, from your own network and
from probe agents anywhere else, keeps the history in PostgreSQL, and
draws latency as a spread rather than a single line, so a path that is merely
slow looks different from one that is unstable.

![The overview: one monitor not answering, a probe agent offline, and the last 24 hours](screenshots/overview.jpg)

## What it does

- **Six kinds of check.** ICMP ping, ARP, TCP connect, game server query,
  HTTP(S) request and DNS lookup. Paste a host, `host:port` or a URL and the
  right one is picked. ([What each one measures](automatic-probing.md))
- **Latency as a distribution.** Each reading sends several packets; the chart
  shows where they clustered and how far the outliers reached, with packet loss
  on its own strip underneath. A spike to a second among 20 ms readings gets a
  band of its own along the top instead of flattening the rest.
- **An overview.** What is wrong right now, how the last 24 hours went, and
  every monitor that had trouble, with where the fault probably lay: only that
  monitor, your own network, or out on the internet. ([The overview](overview.md))
- **Measure from anywhere.** A probe agent is a small program on another
  machine, such as a VPS in another country, that takes readings from there.
  The dashboard connects to it over an encrypted, pinned link, through a
  tailnet or the internet. ([Probe agents](probe-agents.md))
- **Game servers.** Steam's server query (CS2, Rust, ARK, Valheim…),
  Minecraft Java and Bedrock, and FiveM, with the server's name, map and
  players. For games that answer no query, such as Call of Duty, it times the
  server's replies to a closed port instead. **Game Server Ping** pings a
  game's regions (Valve's relays, Epic's endpoints, Amazon GameLift's beacons)
  from every probe at once. ([Game Server Ping](game-server-ping.md))
- **DNS through several resolvers.** Ask Cloudflare, Google, Quad9 or your own
  resolver, over plain DNS, DNS over TLS or DNS over HTTPS, and see what each
  answered and how fast.
- **Packet loss analysis.** Whether loss is sporadic, in bursts or sustained,
  the hour of day it peaks, which other monitors lost packets at the same time,
  and the likely source: your local network, your ISP, or the monitor's path.
- **Alerts** to anything [Apprise](https://github.com/caronc/apprise) can
  notify: Discord, Slack, Telegram, email, ntfy, webhooks and over a hundred
  more. An alert can trace the route at the moment it fires, which is often
  the only time a broken path can be seen. ([Alerting](alerting.md))
- **Routing.** Watch your own IP prefixes in BGP, as RIPE RIS's route
  collectors see them, and be told when the way the world reaches them changes.
  ([BGP monitoring](bgp-monitoring.md))
- **IPv4 and IPv6**, nested groups, comparison charts, certificate expiry,
  traceroute on demand, and share links that copy monitors from one ClearPing
  to another.
- **Accounts and roles.** Admins, editors and viewers; authenticator apps and
  passkeys; single sign-on through any OpenID Connect provider such as
  Authentik; and API keys for scripts and assistants. ([Security](security.md))
- **Ask an AI assistant.** ClearPing is an MCP server. Give Claude, or any
  assistant that speaks MCP, its address and ask "gather the logs so I can
  report this to my ISP". ([Connecting an AI assistant](mcp.md))
- **Privacy.** Hide IP addresses and host names on screen, from viewers or
  from everyone, and from AI assistants.
- **Phone to wall display.** The layout follows the screen, and it installs to
  a home screen as an app on Android and iOS.
- **Nothing else to run.** One container with the database in it, or a
  PostgreSQL server of your own if you would rather. Images for x64 and 64-bit ARM (Raspberry Pi 4 and 5).

## Screenshots

Everything in these is made-up demo data.

![The Monitors page: every monitor in a table, in its groups](screenshots/monitors.jpg)

**Monitors**, in groups, with how each is doing.

![A monitor's page: median, loss and jitter, with the latency spread underneath](screenshots/target.jpg)

**A monitor**, measured from three probes.

![Four monitors on one chart over 24 hours, with the evening slowdown on every line](screenshots/group-comparison.jpg)

**A group compared** on one chart.

![A day of response times with one spike to over a second in a band along the top](screenshots/spikes.jpg)

**A spike** gets a band of its own.

![A CS2 server's page, with its name, players, map and version](screenshots/game-server.jpg)

**A game server** and what it says about itself.

![The Add monitor page, with a card for each kind of monitor](screenshots/add-target.jpg)

**Adding a monitor**: the address is all it needs.

![The probes settings: three probe agents, two online and one offline](screenshots/probe-agents.jpg)

**Probe agents** and how each is doing.

![The alerts screen, with one alert firing](screenshots/alerts.jpg)

**Alerts**, one firing.

![The alert editor](screenshots/alert-editor.jpg)

**An alert** being edited.

![The share dialog, with every monitor ticked](screenshots/share.jpg)

**Sharing** monitors as a link or a file.

![The accounts page, with an admin, an editor and two viewers](screenshots/accounts.jpg)

**Accounts** and their roles.

![The privacy settings](screenshots/privacy.jpg)

**Privacy**: what is shown, kept and asked.

![The maintenance settings, with the steps of a run and its schedule](screenshots/maintenance.jpg)

**Maintenance** and its schedule.
