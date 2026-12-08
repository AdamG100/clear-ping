'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { ThemeSwitch } from '@/components/arc/theme-switch/theme-switch'
import { BrandMark } from '../_components/shell/brand-mark'
import { useTheme } from '../_components/shell/use-theme'

/**
 * The bar across the top of the documentation. A visitor who is not signed in
 * has no sidebar to find their way with, so this is all there is: where they
 * are, the way back to the dashboard, and the theme.
 */
export function DocsHeader() {
  const [theme, setTheme] = useTheme()
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/90 pt-(--safe-top) backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-[90rem] items-center gap-3 pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))]">
        <Link href="/docs" className="flex min-w-0 items-center gap-3 text-foreground no-underline">
          <BrandMark />
          <span className="truncate font-display text-base font-medium tracking-tight">ClearPing documentation</span>
        </Link>
        <div className="ml-auto flex items-center gap-3">
          <Link href="/" prefetch={false} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
            <span>Dashboard</span>
          </Link>
          <ThemeSwitch theme={theme} iconOnly onThemeChange={next => setTheme(next)} />
        </div>
      </div>
    </header>
  )
}
