# Monitors

A **monitor** is one thing ClearPing measures: an address, a web page, a game
server, a DNS lookup or a port, or waits for: a cron job. Every monitor has a name, a way of checking it,
an interval, and a group on the Monitors page. It is measured from one probe, or from
several (the local probe and any [probe agents](probe-agents.md)). What each
kind of check measures is in [Automatic probing](automatic-probing.md).

## Adding one

**Add monitor** (top right of **Monitors** in the sidebar, or in the quick switcher) first asks what you
want to monitor, with a card for each kind: **Website**, **API**, **Cron job**,
**SSL certificate**, **Domain expiry**, **Port**, **Ping**, **DNS**, **ARP** and
**Game server**. ([Blacklist checks](#blacklist) are added from their own page, **Blacklists** in the sidebar.) Each card has the same icon in the Monitors list and the quick
switcher. Choosing one opens the add monitor page with that kind already set and
shown as one line with a **Change** link back to the cards, so pasting an address
does not change it. A cron job has no address: the page gives it a URL to call. Duplicating a monitor goes straight to the form. The page's
sections are numbered in the order the questions come up:

1. **Address.** A hostname, an IP address, `host:port` or a whole URL. The
   address is all it needs: a URL becomes a web page check, `host:port` a TCP
   port check, and anything else a ping. A port or path moves into the
   check's settings.
2. **Name.** Optional. Left blank, it is called by its address.
3. **Check**: Ping, ARP, TCP port, Web page (HTTP or HTTPS), DNS
   lookup, Game server, SSL certificate, Domain expiry or Cron job, with the settings of that kind, and how often to
   measure it (every 30 seconds up to every hour; 5 minutes unless you change
   it).
4. **Probes**: the probes that measure it. The first one ticked is its
   **primary** probe, the one its page opens on.

The address and Enter are enough to add a monitor. Every monitor goes through
the same check, whether it is added here, by import, through the API or by an
assistant, and a monitor that is already measured the same way from the same
probe is not added twice.

Once it is added you are back where you started from (the Monitors page, a
group's chart or a monitor's page), ready to add the next, and **Open** on the
notification that says it was added goes to the new monitor.

**Duplicate**, in a monitor's menu, opens the same page filled in from that
one, for a monitor that differs only in its address or its settings.

## API monitors

A web page monitor can be made as an **API**: choose **API** under **Made as**
in the Check section. It requests the address as a web page does, and also:

- **Method**: GET, POST, PUT, PATCH, DELETE or HEAD. A request that changes
  something (anything but GET or HEAD) is sent once a probe, not three times, so
  a POST every few minutes makes one record, not three.
- **Headers**: a name and a value each. Values can be secrets (`Authorization`,
  an API key), so they are kept where nothing can read them back: the page,
  the API, a share link, the export file, the logs and the assistant tools all
  show a header's name and never its value. In the edit form a header that has
  a value says so, and **leave blank to keep** it; typing one replaces it.
  A monitor imported from a file or share link has its headers' names without
  values, and its readings say which one to enter.
- **Body** and its content type (JSON, form fields, plain text or XML), for
  methods that have one. Unlike a header, the body is shown and shared with the
  monitor, so put credentials in a header.
- **JSON checks**: a path into the answer (`data.items[0].status`), an operator
  (equals, does not equal, contains, exists, is less than, is greater than) and
  a value. Every check has to hold. A reading that fails says which did not:
  `JSON check failed: data.status is "error", expected "ok"`. The status and
  keyword checks still apply.

An API monitor runs from probe agents as well, which need to be updated first:
one from before API monitors says so in the readings (*Probe agent … is too old
for this monitor's settings*) rather than leaving the settings out. ClearPing
does not make requests to link-local addresses, where cloud providers keep the
service that hands out the machine's credentials.

## SSL certificates

An **SSL certificate** monitor connects to a host and port (443 unless you say),
finishes the TLS handshake and checks the certificate the server presents. It
sends no request, so it says nothing of the service behind the port: only
whether a visitor would trust what it presents, and for how much longer.

- It is **up** while the certificate is valid for the name you gave, from an
  issuer ClearPing trusts, and inside its dates. It is **down**, with the
  reason, when it is expired (and since when), not yet valid, self-signed, from
  an issuer that is not trusted (or whose intermediate certificate the server
  did not send), or valid for other names (it says which).
- Each reading keeps the days left, the issuer, whom it was issued to, the names
  it is valid for and the TLS version. The monitor's page shows them, and the
  **Certificate expires in** [alert](alerting.md) uses the days left, so it can
  warn weeks before the certificate runs out.
- The time is the handshake. A name is asked for by name, so a server holding
  several certificates answers with the right one.
- **TLS starts**: for a mail server that begins in the clear and is then asked to
  secure the connection, pick SMTP, IMAP or POP3 (usually ports 587, 143 and 110;
  the port is filled in for you). Ports that are secure from the first byte
  (443, 465, 993, 995) need nothing.
- Trust is the list of authorities that comes with Node.js, not the one of the
  machine, so a private authority's certificates are reported as not trusted. A
  probe agent needs to be updated to measure one (it says so in the readings
  otherwise). Nothing is sent to a link-local address.

## Domain expiry

A **domain expiry** monitor asks the registry of a domain whether it is
registered and until when, so a domain is not lost to a renewal nobody made.
Give it the domain itself, such as `example.com`.

- It asks over RDAP, the successor of WHOIS, at the server IANA lists for the
  domain's ending (IANA's list is kept for a day). A name below a domain
  (`www.example.com`) is looked up under the domain above it that is
  registered, and the reading says which. `.co.za`, `.org.za`,
  `.net.za` and `.web.za` are missing from IANA's list, so ClearPing asks
  their registry's RDAP server itself.
- It is **up** while the domain is registered and has not run out, and **down**,
  with the reason, when no registration is found or it has expired. The days
  left and the registrar are kept in each reading and shown on the monitor's
  page, and the **Domain expires in** [alert](alerting.md) warns before it
  happens. Some registries do not say when a domain expires: it is then up,
  and the alert has nothing to judge.
- It is looked up **twice a day**, whatever the monitor's interval. There is no
  interval to choose, because a registration does not change faster, and
  registries throttle those who ask often. It has no probe to choose either: it
  is asked from the dashboard, never from a probe agent.
- A top-level domain whose registry has no RDAP service (many country
  domains) **can't be looked up**. That is shown on its page, it stays grey
  with no readings, and nothing alerts: it is not the same as down. A lookup
  that failed because a registry or IANA could not be reached is not kept as a
  reading either, and is tried again at the next one.
- Nothing is sent to a registry beyond the name of the domain. Requests go
  only to https servers with a name on the internet, which is also checked for
  what the name resolves to, for the servers IANA's list names and for any
  redirect they send.

## Blacklist

A **blacklist** check asks the public spam blocklists whether your addresses
and domains are on them. It is about the reputation of what you send mail from,
not about uptime, so blacklist checks have their own page, **Blacklists** in the
sidebar, and their own guide: [Blacklists](blacklists.md).

## Cron jobs

![A cron job's page: the URL for the job to call, a crontab line, and how long runs take and how many were missed](screenshots/cron-job.jpg)

A **cron job** monitor turns the check round: it does not measure anything.
The job calls a URL of its own each time it runs, and ClearPing watches for
the call. Choose **Cron job** as the check; it has no address and no probe,
only how often the job runs and how late it may be (**Allow it to be late
by**, five minutes unless you change it).

Once it is saved, its page shows the URL, with buttons to copy it or a `curl`
command, and a crontab line to start from. Only someone who may change the
monitor sees it, so a viewer, a read-only key or someone not signed in does
not:

```bash
0 * * * * /path/to/job.sh && curl -fsS -m 10 --retry 3 https://ping.example.com/api/heartbeat/hb_… > /dev/null
```

- `GET` or `POST` to the URL says the job ran. Add `/start` before the job
  and the run is timed, so its length is the reading's latency; add `/fail` to
  say it went wrong, which is a down reading at once.
- When no call has come for the period plus the grace time, the run counts as
  missed and a **down** reading is made, with how long it has been quiet. It is
  noted again every period (at least a minute, at most an hour) until the job
  calls, so alerts, uptime and the Overview treat it like any other monitor
  that is down. A call after that makes it up again.
- A new monitor, a resumed one, and ClearPing starting up each begin waiting
  from that moment, so a job is never blamed for the time ClearPing was not
  watching.
- The readings have no latency, and show it as a dash, unless the job says when
  it starts.
- **Make a new URL** on the page replaces the URL, and the old one stops
  working at once. The URL is not part of an export, a share link or what an
  assistant is told; an imported cron job gets a new one.

The address of a cron job is open to the world, with the URL itself as the key.
Those who try other URLs are told only "Not found", whatever they tried, and
too many tries from one address, or too many calls for one monitor, are told to
wait. See [Cron job URLs](security.md#cron-job-urls).

## A monitor's page

![A monitor's page: median, loss and jitter, with the latency spread underneath](screenshots/target.jpg)

Click a monitor on the Monitors page to open it.

- **The time range** at the top right: 1 hour, 3, 6, 12 or 24 hours, 2 days,
  7, 30 or 90 days, and up to 5 years where [history is kept for
  longer](database.md#how-long-readings-are-kept). Drag across a chart to zoom in on part of it.
- **Measure now** takes a reading straight away, from the probe in view (or
  from every probe while they are being compared), without waiting for the
  interval. A cron job has no button, as it is heard and not measured, a
  domain is looked up at most once a minute and a blacklist monitor's lists are
  asked at most once in 5 minutes.
- **The cards**: median latency, packet loss and jitter over the period, and
  how long ago the last reading was.
- **The chart**: each reading's median as a line, with the spread of its
  packets drawn as smoke around it, the way Smokeping draws it. Loss colours the
  line. A spike gets a band of its own along the top so it does not flatten
  everything else.

  ![A day of response times with one spike to over a second in a band along the top](screenshots/spikes.jpg)

- **Probes**: a monitor measured from several probes has a **Probes** card
  under its name, and it is where you choose what the page shows. Folded, it
  says how many probes there are, how many are online and offline, and what is
  showing: **Compare all**, where the page opens and every probe is a row of a
  heatmap (which is how you tell a problem near one probe from a problem at
  the monitor itself), or one probe by name, with a **Compare all** button to go
  back. Open it for a card for each probe, offline ones first, with how it is
  connected, its newest reading and, for a probe agent that is offline, when it
  was last seen. Click a card to see that probe's full readings. It stays open
  or closed the way you left it.

  **The probe heatmap** is what Compare all shows: a row for each probe, worst
  first (most loss, then the slowest), and a square for each stretch of the
  period you chose. The stronger the blue, the slower the replies in that
  stretch; the legend under the grid gives the fastest and slowest times it
  runs between. A square that had packet loss (or failed requests, for
  monitors that are not pings) is filled with the colour of its band instead
  of blue: Minor
  1-5%, Moderate 5-10%, High 10-15%, Severe 15-20% and Critical over 20%. A
  hollow square has no readings. Point at a square, or move to it with the
  arrow keys, to read the probe, the stretch of time, the average response
  time, the fastest and slowest reply in it, the probe's usual response time
  over the period, the loss and its band, and how many readings it holds,
  each beside its colour from the grid. Click a probe's name or one of its squares to see that probe
  on its own. On a narrow screen the grid scrolls sideways inside its card.
  The table under the heatmap gives each probe's figures for the period.
  Untick a probe's box in the table to take it off the heatmap, or tick it to
  put it back; **All probes** above the table ticks or unticks every one.
- **IPv4 and IPv6**: a name measured over both has a line for each
  ([IPv4 and IPv6](automatic-probing.md#ipv4-and-ipv6)).
- **What the latest reading learned** beyond its timings: the status a web
  server answered with and where the time went, how long its certificate has
  left, what a DNS lookup answered, who is playing on a game server, and, when
  it failed, why.
- **Packet loss analysis**, under the cards whenever the period has loss,
  folded until it is opened: how the lost packets are spread, the hours of the
  day they fall in, and which other monitors lost packets at the same time.
  That last part is what tells a fault on your own network from one at the
  ISP or beyond.
- **Who runs the address**: the network it belongs to (its ASN, a link to
  IPinfo), the name it is registered under, and the internet exchange it is
  on, when it is on one. Turned off with **Look up who runs each address** under
  Settings → Privacy, and never asked for a private address
  ([Privacy](security.md#privacy)).
- **Traceroutes**: the saved routes to it, hop by hop, with the hop where
  replies stopped. **Trace** takes one now; an alert can take one by itself
  when it fires ([Traceroute](automatic-probing.md#traceroute)).
- **DNS monitors** that ask several resolvers show a row for each, so the same
  lookup can be compared resolver by resolver
  ([DNS settings](automatic-probing.md#dns-settings)).

Some kinds show less, or something else, because the rest does not apply to them:

- **SSL certificate**: opens on the certificate, with the days left, when it
  began and runs out, who issued it and the names it is valid for. The cards
  and chart that follow are the handshake time and failed checks, with no
  jitter.
- **Domain expiry**: has no time range. It opens on the registration (days
  left, registrar, status), with a strip of the last 30 days of lookups under
  it. There is no route to trace.
- **Blacklist**: has no time range. It opens on the table of every list asked and
  where the addresses are listed, and a strip of the last 30 days of checks under
  it. There is no route to trace.
- **Cron job**: the time range starts at the shortest that holds a few of its
  runs, so a job that runs daily is not shown the last hour. Under the
  cards, each run is a mark, green for a call that came in and red for a
  missed or failed one, in place of the chart. It has no route to trace.
- **ARP**: a device on your own network has no route to trace, so there is no
  traceroute.
- Each kind names what it measures: response time for a website or API,
  query time for DNS, reply time for a game server, and failed requests,
  queries or checks rather than lost packets. Only ping and ARP talk of
  packets.

A closed-port check that has never had an answer is shown grey rather than
down: some firewalls drop packets to closed ports without a word, so the check
cannot measure that server. The page says so, and offers the last hop that did
answer in a traceroute as a ping monitor to watch instead.

## The Monitors page

![The Monitors page: every monitor in a table, in its groups, with its status, uptime and a response sparkline](screenshots/monitors.jpg)

**Monitors**, in the sidebar, lists every monitor in one table. The count beside
it in the sidebar is how many are failing: down, or answering and losing packets.

- **Columns.** The monitor (its kind, name and address), its **Status** (Up,
  Down, Degraded, Paused, On hold or Pending), its **Uptime** and **Response**
  over the last 24 hours, how often it is measured (**Interval**) and when it
  was **Last check**ed. On a narrow screen the response, interval and last
  check are left out.
- **Kinds without a response time** show what they are about instead. A domain
  is **Registered**, **Expired** or **Unregistered**, and an SSL certificate
  **Valid**, **Expired** or **Invalid**, with the days left (amber under 30, red
  once it has run out) and the date in place of uptime and response. A cron job
  is **On time**, **Missed** or **Failed**, with how long its newest run took, if
  the job says when it starts. The filters count them as up or failing like
  any other.
- **Degraded** is for loss that lasts. A probe counts as losing packets when
  each of its last 3 readings lost some, or got no reply; a monitor is degraded
  when more than half of the probes reading it are losing. One bad reading, or
  one probe in three seeing loss, leaves it Up, with a note on the status when
  you hover it ("Losing packets from 1 of 3 probes"). The Overview uses the
  same rule. A monitor's own page and charts show every reading as it came.
- **Groups** are rows that fold away, with how many monitors are in them and
  how they stand as a whole, counting the groups inside them: **All up**, or the
  worst of what is in them, such as **2 down** or **1 expiring** (a domain or
  certificate with under 30 days left). Hover the status for the rest. The
  uptime is the average of its monitors, without domains and certificates, and
  beside it is the next thing to expire when that is soon. A group of only
  domains and certificates shows its next expiry and the date. A group inside
  another is indented. Folding is remembered. Click a group's name to compare
  its monitors ([Comparing monitors](automatic-probing.md#comparing-monitors)); the
  chevron folds it.
- **Search** finds monitors by name or address. **All**, **Failing**, **Up** and
  **Paused** narrow the table by how monitors stand, each with its count. A
  filter for one probe's monitors, opened from the Overview or from Settings, is
  shown above the table and removed with its ×.
- **Add monitor** and **Create group** are at the top right.
- **Ticking** monitors (tick a group's box to tick all it holds) brings up a bar
  at the foot of the page that stays in view however far down you scroll. It
  says how many are selected and offers **Move to group**, **Pause**,
  **Resume**, **Share** and **Delete**, and **Clear selection**. With exactly one
  ticked it also offers **Edit**, which is how a monitor is renamed. On a narrow
  screen the buttons are icons. **Share or import**, above the table, opens the
  share dialog for all of them, and is where a share link is pasted.
- A group's ⋯ menu (or a right-click on its row): **Compare monitors**, **Add monitor here**, **New group
  inside**, **Share**, **Move up** and **Move down** among the groups beside it,
  and **Rename, move or delete**.

Open a monitor from the table and the breadcrumbs above it lead back through
its groups to Monitors, which is as you left it: the search, the filter and
the scroll position are kept. `[` and `]`, or the arrows beside the
breadcrumbs, go to the previous and next monitor in the table's order. The
other ways of getting around are in [Getting around](getting-around.md).

## Changing, pausing and deleting

Each monitor on the Monitors page has a ⋯ menu, which a right-click on its row
opens too: **Open**, **Edit**, **Duplicate**, **Copy address**, **Pause** (or
**Resume**), **Share** and **Delete**. The same is on a monitor's own page
(**Edit** beside **Measure now**, the rest under its ⋯), and a right-click on
a monitor's line under a group's chart, where **Add monitor** adds one to that
group.

- **Pause** stops it being measured and keeps everything it has recorded.
  This is the way to stop watching something for a while.
- **Several at once**: tick them (the search finds them, and a group's box ticks
  all it holds) and choose **Delete** in the bar. The delete dialog lets you tick
  more, or whole groups, and the button has to be held down.

> [!CAUTION]
> **Delete** removes the monitor and every reading it ever had, and cannot be
> undone. The delete dialog offers to pause it instead.

### Arranging monitors and groups

Both monitors and groups are arranged by dragging the grip (six dots) at the
left of their row. On a touch screen only the grip starts a drag, so the rest of
the row still scrolls the page.

- **Reorder.** Drag a row up or down among the rows beside it. Inside a group
  its own groups come first and its monitors after, each in their own order.
- **Into a group.** Hold a row over the middle of a group's row and it goes into
  that group, at the end. Hold it between the rows of an open group and a line
  shows where it will land. A folded group opens after you hold a row over it for
  about half a second. Near the top or bottom of the page, dragging scrolls it.
- **Groups move too.** Drag a group onto another to nest it, or onto a row of a
  group above to take it out to that level, and everything in it goes with it.
  A group cannot be put inside itself or a group within it, and the row shows
  it is not allowed. If the group it goes into already has one of that name,
  nothing moves and a message says so.
- **Ungrouped.** Monitors that are in no group are listed under **Ungrouped**
  once there are groups; drop a monitor there to take it out of its group.

With the keyboard, focus a grip and press:

| Key | What it does |
|-----|--------------|
| Up, Down | Move it one place within its level. |
| Left | Move it out of its group, to the group that holds that group (a group goes just after the one it was in). |
| Right | Move it into the group directly above it, at the end. |

Each move is announced ("Moved Mail relay into Office / Servers, position 2 of
4") and focus stays on the grip. Every drop is saved at once and is undone, with
a message, if it cannot be saved. Dragging is off while a search or a filter is
narrowing the table. Groups can also be put in order with **Move up** and **Move
down** in their menu, and renamed or moved from **Rename, move or delete**.

## Groups

Every monitor sits in a group, and groups can sit inside each other
(`Home/Network`). A group can be compared on one chart, given a probe across
all its monitors, and told which probes ask which DNS resolvers. See
[Groups](automatic-probing.md#groups) and
[Comparing Monitors](automatic-probing.md#comparing-monitors).

## Sharing monitors with another ClearPing

![The share dialog, with every monitor ticked](screenshots/share.jpg)

**Share** in the bar on the Monitors page (or in a monitor's or a group's menu), sends monitors to another ClearPing, and takes in
the ones another sent. Tick the monitors, then make:

- **a link**, which is the list itself. Nothing is kept on the server for it,
  so the two ClearPings never need to reach each other: paste the link into
  the other one's browser. The monitors travel after the `#` in the link, the
  part a browser never sends to a server, so they do not end up in a server's
  log either.
- **a file**, which can also be kept as a backup, or sent where a link cannot
  go. The same dialog on the other side reads it.

> [!NOTE]
> Either one carries what the monitors are, never what they have recorded, and
> never an alert, since where an alert is sent is usually a URL with a password
> in it. Everything is checked before anything is added, and nothing is added if
> one is wrong.

Before anything is added, the import lists each monitor with what it does under
its name: the address it contacts, the method, the names of the headers and the
body it sends, and the resolvers it asks. It warns when one sends something. A
name can say anything, so go by that line for a link from someone you do not know.

A monitor measured from a probe agent the other ClearPing does
not have is pointed out, by the probe's name, so it can be set up there.

## Several probes for one monitor

A monitor can be measured from several probes at once: the local probe and any
probe agents ([Probe agents](probe-agents.md)). Two tools in Settings help:

- **Add a probe to monitors** (Settings → Probes) measures monitors that
  already exist from one more probe, such as a probe agent just set up: every
  monitor, or one group. Each keeps the probes it has, and its first stays its
  first.
- **Duplicate monitors**: monitors made before one monitor could have several
  probes, the same host set up once for each place, are offered for merging
  into one, never merged unasked. A notice on the dashboard says when there are
  any.

## From a script or an assistant

Everything here can be done through the HTTP API, under `/api/monitors`
([API](api.md)), and most of it by an AI assistant with the
`list_monitors`, `add_monitors`, `update_monitor`, `set_monitor_paused`,
`probe_now` and `run_traceroute` tools ([Connecting an AI assistant](mcp.md)). Nothing an
assistant does can delete a monitor.
