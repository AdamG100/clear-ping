import type { ReactNode, SVGProps } from 'react'
import { cn } from '@/lib/utils'
import styles from './nav-icons.module.css'

/**
 * ClearPing's own icons for the pages in the sidebar: drawn on a 24-unit grid
 * with round line ends, like the rest of the icon set, so they sit beside it
 * and take the same `size` and `strokeWidth`. Each moves a little when the
 * button it is in is pointed at (nav-icons.module.css).
 */
export interface NavIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number
  strokeWidth?: number
}

function icon(paths: ReactNode) {
  return function NavIcon({ size = 18, strokeWidth = 1.75, className, ...rest }: NavIconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn(styles.icon, className)}
        {...rest}
      >
        {paths}
      </svg>
    )
  }
}

const dot = (cx: number, cy: number, r = 1) => <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />

/** Overview: a panel with a latency line across it. */
export const OverviewIcon = icon(<>
  <rect x="3" y="4" width="18" height="16" rx="3" />
  <path className={styles.line} pathLength={1} d="M7 15.5l3-4 3 2 4-5" />
</>)

/** Monitors: a ping going out both ways from a point. */
export const MonitorsIcon = icon(<>
  {dot(12, 12, 1.75)}
  <g className={styles.near}>
    <path d="M8.5 8.5a5 5 0 0 0 0 7" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
  </g>
  <g className={styles.far}>
    <path d="M5.6 5.6a9 9 0 0 0 0 12.8" />
    <path d="M18.4 5.6a9 9 0 0 1 0 12.8" />
  </g>
</>)

/** Blacklists: a letter with a "blocked" mark on its corner. */
export const BlacklistsIcon = icon(<>
  <path d="M13 15H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6.5" />
  <path d="M2.5 5.5l7.5 5 7.5-5" />
  <g className={styles.badge}>
    <circle cx="18" cy="17.5" r="3.75" />
    <path d="M15.35 20.15l5.3-5.3" />
  </g>
</>)

/** Alerts: a bell, ringing. */
export const AlertsIcon = icon(<>
  <g className={styles.bell}>
    <path d="M17 15.5v-4.5a5 5 0 0 0-10 0v4.5l-1.5 2.5h13z" />
    <path d="M10 21a2 2 0 0 0 4 0" />
  </g>
  <path className={styles.ring} d="M19.5 4.5a6.5 6.5 0 0 1 2 4" />
  <path className={styles.ring} d="M4.5 4.5a6.5 6.5 0 0 0-2 4" />
</>)

/** Probes: the places readings are taken from, joined to the dashboard. */
export const ProbesIcon = icon(<>
  <circle cx="12" cy="12" r="2.5" />
  <circle className={styles.node} cx="5" cy="6" r="2" />
  <circle className={styles.node} cx="19" cy="6" r="2" />
  <circle className={styles.node} cx="12" cy="20" r="2" />
  <path d="M10.1 10.4L6.6 7.4" />
  <path d="M13.9 10.4l3.5-3" />
  <path d="M12 14.5V18" />
</>)

/** Game Server Ping: a controller. */
export const GamePingIcon = icon(<>
  <g className={styles.pad}>
    <path d="M7 7.5h10a4 4 0 0 1 4 4v2a3.5 3.5 0 0 1-6.3 2.1L14 14.5h-4l-.7 1.1A3.5 3.5 0 0 1 3 13.5v-2a4 4 0 0 1 4-4z" />
    <path d="M7.5 10v3" />
    <path d="M6 11.5h3" />
    {dot(15.5, 10.75)}
    {dot(17.5, 12.75)}
  </g>
</>)

/** Settings: three sliders. */
export const SettingsIcon = icon(<>
  <path d="M4 7h9" />
  <path d="M17 7h3" />
  <path d="M4 12h3" />
  <path d="M11 12h9" />
  <path d="M4 17h11" />
  <path d="M19 17h1" />
  <circle className={styles.knob} cx="15" cy="7" r="2" />
  <circle className={styles.knob} cx="9" cy="12" r="2" />
  <circle className={styles.knob} cx="17" cy="17" r="2" />
</>)

/** Guides: an open book. */
export const GuidesIcon = icon(<>
  <path d="M12 7v13" />
  <path d="M12 7c-2-1.5-5-2-8-1.5v13c3-.5 6 0 8 1.5" />
  <path className={styles.page} d="M12 7c2-1.5 5-2 8-1.5v13c-3-.5-6 0-8 1.5" />
</>)

/** Patch notes: a page of notes with a new one marked. */
export const PatchNotesIcon = icon(<>
  <path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9" />
  <path d="M9 12h6" />
  <path d="M9 16h4" />
  <g className={styles.spark}>
    <path d="M18 2v4" />
    <path d="M16 4h4" />
  </g>
</>)
