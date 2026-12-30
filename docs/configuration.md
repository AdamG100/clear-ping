# Configuration

Every setting that is an environment variable, and all of them are optional.
With Docker, pass them with `-e` or under `environment:`. Running it from
source, [.env.example](../.env.example) has them with notes.

| Variable | Default | Purpose |
|---|---|---|
| `TZ` | unset (each viewer's own) | The time zone every time is shown in, as an IANA name such as `Europe/London`: charts, tables, alerts and when maintenance runs. Unset, the page shows each person their own time and the server keeps UTC |
| `CLEARPING_ALLOWED_HOSTS` | unset | Comma-separated hostnames ClearPing answers to, such as `ping.example.com`; a request for another name is refused. Unset, IP addresses, `localhost` and private names are answered, and a public domain only with sign-in on ([Before anyone can reach it](security.md#before-anyone-can-reach-it)) |
| `CLEARPING_TRUST_PROXY` | `0` | How many reverse proxies in front of ClearPing add to `X-Forwarded-For` (`1` for one). Without it the header is ignored ([Behind a reverse proxy](reverse-proxy.md)) |
| `CLEARPING_BUILTIN_POSTGRES` | `true` | `false` keeps everything on a PostgreSQL server of your own, instead of the one that comes with ClearPing ([Using your own server](database.md#using-your-own-server)) |
| `CLEARPING_POSTGRES_HOST`, `_PORT`, `_DATABASE`, `_USER`, `_PASSWORD`, `_SSL`, `_SSL_CA` | unset | How to reach that server. Only the host and the password are needed ([the list](database.md#using-your-own-server)) |
| `CLEARPING_DB_PATH` | `./data/clearping.db` (`/data/clearping.db` in the image) | Where the SQLite database of version 1 is, to be moved. The built-in PostgreSQL keeps its files in a folder called `postgres` beside it |
| `CLEARPING_POSTGRES_BIN` | unset | The folder PostgreSQL's programs are in, when ClearPing cannot find them. The image does not need it ([Without Docker](database.md#without-docker)) |
| `CLEARPING_RETENTION_DAYS` | `90` | Days of readings to keep; `0` keeps everything ([How long readings are kept](database.md#how-long-readings-are-kept)) |
| `CLEARPING_SUMMARY_DAYS` | unset | Days back to keep the hourly and daily summaries of readings that are no longer kept themselves; `0` keeps them for good ([Years of history](database.md#keeping-years-of-history-in-little-space)) |
| `CLEARPING_SETUP_CODE` | made at start-up, written to the log | What the first account asks for besides a password. Set it yourself to skip reading the log |
| `CLEARPING_AUTH` | unset | `off` turns sign-in off whatever the dashboard says and lets a new account be made: for getting back in after a lost password ([Locked out](security.md#locked-out)) |
| `BETTER_AUTH_SECRET` | made and kept in the database | What sign-in cookies are signed with. Set it to keep sessions across a replaced database |
| `CLEARPING_EXTERNAL_PROBER` | unset | `1` stops the dashboard scheduling readings, for when `npm run probe` runs as its own process ([Separate prober](running.md#separate-prober-recommended-for-anything-you-rely-on)) |
| `CLEARPING_LOG_READINGS` | unset | `1` logs every reading; otherwise only those that lost something |
| `CLEARPING_MCP_ALLOW_HTTP` | unset | `1` takes an assistant's key over plain HTTP from anywhere, for when a VPN or tunnel does the encrypting ([Connecting an AI assistant](mcp.md)) |
| `CLEARPING_MCP_TOKEN` | unset | The single assistant token from before keys were made in the dashboard. Still works; keys made in Settings are better |
| `CLEARPING_PEERINGDB_API_KEY` | unset | A PeeringDB API key for Routing. Rarely needed ([BGP monitoring](bgp-monitoring.md)) |
| `CLEARPING_UPDATE_CHECK` | on | `off` stops the check for a newer image (also Settings → Privacy) |
| `CLEARPING_APPRISE_BIN` | `apprise` | The Apprise program that sends alerts, when it is not on the `PATH` ([Where Apprise comes from](alerting.md#where-apprise-comes-from)) |
| `CLEARPING_DEV_USER` | unset | `off` stops `npm run dev` signing every page in as a `dev` admin |

A [probe agent](probe-agents.md#settings) has settings of its own.
