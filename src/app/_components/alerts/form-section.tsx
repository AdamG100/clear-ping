import type { ReactNode } from 'react'

type Tone = 'neutral' | 'series-1' | 'series-2' | 'series-4'

/**
 * One question of the alert form, in a panel tinted with a colour of its own
 * as Create monitor's are: its number, what it asks and one short line, then
 * its fields. `number` is left out for the options nobody has to answer.
 */
export function FormSection({ number, tone = 'neutral', title, hint, children }: {
  number?: number
  tone?: Tone
  title: string
  hint?: string
  children: ReactNode
}) {
  const colour = tone === 'neutral' ? 'var(--text-secondary)' : `var(--${tone})`
  return (
    <section
      className="space-y-4 rounded-2xl border p-4 @2xl/main:p-5"
      style={{
        background: `color-mix(in oklab, ${colour} 5%, var(--surface))`,
        borderColor: `color-mix(in oklab, ${colour} 22%, var(--border))`,
      }}
    >
      <div className="space-y-0.5">
        <h2 className="flex items-center gap-2 text-sm font-medium text-foreground">
          {number !== undefined && (
            <span
              className="grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-medium tabular-nums"
              style={{ color: colour, background: `color-mix(in oklab, ${colour} 16%, var(--surface))` }}
            >
              {number}
            </span>
          )}
          {title}
        </h2>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0 space-y-4 text-foreground">{children}</div>
    </section>
  )
}
