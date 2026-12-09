import type { ReactNode } from 'react'

/**
 * The small pictures on the "nothing here yet" screens (empty-screen.tsx).
 * Each reuses the motif of its page's sidebar icon (sidebar/nav-icons.tsx), on
 * the same 24-unit grid with round line ends, but larger, with a soft fill:
 * lines are `currentColor`, the fill is the accent at low opacity.
 */
const SOFT = { fill: 'var(--accent)', fillOpacity: 0.14, stroke: 'none' } as const
const PAPER = { fill: 'var(--surface)' } as const

const dot = (cx: number, cy: number, r = 0.9) => <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />

const ART = {
  /** Overview: a panel with a latency line across it. */
  overview: <>
    <rect x="3" y="4" width="18" height="16" rx="3" {...PAPER} />
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M7 15.5l3-4 3 2 4-5 0 0V17H7z" {...SOFT} />
    <path d="M7 15.5l3-4 3 2 4-5" />
  </>,
  /** Monitors: a ping going out both ways from a point. */
  monitors: <>
    <circle cx="12" cy="12" r="9" {...SOFT} />
    {dot(12, 12, 1.6)}
    <path d="M8.5 8.5a5 5 0 0 0 0 7" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    <path d="M5.6 5.6a9 9 0 0 0 0 12.8" />
    <path d="M18.4 5.6a9 9 0 0 1 0 12.8" />
  </>,
  /** Blacklists: a letter with a "blocked" mark on its corner. */
  blacklists: <>
    <path d="M13 15H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6.5L13 15z" {...PAPER} />
    <path d="M2 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2l-8 5z" {...SOFT} />
    <path d="M13 15H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6.5" />
    <path d="M2.5 5.5l7.5 5 7.5-5" />
    <circle cx="18" cy="17.5" r="3.75" {...PAPER} />
    <circle cx="18" cy="17.5" r="3.75" />
    <path d="M15.35 20.15l5.3-5.3" />
  </>,
  /** Alerts: a bell. */
  alerts: <>
    <path d="M17 15.5v-4.5a5 5 0 0 0-10 0v4.5l-1.5 2.5h13z" {...SOFT} />
    <path d="M17 15.5v-4.5a5 5 0 0 0-10 0v4.5l-1.5 2.5h13z" />
    <path d="M10 21a2 2 0 0 0 4 0" />
    <path d="M19.5 4.5a6.5 6.5 0 0 1 2 4" />
    <path d="M4.5 4.5a6.5 6.5 0 0 0-2 4" />
  </>,
  /** Probes: the places readings are taken from, joined to the dashboard. */
  probes: <>
    <path d="M10.1 10.4L6.6 7.4" />
    <path d="M13.9 10.4l3.5-3" />
    <path d="M12 14.5V18" />
    <circle cx="12" cy="12" r="2.5" {...SOFT} />
    <circle cx="12" cy="12" r="2.5" />
    {[[5, 6], [19, 6], [12, 20]].map(([x, y]) => (
      <g key={`${x}-${y}`}>
        <circle cx={x} cy={y} r="2" {...PAPER} />
        <circle cx={x} cy={y} r="2" />
      </g>
    ))}
  </>,
  /** Game Server Ping: a controller. */
  game: <>
    <path d="M7 7.5h10a4 4 0 0 1 4 4v2a3.5 3.5 0 0 1-6.3 2.1L14 14.5h-4l-.7 1.1A3.5 3.5 0 0 1 3 13.5v-2a4 4 0 0 1 4-4z" {...SOFT} />
    <path d="M7 7.5h10a4 4 0 0 1 4 4v2a3.5 3.5 0 0 1-6.3 2.1L14 14.5h-4l-.7 1.1A3.5 3.5 0 0 1 3 13.5v-2a4 4 0 0 1 4-4z" />
    <path d="M7.5 10v3" />
    <path d="M6 11.5h3" />
    {dot(15.5, 10.75)}
    {dot(17.5, 12.75)}
  </>,
  /** Routing: a path across the internet to a watched address. */
  routing: <>
    <path d="M5 18c0-5 14-2 14-9" />
    <circle cx="5" cy="18" r="2" {...PAPER} />
    <circle cx="5" cy="18" r="2" />
    <circle cx="19" cy="7" r="3" {...SOFT} />
    <circle cx="19" cy="7" r="3" />
    {dot(19, 7, 1)}
    <circle cx="12" cy="13" r="1.25" {...PAPER} />
    <circle cx="12" cy="13" r="1.25" />
  </>,
  /** Activity and history: a page of lines, newest first. */
  history: <>
    <rect x="5" y="3" width="14" height="18" rx="2.5" {...PAPER} />
    <rect x="5" y="3" width="14" height="18" rx="2.5" />
    <path d="M5 3h14v5H5z" {...SOFT} />
    <path d="M9 12h6" />
    <path d="M9 16h4" />
  </>,
  /** Keys: an API key. */
  keys: <>
    <circle cx="8" cy="15" r="4.5" {...SOFT} />
    <circle cx="8" cy="15" r="4.5" />
    {dot(7, 16, 0.9)}
    <path d="M11.2 11.8L20 3" />
    <path d="M16 7l3 3" />
    <path d="M18 5l2 2" />
  </>,
  /** Security: a shield. */
  shield: <>
    <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" {...SOFT} />
    <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
    <path d="M9 12l2 2 4-4" />
  </>,
  /** Patch notes: a page of notes. */
  notes: <>
    <path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z" {...SOFT} />
    <path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9" />
    <path d="M9 12h6" />
    <path d="M9 16h4" />
    <path d="M18 2v4" />
    <path d="M16 4h4" />
  </>,
  /** Nothing matches a search. */
  search: <>
    <circle cx="10.5" cy="10.5" r="6.5" {...SOFT} />
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="M15.5 15.5L21 21" />
    <path d="M8.5 10.5h4" />
  </>,
  /** Something that is not here: an empty box. */
  missing: <>
    <path d="M3 8l9-4 9 4v9l-9 4-9-4z" {...SOFT} />
    <path d="M3 8l9-4 9 4v9l-9 4-9-4z" />
    <path d="M3 8l9 4 9-4" />
    <path d="M12 12v9" />
  </>,
} satisfies Record<string, ReactNode>

export type EmptyArtName = keyof typeof ART

export function EmptyArt({ name, size = 88 }: { name: EmptyArtName; size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={0.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ART[name]}
    </svg>
  )
}
