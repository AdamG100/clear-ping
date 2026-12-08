'use client'

import { useEffect, useState } from 'react'

/** The games' names by id, asked for once and kept: the breadcrumbs name a game by it. */
let names: Promise<Record<string, string>> | null = null

function loadNames(): Promise<Record<string, string>> {
  names ??= fetch('/api/game-ping')
    .then(response => (response.ok ? response.json() : { games: [] }))
    .then((body: { games?: { id: string; name: string }[] }) => Object.fromEntries((body.games ?? []).map(game => [game.id, game.name])))
    .catch(() => ({}))
  return names
}

/** The name of the game with this id, once it is known. */
export function useGameName(id: string | undefined): string | undefined {
  const [known, setKnown] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!id) return
    let current = true
    loadNames().then(each => current && setKnown(each))
    return () => {
      current = false
    }
  }, [id])
  return id ? known[id] : undefined
}
