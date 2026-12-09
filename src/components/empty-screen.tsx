'use client'

import type { ReactNode } from 'react'
import { EmptyState } from '@/components/arc/empty-state/empty-state'
import { EmptyArt, type EmptyArtName } from '@/components/empty-art'
import styles from './empty-screen.module.css'

export interface EmptyScreenProps {
  /** Which picture (empty-art.tsx), the motif of the page's sidebar icon. */
  art: EmptyArtName
  /** What goes here, in a line. */
  title: string
  /** Why you would want it, or who can add it. */
  description: string
  /** The page's own add action. Leave out for a viewer who cannot add. */
  action?: ReactNode
  /** The guide on this, in the dashboard's /docs, like `/docs/monitors`. */
  guide?: string
  /** A smaller picture and less room, for a search that found nothing. */
  compact?: boolean
  className?: string
}

/**
 * The "nothing here yet" screen of every page: Arc's EmptyState with a
 * picture, the page's add action and a link to its guide. A search that finds
 * nothing uses `compact`.
 */
export function EmptyScreen({ art, title, description, action, guide, compact, className }: EmptyScreenProps) {
  const links = action || guide ? (
    <span className={styles.links}>
      {action}
      {guide && <a className={styles.guide} href={guide} target="_blank" rel="noreferrer noopener">Read the guide</a>}
    </span>
  ) : undefined
  return (
    <div className={[styles.screen, compact ? styles.compact : styles.wide, className].filter(Boolean).join(' ')}>
      <EmptyState
        icon={<span className={styles.art}><EmptyArt name={art} size={compact ? 56 : 88} /></span>}
        title={title}
        description={description}
        action={links}
      />
    </div>
  )
}
