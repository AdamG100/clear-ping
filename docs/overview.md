# The overview

New to the words ClearPing uses? They are [at the end of this page](#words-used-throughout).

**Overview**, the first page in the sidebar, is where ClearPing opens: the whole
network at a glance. It runs from what matters most to what matters least, and
every problem on it is one click from the monitor it was on.

![The overview, with one monitor not answering and a probe agent offline](screenshots/overview.jpg)

## What is on it

Blacklist checks are not on it: they are about sending reputation, not uptime,
and have their own page, **Blacklists** in the sidebar (see
[the Blacklist section of the monitors guide](monitors.md#blacklist)).

- **A summary** under the title: how many monitors are measured by the local probe
  and from probe agents, and how many are paused. If anything is wrong, a card
  under it says so, and which monitors.
- **Four figures.** *Answering now* (of the monitors being probed), *Up all
  day* with the average uptime, *Outages, last 24h* with the longest, and
  *Alerts firing*.
- **Last 24 hours.** A strip of quarter hours: green when every monitor probed
  in it answered, amber when a monitor lost packets, queries or requests for
  10 minutes or more, red when one got no reply at all, and grey when nothing
  was probed. A stray lost packet does not colour it. Each colour comes from a
  problem listed under it, so clicking a red or amber stretch always lists who
  had trouble then.
- **Problems in the last 24 hours.** Every monitor that had trouble, whether it
  stopped answering or lost packets, why, for how long, how many times, and
  where it stands: *Down* or *Degraded* while it is still going on, which
  come first; *Recovering* once the monitor's latest reading is good again,
  while the day is read again to confirm it; and *Recovered* once it is over.
  Each row says the group the monitor is in. The first two are in view and
  the rest are one press away, under *N more problems*. A probe agent that
  could not be reached has a row of its own, listing its monitors: they took
  no readings meanwhile, so they are not counted as down. Filter by *Not
  answering* or *Losing packets*. Click one to go to that monitor.
- **One probe is not the monitor.** A monitor measured from several probes
  has a problem only when more than half of the probes taking readings at the
  time had it, the same rule its status goes by. One probe agent losing a few
  packets while the others get through is that probe's own trouble: it is
  left out, and counted under the list.
- **Your groups**, each as a tile with how many of its monitors are online and
  its uptime today, and how many monitors there are of each kind.
- **Where readings are taken from.** This server and each probe agent, with
  how it is doing, how many monitors it probes and when it was last seen.
- **Routing**, while BGP monitoring is on: the prefixes watched and how each
  stands ([BGP monitoring](bgp-monitoring.md)).

## Where the fault lay

When the line goes down, twenty monitors each have an outage at 12:49, and a
list of twenty outages hides the one thing worth knowing: it was one fault. So
problems that start within a couple of minutes of each other, among monitors
probed from the same place, are one event, and the event says where the fault
probably lay, from what else was answering at the time:

| Says | When |
|---|---|
| *Likely your own network: something inside it went down too* | A monitor on a private address, or a local name, was among them |
| *Only this monitor: everything else probed from here kept answering* | One monitor went wrong while others being probed from the same place did not |
| *Out on the internet: N other monitors went too, while your own network kept answering* | Several monitors failed, and a monitor inside your own network answered throughout |
| *Along with N other monitors probed from here* | Not enough was being probed from that place to say |

For a monitor probed from a probe agent, "here" and "your own network" are that
agent's: the same judgement, made from where it is.

The problems themselves are found the way the AI assistant's report finds them
([Connecting an AI assistant](mcp.md)).

> [!TIP]
> The judgement of where the fault lay is only as good as
> what is monitored. Add your router as a monitor as well as addresses beyond it,
> and the Overview can tell a fault inside your network from one outside it.

## What is left out

- A spell of packet loss shorter than ten minutes is counted, not listed: a few
  dropped packets now and then are ordinary.
- A closed-port game server check that has never had an answer is left out: all
  it has done is fail, which says nothing about its server.
- A paused monitor is not probed, so it is not counted as answering or not.
- Blacklist checks are not in the uptime, latency or charts. They have a
  **Blacklists** panel of their own, shown while you have any: how many checks are
  listed (or *All clean*), each listed check with the lists it is on, and, with a
  Microsoft SNDS key set, how many addresses are on its lists. A check that has not
  been read yet is *not checked yet*, not clean.

## API

`GET /api/overview` answers the same as JSON: each monitor's uptime, the events
with where each fault lay, and how many monitors were watched, down and losing
packets in each quarter of an hour. What is going on right now is in
`GET /api/monitors?packetLoss=true`, which the Monitors page uses too.

## Words used throughout

The same word means the same thing everywhere in ClearPing, in the dashboard,
these guides and what an assistant is told.

| Word | What it is |
|------|------------|
| **Monitor** | One thing that is measured: an address, a web page, a game server, a DNS lookup. It has a name, a method, an interval, and sits in a group. The API and the assistant tools call it a monitor too; they called it a *target* before, and still take that name. |
| **Probe** | A place readings are taken from. A monitor can be measured from one or from several. |
| **Probe agent** | A small ClearPing program on another machine that takes readings from there. It has nothing to do with AI agents. |
| **Local probe** | The probe that is the machine the dashboard runs on. Always there, and called *Local probe* until you name it (Settings, Probes). |
| **Dashboard** | ClearPing itself: the web app you open, and what runs the local probe. |
| **Group** | A folder of monitors, which can sit inside another. |
| **Reading** | One measurement of a monitor from one probe: how many packets came back and how fast. A chart's point is a reading, or an average of several. |
| **Alert** | A condition on monitors, and where to say so when it holds. |
