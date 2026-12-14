# API

Everything the dashboard does goes through this HTTP API, so a script can do
anything the dashboard can. A monitor measured from several probes has
`probes` (a list of probe ids, with `local` for the dashboard's own), and
`probeAgentId` is its first.

Who may call it is set under Settings → Access. With sign-in on, every call
needs a signed-in account or a key, sent as `Authorization: Bearer <key>` (or
`X-API-Key`); a read-only key can only `GET`. To leave looking open and ask for
an account or a write key only to change things (`POST`, `PUT`, `PATCH`,
`DELETE`), turn on **Require sign-in or a key to change anything**. A web page
on another site can call the API from a browser only if you list its address
there (CORS), and then it must send a key. A key can expire after a chosen
number of days, or not at all. Re-roll, under Settings → Keys, makes a new one
in its place and stops the old one at once. See
[The API and who may call it](security.md#the-api-and-who-may-call-it).

| | |
|---|---|
| `GET /api/monitors` | Every monitor; `?packetLoss=true` adds latest readings, recent traces, the groups and their order |
| `POST /api/monitors` | Add a monitor |
| `POST /api/monitors/import` | Add several at once (`{ monitors: [...] }`, each optionally with `probes`: probe names); all are checked first, and none is added if one is wrong. Answers `missingProbes`, the names no probe here has |
| `DELETE /api/monitors` | Delete several at once (`{ ids: [...] }`), each with its history |
| `GET`, `PATCH`, `DELETE /api/monitors/:id` | Read, change (including pause and group) or delete one |
| `POST /api/monitors/:id/probe` | Measure it now (`?probe=` from one probe, `?probes=all` from every one) |
| `GET /api/monitors/merge`, `POST /api/monitors/merge` | Monitors set up once for each probe, and putting them together (`{ keep, merge: [...] }`) |
| `GET /api/monitors/:id/measurements` | Its readings, bucketed for a chart (`?hours=` or `?start=&end=`) |
| `GET /api/monitors/:id/loss` | Its packet loss analysis over the same period: pattern, hour of day, other monitors that lost packets at the same time, likely source (`&tz=` for the hours) |
| `GET /api/monitors/:id/network` | Who runs the address it is measured at: its network (ASN and registered name) and the internet exchange it is on (`?probe=&family=`); nothing while Settings → Privacy has looking it up off, or for a private address |
| `GET`, `POST /api/monitors/:id/traceroute` | Its saved routes; trace it now, over `{"family": "ipv4" \| "ipv6" \| "both"}` if given |
| `DELETE /api/monitors/:id/traceroute` | Delete one saved route (`?trace=id`) or all but the newest (`?older=1`) |
| `PUT /api/monitors/reorder` | Save the order of monitors or of groups |
| `GET /api/monitors/reorder` | The saved order of the groups |
| `POST /api/groups` | Make a group (`{ group }`, a path such as `Home/Network`) |
| `PUT /api/groups` | Rename a group or move it inside another (`{ from, to }`) |
| `DELETE /api/groups` | Delete a group (`{ group }`); what was in it moves up a level |
| `PATCH /api/groups/probe` | Add and take off probes across a group (`{ group, add, remove }`), leaving each monitor's others |
| `PATCH /api/groups/resolvers` | Which probes ask which DNS resolvers across a group (`{ group, changes: [{ protocol, server, probe, asked }] }`) |
| `GET /api/compare` | The same period of several monitors (`?monitors=id,id`; `&probes=all` draws a line for each probe of each monitor, `&probe=id` moves them to one probe, and `?series=id:probe,…` names the lines exactly); `&split=resolver` gives a DNS monitor's resolvers a line each (`&family=4` or `6` for one side of a monitor on both) |
| `GET`, `POST /api/alerts` | Every alert; make one |
| `PATCH`, `DELETE /api/alerts/:id` | Change or delete one |
| `GET /api/alerts/:id/events` | Its history: each fire and clear, and why |
| `POST /api/alerts/:id/test` | Send its notification URLs a test message |
| `DELETE /api/alerts/:id/traces` | Delete the routes this alert traced; ones traced by hand or by another alert are kept |
| `GET /api/probe-agents` | The probe agents monitors can be probed from, and whether each can be reached. A monitor's `probeAgentId` says which it uses (`null` for the local probe), and is set the same way in `POST` and `PATCH /api/monitors` |
| `/api/security/probe-agents/…` | Add, change and remove probe agents, connect to one (`…/:id/connect`) and make it a new token (`…/:id/token`); admins only ([Probe agents](probe-agents.md)) |
| `GET /api/bgp` | BGP monitoring: whether it is on, the connection to RIS Live, and every watched prefix with how it stands ([BGP monitoring](bgp-monitoring.md)) |
| `GET /api/bgp?view=history&id=...&days=1` | Per-prefix visibility, withdrawals and upstream counts for 1, 7 or 30 days |
| `GET /api/bgp?view=validation` | RPKI results for current effective announcements |
| `GET /api/bgp?view=network&asn=...` | Announcements, neighbours and PeeringDB profile for a probe ASN or watched origin |
| `GET /api/bgp?view=events` | Recent changes and updates, optionally filtered by watched prefix ID with `id` |
| `GET /api/bgp?view=handovers` | How each probe's network hands traffic on towards every watched prefix: an exchange, a PNI or transit |
| `GET /api/bgp?view=performance&id=...` | Monitor readings by probe for 15 minutes either side of `at` (epoch milliseconds, defaults to now) |
| `POST`, `PUT /api/bgp` | Watch a prefix (`{ resource, label? }`, a prefix or an IP address); turn monitoring on or off (`{ enabled }`, admins only); set your own network (`{ homeAsns: [64500] }`); confirm a PNI between two networks, or take that back (`{ pni: { from: 64500, to: 64501, confirmed: true } }`) |
| `GET /api/bgp/lookup?resource=` | What watching an address or prefix would watch: the announced prefix that holds it, who announces it, and the announced prefixes around it |
| `GET`, `POST`, `PATCH`, `DELETE /api/bgp/:id` | One watched prefix in full, with every update and how your network reaches it; trace into it now from the local probe and each probe agent (`POST`); rename it (`{ label }`) or take how it is carried now as normal (`{ acceptNormal: true }`); stop watching it |
| `GET /api/overview` | The last 24 hours for the Overview: each monitor's uptime, the events with where each fault lay, and how many monitors had trouble in each quarter of an hour |
| `GET /api/scheduler/status` | Whether the scheduler is running and when each monitor is next due |
| `POST /api/scheduler/start` | Start the scheduler if it has stopped; refused (`409`) where a separate process does the probing (`CLEARPING_EXTERNAL_PROBER=1`) |
| `GET /api/game-ping` | The games Game Server Ping knows; `GET /api/game-ping/:game` one game's regions ([Game Server Ping](game-server-ping.md)) |
| `GET /api/game-ping/:game/test?region=&probe=` | Ping one region of a game from one probe. Only the regions in the list can be reached this way, and nothing is kept |
| `GET /api/health` | Whether the server is up; open even with sign-in on |
| `GET`, `POST /api/heartbeat/:token`, `…/:token/start`, `…/:token/fail` | A cron job reporting in, in the monitor's own URL; open without sign-in, with the token as the key. `Not found` for any token that is wrong ([Cron job URLs](security.md#cron-job-urls)) |
| `GET`, `POST /api/targets/:id/heartbeat` | A cron job monitor's token, and a new one in its place (the old URL stops working at once); only for an account that may change things, or a key that may write |
| `POST /api/auth/login`, `/register`, `/logout`; `GET /api/auth/status` | Signing in and out ([Security](security.md)) |
| `POST /api/auth/password-reset` | A forgotten password: the primary account's code from the server log, or the code in a password link ([Forgotten password](security.md#forgotten-password)) |
| `POST /api/auth/two-factor`, `/passkey` | The code after a password, and signing in with a passkey ([Second factors](security.md#second-factors)) |
| `/api/security/…` | Sign-in switches, keys, accounts and their roles (`PATCH /api/security/users/:id`), another account's password or a password link for it (`…/users/:id/password`, `…/users/:id/link`), single sign-on, the activity record, and your own second factors (`/api/security/me`); signed in only, and most of it for admins ([Roles](security.md#roles)) |
| `POST /api/security/keys`, `POST …/keys/:id/reroll`, `DELETE …/keys/:id` | Make a key (`{ name, access: "read" \| "write", expiresInDays? }`), make a new one in its place, or revoke one. The key is in the answer once and never again ([Keys](security.md#keys)) |
| `GET /api/security/activity` | Who changed what, newest first (`?limit=&before=`) ([Activity](security.md#activity)) |
| `PUT /api/security/password` | Change your own password (`{ current, password }`); signs you out everywhere else |
| `PUT /api/security/sso`, `POST …/sso/test`, `DELETE …/sso/link` | Set up single sign-on, check an issuer can be reached, and stop your own account signing in through it ([Single sign-on with Authentik](security.md#single-sign-on-with-authentik)) |
| `PATCH /api/security/probes/local`, `…/probes/heartbeat`; `GET`, `PATCH …/probes/places` | Name the local probe (`{ name }`), how long a probe agent may be silent before it counts as offline (`{ offlineAfterMinutes }`, 1 to 60), and where each probe is (`{ probe, region?, network? }`), which alerts use to ask for a problem seen from several places |
| `GET /api/auth/sso/start`, `/callback` | Signing in with Authentik or another OpenID Connect provider |
| `POST /api/auth/sso/logout` | Where the provider says someone signed out there (back-channel logout) |
| `GET`, `PUT /api/privacy` | The privacy settings, and whether addresses are hidden from whoever asks; changed by admins only ([Privacy](security.md#privacy)) |
| `GET`, `PUT`, `POST /api/maintenance` | The maintenance schedule, its last runs and any run under way; change the schedule (`PUT`) or run it now (`POST`); admins only ([Maintenance](running.md#maintenance)) |
| `GET /api/release-notes` | What changed in each version up to the one running, newest first |
| `GET /api/version` | The version, commit and build time running, the same for the newest published image, and whether that is an update |
| `GET /api/upgrade`, `POST /api/upgrade/retry` | What opening the database is doing while it is upgraded, and trying again after it failed; open without signing in, since nobody can sign in until it is done |
| `GET /api/upgrade/history` | The upgrades this database has had: when, from which version to which, and how long each took |
| `POST /api/mcp` | The MCP server an AI assistant connects to; `GET /api/mcp/info` says whether it asks for a token |

## Names from before

The API used to call a monitor a *target*, and still takes the old names, so
a script written against them keeps working:

- `/api/targets/…` answers exactly as it always has, with the old names in
  its JSON (`targets`, `targetId`). `/api/monitors/…` is the same with
  monitor names, and is the one to use.
- Everywhere else, such as alerts and comparisons, either name is taken
  (`monitorIds` or `targetIds`, `?monitors=` or `?targets=`), and the answer
  has both: each `target…` field with a `monitor…` copy beside it.
