# The database

ClearPing keeps everything (monitors, readings, routes, alerts, accounts and
settings) in PostgreSQL. The Docker image has PostgreSQL in it, so there is
nothing to install or set: it is started and stopped with the dashboard, keeps
its files in the volume at `/data/postgres`, and cannot be reached from outside
the container.

Two things are up to you: whether to use a [PostgreSQL server of your
own](#using-your-own-server) instead, and [how long readings are
kept](#how-long-readings-are-kept).

## Coming from a version with SQLite

Up to version 1 the database was one SQLite file, `/data/clearping.db`. The
first start of version 2 moves all of it to PostgreSQL by itself. Update the way
you always do; you do not have to change any settings.

- **What you see.** Any page you open shows **Moving your data to PostgreSQL**,
  with each step, how far through it is and about how long is left. It then
  goes on to the page you asked for. Nothing is measured until it is done.
- **How long it takes.** A few seconds for a small install. Five million
  readings (40 monitors, once a minute, for 90 days) took about two minutes
  on a desktop computer. A Raspberry Pi takes several times as long.
- **Disk space.** It needs about 1.6 times the size of `clearping.db`, plus
  300 MB, free. It checks that first, and changes nothing if there is less.
- **If something goes wrong,** or it is stopped half-way, nothing is lost.
  Everything is moved in one step, checked against what was read, and only then
  kept. Otherwise PostgreSQL is left empty and the next start begins again.
- **The old file stays.** `clearping.db` is left where it is and not used any
  more. Once you are happy with version 2 you can delete it, with
  `clearping.db-wal` and `clearping.db-shm` beside it, for the space.

**Going back to version 1.** Run its image again
(`ghcr.io/adamg100/clear-ping:1.14.13`). It carries on with `clearping.db` as it
was at the moment of the move, so what was measured and changed since is not in
it. To have version 2 move that file again afterwards, delete the `postgres`
folder while ClearPing is stopped.

**What to change if you had set up something around the file:**

- A backup that copied `clearping.db` now copies something that no longer
  changes. See [Backing up](#backing-up).
- Run from source, ClearPing now needs PostgreSQL installed. See [Without
  Docker](#without-docker).

## Using your own server

ClearPing can use a PostgreSQL server you already run, version 14 or newer.
Turn the built-in one off and say how to reach yours:

```yaml
environment:
  CLEARPING_BUILTIN_POSTGRES: "false"
  CLEARPING_POSTGRES_HOST: db.example.net
  CLEARPING_POSTGRES_PASSWORD: change-me
```

| Variable | Default | Purpose |
|---|---|---|
| `CLEARPING_BUILTIN_POSTGRES` | `true` | `false` uses the server below and does not start the built-in one |
| `CLEARPING_POSTGRES_HOST` | none, needed | Its name or address |
| `CLEARPING_POSTGRES_PORT` | `5432` | Its port |
| `CLEARPING_POSTGRES_DATABASE` | `clearping` | The database to use. It is made if it is not there and the user may make one |
| `CLEARPING_POSTGRES_USER` | `clearping` | Who to sign in as |
| `CLEARPING_POSTGRES_PASSWORD` | none, needed | Their password |
| `CLEARPING_POSTGRES_SSL` | `off` | `verify` encrypts the connection and checks the server's certificate. Use it for a server on another machine |
| `CLEARPING_POSTGRES_SSL_CA` | unset | A file with the certificate authority to check it against, when it is not a public one. For a certificate the server made itself, that certificate |

To make the user and the database yourself:

```sql
CREATE ROLE clearping LOGIN PASSWORD 'change-me';
CREATE DATABASE clearping OWNER clearping;
```

Give ClearPing a database to itself, and connect it to the server directly. A
pooler that hands each query a different connection (PgBouncer's transaction
mode) does not work.

With Compose, PostgreSQL can be a service beside it:

```yaml
services:
  clearping:
    image: ghcr.io/adamg100/clear-ping:latest
    environment:
      CLEARPING_BUILTIN_POSTGRES: "false"
      CLEARPING_POSTGRES_HOST: postgres
      CLEARPING_POSTGRES_PASSWORD: change-me
    ports:
      - "3000:3000"
    volumes:
      - ./data:/data
  postgres:
    image: postgres:18
    environment:
      POSTGRES_USER: clearping
      POSTGRES_PASSWORD: change-me
      POSTGRES_DB: clearping
    volumes:
      - ./postgres:/var/lib/postgresql
```

ClearPing waits up to a minute for a server that is still starting.

**Moving to your own server.** An SQLite database in `/data` is moved to
whichever server is set, so set yours before you update to version 2. If you
are already on the built-in PostgreSQL, take a [backup](#backing-up), restore it
into your server with `pg_restore`, and then change the settings. ClearPing
does not copy from one server to another.

## How long readings are kept

Readings, saved routes and the alert history are kept for 90 days. Set
`CLEARPING_RETENTION_DAYS` to keep them for longer or shorter, or to `0` to keep
them for good.

About how much space that takes, for each monitor measured once a minute from
one probe:

| Kept for | Space for each monitor |
|---|---|
| 90 days (the default) | 50 MB |
| 1 year | 200 MB |
| 5 years | 1 GB |

A monitor measured every 5 minutes takes a fifth of that.

### Why long periods are quick to open

Ninety days of a monitor measured once a minute is 130,000 readings. So that a
chart of them does not go through every one, ClearPing summarises each day once,
shortly after it ends (midnight UTC): what every hour and the day as a whole
came to. Charts and comparisons of more than a few days are drawn from those.

Nothing you see is out of date for it. The day that is still going is always
read from the readings themselves, and so is anything not summarised yet.

The first start after updating to a version that does this summarises the
history you already have, in the background. It takes a few minutes, longer on
a Raspberry Pi, and ClearPing works as usual while it does; long periods get
quicker as it goes. The summaries add about 4% to the space the readings take.

Over more than two weeks, the median and where most readings are come from the
summaries too, and are within about 1% of the exact figure. Averages, the
lowest and highest, loss and uptime are always exact.

### Keeping years of history in little space

The summaries are deleted with their readings unless you set
`CLEARPING_SUMMARY_DAYS`, which keeps them after the readings are gone.

```yaml
environment:
  CLEARPING_RETENTION_DAYS: 90     # every reading, for 90 days
  CLEARPING_SUMMARY_DAYS: 1825     # then the summaries, up to 5 years back
```

`0` keeps the summaries for good. One monitor's take about 2.5 MB a year, a
hundredth of what its readings would, and each is written once.

| | Every reading | Summaries |
|---|---|---|
| Charts and comparisons | yes | yes, with a point an hour at most |
| Average, lowest and highest, loss, uptime | exact | exact |
| Median, and where most readings are | exact up to two weeks, then within about 1% | within about 1% |
| Outages, the loss analysis, reports and what an assistant reads | yes | no |

Where more than 90 days are kept, either way, the charts offer 180 days, 1, 2
and 5 years as well, as far as there is history to show.

They start from the readings you have when you turn this on. Turning it off
keeps those whose readings are already gone. To delete some, set a smaller
number.

## Wear on the disk

An SD card or a small SSD wears out by being written to, so ClearPing writes as
little as it can. Readings are gathered in memory, written to PostgreSQL's log
every ten seconds, and put in their place every half an hour. For 40 monitors
measured once a minute that comes to between 150 and 250 MB a day, where
version 1 wrote about 3.5 GB.

The price is that a power cut can lose up to the last half a minute, readings
and changes alike. It does not damage the database, and stopping or updating
the container loses nothing.

To write less still, measure less often, or put `/data` on another disk. With
your own server, these are its settings to make: `synchronous_commit = off`,
`wal_writer_delay = 10s`, `checkpoint_timeout = 30min` and `wal_compression = on`
are the ones that matter.

## Backing up

With the container running:

```bash
docker exec clearping clearping-db pg_dump -Fc > clearping.dump
```

`clearping-db` runs any of PostgreSQL's own programs on the built-in database;
by itself (`docker exec -it clearping clearping-db`) it opens a prompt to ask
it questions. A backup has everything in it, with the passwords in your alerts'
notification URLs, so keep it as safe as the server.

To restore it, into a ClearPing of the same version or a newer one:

```bash
docker exec -i clearping clearping-db pg_restore --clean --if-exists --single-transaction -d clearping < clearping.dump
docker restart clearping
```

Or stop the container and copy the whole of `/data`. A copy taken while it is
running is not one that can be used.

## Without Docker

Running from source, ClearPing starts a PostgreSQL that is installed on the
machine. It looks in `/usr/lib/postgresql`, where Debian and Ubuntu put it, and
on the `PATH`. If yours is elsewhere, set `CLEARPING_POSTGRES_BIN` to the folder
`postgres` and `initdb` are in.

```bash
sudo apt install postgresql        # Debian, Ubuntu
brew install postgresql@18         # macOS
scoop install postgresql           # Windows
```

It makes a database of its own in `./data/postgres` and leaves any other on the
machine alone. PostgreSQL does not run as root, so neither can ClearPing.

The files belong to one major version of PostgreSQL. After upgrading yours from
17 to 18, say, ClearPing says so and does not start. Take a backup first,
delete the `postgres` folder after, and restore it. In the image this does not
come up: its version stays the same.
