'use client'

import { useEffect } from 'react'
import dynamic from 'next/dynamic'
import { PaneSkeleton } from './skeleton'

/**
 * The pages that are not the one opened with. Each is its own file for the
 * browser, fetched when it is first needed, so opening ClearPing does not mean
 * downloading and starting every page of it. `usePreloadPages` fetches the
 * rest once the page has settled, so moving to one is as quick as before.
 */

// Not drawn on the server: nothing on these pages is known until the browser asks for it.
const loading = () => <PaneSkeleton />

const settings = () => import('../settings/settings-page')
const alerts = () => import('../alerts/alerts-view')
const blacklists = () => import('../blacklists/blacklists-page')
const gamePing = () => import('../game-ping/game-ping-page')
const routing = () => import('../routing/routing-page')
const prefix = () => import('../routing/prefix-page')
const patchNotes = () => import('./patch-notes')
const targetForms = () => import('../targets/target-page')

export const SettingsPage = dynamic(() => settings().then(module => module.SettingsPage), { loading, ssr: false })
export const AlertsView = dynamic(() => alerts().then(module => module.AlertsView), { loading, ssr: false })
export const BlacklistsPage = dynamic(() => blacklists().then(module => module.BlacklistsPage), { loading, ssr: false })
export const GamePingPage = dynamic(() => gamePing().then(module => module.GamePingPage), { loading, ssr: false })
export const RoutingPage = dynamic(() => routing().then(module => module.RoutingPage), { loading, ssr: false })
export const PrefixPage = dynamic(() => prefix().then(module => module.PrefixPage), { loading, ssr: false })
export const PatchNotesPage = dynamic(() => patchNotes().then(module => module.PatchNotesPage), { loading, ssr: false })
export const AddTargetPage = dynamic(() => targetForms().then(module => module.AddTargetPage), { loading, ssr: false })
export const EditTargetPage = dynamic(() => targetForms().then(module => module.EditTargetPage), { loading, ssr: false })

/** Fetch every other page once the browser has nothing better to do. */
export function usePreloadPages(ready: boolean) {
  useEffect(() => {
    if (!ready) return
    const load = () => {
      for (const page of [alerts, blacklists, settings, routing, prefix, gamePing, patchNotes, targetForms]) void page().catch(() => {})
    }
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(load, { timeout: 5000 })
      return () => window.cancelIdleCallback(handle)
    }
    const timer = window.setTimeout(load, 2000)
    return () => window.clearTimeout(timer)
  }, [ready])
}
