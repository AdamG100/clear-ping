'use client'

import { ArrowRight } from 'lucide-react'
import { MONITOR_KIND_INFO, MONITOR_KINDS, type MonitorKind } from '@/lib/targets/kinds'
import { KIND_ICON } from '../monitors/kind-icon'
import { PageFrame } from './target-page'

/**
 * The first step of Add monitor: what is to be monitored. Blacklist checks are
 * not offered: they are added from the Blacklists page. Each card opens
 * the form with that kind chosen. A grid of choices that go to another page,
 * so buttons rather than Arc's radio cards, which select instead of going on.
 */
export function KindPicker({ onChoose, onClose }: { onChoose: (kind: MonitorKind) => void; onClose: () => void }) {
  return (
    <PageFrame title="Add a monitor" description="What do you want to monitor? The next step asks for the details." onBack={onClose} wide>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {MONITOR_KINDS.filter(kind => kind !== 'blacklist').map(kind => {
          const info = MONITOR_KIND_INFO[kind]
          const Icon = KIND_ICON[kind]
          return (
            <li key={kind} className="flex">
              <button
                type="button"
                onClick={() => onChoose(kind)}
                className="group flex w-full items-start gap-3 rounded-2xl border border-border bg-background p-4 text-left transition-colors hover:border-accent outline-none focus-visible:ring-2 focus-visible:ring-(--focus-color)"
              >
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface text-foreground">
                  <Icon size={18} strokeWidth={1.75} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-foreground">{info.title}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{info.description}</span>
                </span>
                <ArrowRight size={16} strokeWidth={1.75} aria-hidden className="mt-1 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>
            </li>
          )
        })}
      </ul>
    </PageFrame>
  )
}
