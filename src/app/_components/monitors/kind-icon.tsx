import { Activity, Braces, Cable, CalendarClock, Gamepad2, Globe, HeartPulse, Network, Plug, ShieldAlert, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { MonitorKind } from '@/lib/targets/kinds'

/** One icon for each kind of monitor, wherever the kind is shown: the Add monitor cards and the Monitors list. */
export const KIND_ICON: Record<MonitorKind, LucideIcon> = {
  website: Globe,
  api: Braces,
  cron: HeartPulse,
  ssl: ShieldCheck,
  domain: CalendarClock,
  blacklist: ShieldAlert,
  port: Plug,
  ping: Activity,
  dns: Network,
  arp: Cable,
  game: Gamepad2,
}
