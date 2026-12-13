import type { SavedSystem, SavedWorld } from './api'
import { sanitize } from './params'
import { sanitizeSystem } from './systems'

interface Library {
  worlds: SavedWorld[]
  systems: SavedSystem[]
}
export function localItems<K extends keyof Library>(key: K): Library[K] {
  try {
    const raw = JSON.parse(localStorage.getItem('arc.' + key) ?? '[]')
    if (Array.isArray(raw))
      return raw
        .filter(
          (x) => typeof x?.slug === 'string' && x.slug.startsWith('local:') && typeof x.name === 'string',
        )
        .map((x) =>
          key === 'worlds' ? { ...x, params: sanitize(x.params) } : { ...x, def: sanitizeSystem(x.def) },
        ) as Library[K]
  } catch {
    /* Unavailable storage should never block browsing the catalogue. */
  }
  return [] as unknown as Library[K]
}

export function saveLocal(key: 'worlds', item: SavedWorld): SavedWorld[]
export function saveLocal(key: 'systems', item: SavedSystem): SavedSystem[]
export function saveLocal(key: keyof Library, item: SavedWorld | SavedSystem) {
  const next = [item, ...localItems(key)]
  localStorage.setItem('arc.' + key, JSON.stringify(next))
  return next
}
