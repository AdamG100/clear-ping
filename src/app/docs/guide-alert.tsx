import type { ReactNode } from 'react'
import { Alert, type AlertTone } from '@/components/arc/alert/alert'
import type { AlertKind } from '@/lib/docs/alerts'

/**
 * A guide's `> [!NOTE]` and its kin, drawn as Arc's Alert: each kind has its
 * own tone, icon and title. The body keeps its Markdown (links, code, lists).
 */

const KINDS: Record<AlertKind, { title: string; tone: AlertTone }> = {
  note: { title: 'Note', tone: 'info' },
  tip: { title: 'Tip', tone: 'success' },
  important: { title: 'Important', tone: 'info' },
  warning: { title: 'Warning', tone: 'warning' },
  caution: { title: 'Caution', tone: 'danger' },
}

export function GuideAlert({ kind, children }: { kind: AlertKind; children: ReactNode }) {
  const { title, tone } = KINDS[kind]
  return (
    <div className="my-5">
      <Alert tone={tone} title={title}>
        <div className="text-sm leading-relaxed [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2">{children}</div>
      </Alert>
    </div>
  )
}
