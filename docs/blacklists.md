# Blacklists

A **blacklist check** asks the public spam blocklists whether your addresses
and domains are on them. If a mail server's address gets listed, mail from it
starts being refused or sent to spam, and the first you hear of it is usually a
customer asking why their mail didn't arrive. A blacklist check tells you
first, says which lists have you and why, and links to where to ask for removal.

It is about the reputation of what you send mail from, not about whether
something is up, so blacklist checks live on a page of their own,
**Blacklists** in the sidebar, rather than among the [monitors](monitors.md).

- [Adding a check](#adding-a-check)
- [The Blacklists page](#the-blacklists-page)
- [A check's page](#a-checks-page)
- [On the Overview](#on-the-overview)
- [Alerts](#alerts)
- [How a list is asked](#how-a-list-is-asked)
- [Spamhaus and public resolvers](#spamhaus-and-public-resolvers)
- [Microsoft SNDS (Outlook, Hotmail and Live)](#microsoft-snds-outlook-hotmail-and-live)
- [The lists](#the-lists)
- [Lists not included](#lists-not-included)

## Adding a check

On **Blacklists**, choose **Add blacklist check**. One check can cover many
things: in **Addresses**, give any mix of these, separated by commas, spaces or
new lines:

```
192.0.2.10, 198.51.100.0/28, mail.example.net, example.net
```

- **IPv4 addresses**, such as `192.0.2.1`.
- **IPv4 networks and ranges**: a network from `/24` to `/32`, such as
  `192.0.2.0/24`, or a range, such as `192.0.2.1-192.0.2.20`. Every address in
  it is checked.
- **IPv6 addresses**, which are asked only of the lists that take them.
- **Domain names**, such as `example.net`, which are asked of the lists of
  domains, not the lists of addresses.

A check holds at most 256 addresses and domains once ranges are written out.
Repeats are left out, and the form says which item it can't read as you type.
Group the addresses the way you think of them: one check per mail server, or
one for a whole hosting network.

The other settings:

- **Check every**: 6 hours to begin with, anything from 1 to 24 hours. The
  lists don't like being asked often, and ban those who do, so a check has no
  shorter interval.
- **Lists**: every list is shown, and each can be switched on or off. The
  lists of whole networks (UCEPROTECT levels 2 and 3), Tor exit nodes and a few
  narrow ones are off to begin with. See [The lists](#the-lists).
- **Spamhaus DQS key** and **DNS server**: only needed when Spamhaus refuses to
  answer. See [Spamhaus and public resolvers](#spamhaus-and-public-resolvers).

Blacklist checks are asked from the dashboard, never from a probe agent.

## The Blacklists page

Each check is a row:

- its name, its first few addresses (then **+N more**), and under each address
  its reverse DNS name, or for a domain the address it resolves to;
- the group it is in, if any;
- how many lists have it, out of how many were asked, such as `2/52`, in red
  when it is on any;
- **Clean**, **Listed on N**, **Not checked yet** or **Couldn't check**;
- when it was last checked, and **Check now**, which shows **Checking…** until
  the new reading arrives. A check can be asked again at most once in 5 minutes.

Checks are listed in their groups, which fold away. Drag the grip at the left of
a check to put it in order or into another group, and drag a group's grip to
put it in order or inside another group, with everything in it. Hold a row over
the middle of a group to put it into that group; a group cannot go inside itself,
or where one of its name is already. With the keyboard, focus a grip and press Up
or Down to move it, Left to take it out of its group, and Right to put it into the
group directly above. It works as on the
[Monitors page](monitors.md#arranging-monitors-and-groups). Only groups that hold
a blacklist check are listed here, and dragging is off while you search.

The search box finds a check by its name, an address, a reverse DNS name or its
group. Opening a row shows the same table of lists as the check's own page, and
the **…** menu edits, duplicates, pauses or deletes it. The number beside
**Blacklists** in the sidebar is how many checks are listed somewhere.

## A check's page

Above the table: how many lists were asked (and how many for addresses and for
domains), whether Microsoft SNDS is among them, and **Listed on 2 of 52**.
Chips show **All**, **Listed**, **Clean** or **Not answering**, with their
counts.

Each row of the table is one list:

| Column | What it shows |
|---|---|
| **Blacklist** | The list's name and its DNS zone |
| **Type** | IPv4, IPv4 and IPv6, or Domain |
| **Status** | **Listed on N**, which opens a small panel with the addresses, the list's codes, what they mean and its own reason; **Clean**; or **Not answering**, which opens to why |
| **Last test** | When the list was last asked |
| **Listings, 7 days** | One bar a day for how many of the check's addresses the list had, and the total |
| **Delisting** | **Request removal**, the list's own page for looking an entry up and asking for removal |

Click a column's header to sort by it, and again to reverse it; **Delisting**
cannot be sorted. Lists that have you come first, then those that did not
answer, then the rest from A to Z. On a narrow screen each list becomes a card.
Under it is a strip of the last 30 days of checks.

## On the Overview

The [Overview](overview.md) has a **Blacklists** panel while you have any
checks running: **All clean**, or how many checks are listed, with the listed
ones named and the lists that have them (**Mail relay: Spamhaus ZEN, SpamCop
+1**), each opening its check. It also says how many lists did not answer, and
how many of your addresses Microsoft SNDS has on its Blocklist, Red or Yellow
when a key is set. Blacklist checks are kept out of the Overview's uptime and
latency figures and its charts, which are about whether things are up.

## Alerts

A blacklist check is **down** while it is on any list, with the reason, such as
`Listed on 3: Spamhaus ZEN, Barracuda, SpamCop`, and **up** again once it is on
none. So the usual down and up [alerts](alerting.md) tell you when an address
is listed and when it is removed, and the message names the lists. Maintenance
windows, export and import, and the activity log cover blacklist checks as they
do monitors.

## How a list is asked

A blocklist is a DNS zone. An address is asked with its octets reversed in
front of the list's zone: `192.0.2.1` on `zen.example` is the name
`1.2.0.192.zen.example`. IPv6 is asked a hex digit at a time, and a domain as
itself in front of the zone.

- **No such name** means not listed.
- **An answer in `127.0.0.0/8`** is a listing. Its codes, what they mean where
  the list says (Spamhaus's SBL, XBL, PBL and so on), and the list's own reason
  from its TXT record are kept and shown.
- **Anything else is not a listing.** A list that fails, doesn't answer within
  5 seconds, refuses, or answers with something that is not a listing code is
  shown as **Not answering** with the reason, and is never counted as listed. A
  list that fails three times running is skipped for the rest of that check.
- When no list at all could be asked, the check stays grey, records nothing and
  alerts on nothing.

## Spamhaus and public resolvers

Spamhaus does not answer questions that come through public DNS resolvers,
such as Google's or Cloudflare's, or from anyone who asks too much: it replies
`127.255.255.254` or `127.255.255.255` instead. Many machines use a public
resolver, so out of the box Spamhaus may show as **Not answering**. There are
two ways round it, both in a check's settings:

- a **Spamhaus DQS key**, free for low use from Spamhaus. Spamhaus is then
  asked at its own servers under the name the key gives. The key is kept as a
  secret: it is never shown again, returned by the API, or put in an export.
  Changing the check's DNS server or address clears it, so enter it again then.
- a **DNS server** of your own to ask through, given as an IP address.

## Microsoft SNDS (Outlook, Hotmail and Live)

Outlook, Hotmail and Live have no blocklist anyone can ask. Instead, Microsoft
tells the owner of an address how it rates it through **Smart Network Data
Services (SNDS)**, and a blacklist check reads that as three lists of its own:

| List | Means | Removal |
|---|---|---|
| **Microsoft SNDS Blocklist** | The address is in a range Outlook is blocking. The reason is Microsoft's comment on it. | [sender.office.com](https://sender.office.com/) |
| **Microsoft SNDS Red** | Outlook's filter rated the address red on the latest day it has. The reason gives the complaint rate and spam trap hits. | [sender.office.com](https://sender.office.com/) |
| **Microsoft SNDS Yellow** | Rated yellow: a warning. | What to fix is on your [SNDS page](https://sendersupport.olc.protection.outlook.com/snds/) |

To set it up:

1. Register at [Microsoft SNDS](https://sendersupport.olc.protection.outlook.com/snds/)
   and add the addresses you send mail from. Microsoft emails the contact for
   each range to prove it is yours.
2. In SNDS, open **Automated Data Access** and turn it on. It shows a key.
3. In ClearPing, open **Settings → Blacklists**, paste the key into **SNDS
   key** and Save. **Test** fetches the blocked ranges with it and says how many
   it sees, or why it couldn't. Only an admin can see this page.

Until a key is saved, the three Microsoft lists are still shown in every check
and in its list of lists as **Not answering**. Open the status and it says it
needs a Microsoft SNDS key, with an **Add key** button (also in the Delisting
column) that opens **Settings → Blacklists**; anyone who is not an admin is
told to ask one. They are counted with the other lists that do not answer, but
never as listed: they cannot make a check down or send an alert, and a check
that asks only these stays grey until a key is added. In the list of lists
when you add or edit a check they can be ticked, with a note that they need a
key.

The key is one for the whole dashboard and covers every address registered to
that SNDS account. It is a secret: it is never shown again, returned by the
API, put in an export or written to the logs.

What to know:

- **SNDS only knows the addresses registered to your account**, and its daily
  ratings only cover addresses that sent mail to Microsoft that day. An address
  in neither report shows as clean, which for Red and Yellow means "not rated",
  not "rated good".
- Only IPv4 addresses are asked; domains and IPv6 addresses are not. For a
  range, every address in it is looked up.
- Microsoft's two reports are fetched at most once an hour and shared by every
  check, however many there are. One that can't be read (a wrong key, Microsoft
  down, no answer within 15 seconds) leaves the lists that need it as **Not
  answering** with the reason, and is tried again after ten minutes. The two are
  judged apart: if the daily ratings fail, the Blocklist is still answered.

## The lists

These are the lists ClearPing knows. **To begin with** is whether a new check
asks it; each check can switch any of them on or off. The name links to the
list's own page for looking an entry up and asking for removal.

### Lists of addresses

| List | Zone | Asks about | To begin with |
|---|---|---|---|
| [0spam](https://0spam.org/check/) | `0spam.fusionzero.com` | IPv4 | On |
| [abuse.ro](https://abuse.ro/#four) | `rbl.abuse.ro` | IPv4 | On |
| [Anonmails](http://www.anonmails.de/remove.php) | `spam.dnsbl.anonmails.de` | IPv4 | On |
| [Barracuda](http://www.barracudacentral.org/rbl/removal-request/) | `b.barracudacentral.org` | IPv4 | On |
| [Barracuda (bb)](http://www.barracudacentral.org/rbl/removal-request/) | `bb.barracudacentral.org` | IPv4 | Off |
| [BlockedServers](https://www.blockedservers.com/blocked/ipv4/) | `rbl.blockedservers.com` | IPv4 | On |
| [BlockedServers netscan](https://www.blockedservers.com/blocked/ipv4/) | `netscan.rbl.blockedservers.com` | IPv4 | Off |
| [BlockedServers spam](https://www.blockedservers.com/blocked/ipv4/) | `spam.rbl.blockedservers.com` | IPv4 | Off |
| [Cart00ney](http://psbl.org/listing?list=PSBL+list+query) | `cart00ney.surriel.com` | IPv4 | Off |
| [DNS Servicios](http://rbl.dns-servicios.com/rbl.php) | `rbl.dns-servicios.com` | IPv4 | On |
| [DRMX](http://www.drmx.org/index.php) | `bl.drmx.org` | IPv4 | On |
| [DroneBL](http://www.dronebl.org/lookup) | `dnsbl.dronebl.org` | IPv4, IPv6 | On |
| [Fabel spamsources](http://www.spamsources.fabel.dk/delist) | `spamsources.fabel.dk` | IPv4 | On |
| [Fast.net](http://www.fast.net/) | `fnrbl.fast.net` | IPv4 | On |
| [GBUdb Truncate](http://www.gbudb.com/truncate/how-ips-are-removed.jsp) | `truncate.gbudb.net` | IPv4 | On |
| [IMP Spam](https://antispam.imp.ch/) | `spamrbl.imp.ch` | IPv4 | On |
| [InterServer](https://sigs.interserver.net/ip) | `rbl.interserver.net` | IPv4 | On |
| [JIPPG mail abuse](http://blacklist.jippg.org/cgi-local/query.cgi) | `mail-abuse.blacklist.jippg.org` | IPv4 | On |
| [Junk Email Filter](http://ipadmin.junkemailfilter.com/remove.php) | `black.junkemailfilter.com` | IPv4 | On |
| [Junk Email Filter HostKarma](http://ipadmin.junkemailfilter.com/remove.php) | `hostkarma.junkemailfilter.com` | IPv4 | Off |
| [JustSpam](http://www.justspam.org/check-an-ip) | `dnsbl.justspam.org` | IPv4 | On |
| [Kempt](http://www.kempt.net/spam-policy.html#unblocking) | `dnsbl.kempt.net` | IPv4 | On |
| [Mailspike BL](https://mailspike.io/ip_verify) | `bl.mailspike.net` | IPv4, IPv6 | On |
| [Mailspike reputation](https://mailspike.io/ip_verify) | `rep.mailspike.net` | IPv4, IPv6 | Off |
| [Mailspike Z](https://mailspike.io/ip_verify) | `z.mailspike.net` | IPv4, IPv6 | On |
| [Microsoft SNDS Blocklist](https://sender.office.com/) | SNDS feed | IPv4 | On |
| [Microsoft SNDS Red](https://sender.office.com/) | SNDS feed | IPv4 | On |
| [Microsoft SNDS Yellow](https://sendersupport.olc.protection.outlook.com/snds/) | SNDS feed | IPv4 | On |
| [NoSolicitado](http://www.nosolicitado.org/query.xba) | `bl.nosolicitado.org` | IPv4 | On |
| [NoSolicitado worst](http://www.nosolicitado.org/query.xba) | `bl.worst.nosolicitado.org` | IPv4 | Off |
| [Passive Spam Block List](http://psbl.org/listing?list=PSBL+list+query) | `psbl.surriel.com` | IPv4 | On |
| [Pedantic](http://www.pedantic.org/cgi-bin/showspam) | `spam.pedantic.org` | IPv4 | On |
| [PolSpam](https://polspam.pl/dlst.php) | `bl.rbl.polspam.pl` | IPv4 | Off |
| [S5H](http://www.usenix.org.uk/content/rbl.html) | `all.s5h.net` | IPv4, IPv6 | On |
| [Scientific Spam](http://www.scientificspam.net/?page_id=10) | `bl.scientificspam.net` | IPv4 | On |
| [ScrolloutF1](http://www.scrolloutf1.com/) | `bl.rbl.scrolloutf1.com` | IPv4 | On |
| [Spam Eating Monkey](https://spameatingmonkey.com/lookup/) | `bl.spameatingmonkey.net` | IPv4, IPv6 | On |
| [Spam Eating Monkey backscatter](https://spameatingmonkey.com/lookup/) | `backscatter.spameatingmonkey.net` | IPv4 | Off |
| [SpamCop](https://www.spamcop.net/w3m?action=checkblock) | `bl.spamcop.net` | IPv4 | On |
| [Spamhaus PBL](https://check.spamhaus.org/results/) | `pbl.spamhaus.org` | IPv4, IPv6 | Off |
| [Spamhaus SBL](https://check.spamhaus.org/results/) | `sbl.spamhaus.org` | IPv4, IPv6 | Off |
| [Spamhaus XBL](https://check.spamhaus.org/results/) | `xbl.spamhaus.org` | IPv4, IPv6 | Off |
| [Spamhaus ZEN](https://check.spamhaus.org/results/) | `zen.spamhaus.org` | IPv4, IPv6 | On |
| [SpamRATS](http://www.spamrats.com/lookup.php) | `all.spamrats.com` | IPv4, IPv6 | On |
| [SpamRATS dynamic](http://www.spamrats.com/lookup.php) | `dyna.spamrats.com` | IPv4, IPv6 | Off |
| [SpamRATS no reverse DNS](http://www.spamrats.com/lookup.php) | `noptr.spamrats.com` | IPv4, IPv6 | Off |
| [SpamRATS spam](http://www.spamrats.com/lookup.php) | `spam.spamrats.com` | IPv4, IPv6 | Off |
| [SPFBL](https://matrix.spfbl.net/) | `dnsbl.spfbl.net` | IPv4, IPv6 | On |
| [Suomispam](http://suomispam.net/) | `bl.suomispam.net` | IPv4 | On |
| [SWINOG](https://blacklist.imp.ch/entry.php) | `dnsrbl.swinog.ch` | IPv4 | On |
| [Tor exit nodes (dan.me.uk)](https://www.dan.me.uk/dnsbl) | `torexit.dan.me.uk` | IPv4 | Off |
| [Tornevall](https://www.tornevall.net/removal/) | `dnsbl.tornevall.org` | IPv4 | On |
| [UCEPROTECT level 1](http://www.uceprotect.net/en/rblcheck.php) | `dnsbl-1.uceprotect.net` | IPv4, IPv6 | On |
| [UCEPROTECT level 2](http://www.uceprotect.net/en/rblcheck.php) | `dnsbl-2.uceprotect.net` | IPv4, IPv6 | Off |
| [UCEPROTECT level 3](http://www.uceprotect.net/en/rblcheck.php) | `dnsbl-3.uceprotect.net` | IPv4, IPv6 | Off |
| [ZapBL](https://zapbl.net/lookup.php) | `dnsbl.zapbl.net` | IPv4 | On |

### Lists of domains

| List | Zone | Asks about | To begin with |
|---|---|---|---|
| [0spam URL](http://0spam.fusionzero.com/) | `0spamurl.fusionzero.com` | Domains | On |
| [abuse.ro URIBL](https://abuse.ro/#four) | `uribl.abuse.ro` | Domains | On |
| [FMB domains](https://fmb.la/domain/) | `bl.fmb.la` | Domains | On |
| [FMB NSBL](http://bl.fmb.la/lookup/) | `nsbl.fmb.la` | Domains | On |
| [FMB short links](http://bl.fmb.la/lookup/) | `short.fmb.la` | Domains | Off |
| [Junk Email Filter HostKarma domains](http://ipadmin.junkemailfilter.com/remove.php) | `hostkarma.junkemailfilter.com` | Domains | Off |
| [Netcore](https://ecm.netcore.co.in/cgi-bin/blacklist) | `blacklist.netcore.co.in` | Domains | On |
| [PCCC](https://raptor.pccc.com/raptor.cgim?template=RBL) | `wild.pccc.com` | Domains | On |
| [Pofon](http://foobar.grin.hu/rbl/pofon/feedback/index.cgi) | `uribl.pofon.foobar.hu` | Domains | On |
| [PolSpam domains](https://polspam.pl/dlst.php) | `rhsbl.rbl.polspam.pl` | Domains | Off |
| [Scientific Spam domains](http://www.scientificspam.net/?page_id=10) | `rhsbl.scientificspam.net` | Domains | On |
| [ScrolloutF1 domains](http://www.scrolloutf1.com/) | `bl.rbl.scrolloutf1.com` | Domains | On |
| [Spam Eating Monkey URIBL](https://spameatingmonkey.com/lookup/) | `uribl.spameatingmonkey.net` | Domains | On |
| [Spamhaus DBL](https://check.spamhaus.org/results/) | `dbl.spamhaus.org` | Domains | On |
| [SpamLookup](http://bsb.spamlookup.net/lookup/) | `bsb.spamlookup.net` | Domains | On |
| [SPFBL domains](https://matrix.spfbl.net/) | `dnsbl.spfbl.net` | Domains | On |
| [Suomispam DBL](http://suomispam.net/) | `dbl.suomispam.net` | Domains | On |
| [SURBL](http://www.surbl.org/surbl-analysis) | `multi.surbl.org` | Domains | On |
| [SWINOG URIBL](http://antispam.imp.ch/05-uribl.php?lng=1) | `uribl.swinog.ch` | Domains | On |
| [URIBL black](http://lookup.uribl.com/) | `black.uribl.com` | Domains | On |
| [URIBL red](http://lookup.uribl.com/) | `red.uribl.com` | Domains | Off |
| [ZapBL domains](http://zapbl.net/lookup.php) | `rhsbl.zapbl.net` | Domains | On |

## Lists not included

Some well-known lists are left out because they can't be asked for free over
DNS:

- **Abusix**, **invaluement**, **Trend Micro (mail-abuse.com)**, **Cisco Talos**
  and **Validity** need a paid feed or an account key. (Abusix has a free key,
  so it may come later.)
- **PhishTank** and **NordSpam** are not DNS lists.
- **CBL** is now part of Spamhaus XBL, which is asked as part of **Spamhaus
  ZEN**.
- **dnsbl.net.ua** and **rbl2.triumf.ca** no longer exist.
- **ips.backscatterer.org** answers every lookup with the same address that is
  not a listing code, so it can't tell a listed address from a clean one.
