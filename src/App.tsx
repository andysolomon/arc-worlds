import {
  Brush as BrushIcon,
  Hourglass,
  Eye,
  Orbit,
  Compass,
  Settings,
  Plus,
  BookOpen,
  Telescope,
  Pause,
  Play,
  MousePointer2,
  Check,
  Bookmark,
  GitBranch,
  RotateCcw,
  Mouse,
} from 'lucide-react'
import { localItems, saveLocal } from './lib/local-library'
import { starDot } from './lib/systems'
import { ScanPanel } from './components/ScanPanel'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Destination } from './components/Home'
import type { Brush, Point } from './engine/brush'
import { referenceAge } from './lib/deep-time'
import type { historyAt } from './lib/history'
import { isGas, PALETTES } from './engine/palettes'
import { SettingsModal } from './components/SettingsModal'
import { SystemsPanel } from './components/SystemsPanel'
import { Viewport } from './components/Viewport'
import { MOONS, PRESETS, SOLAR, isLittleWorldsOriginal, typeOf } from './data/presets'
import { MILKY_WAY } from './data/systems'
import { climateForBody, standaloneClimate, withSystemClimates } from './engine/climate'
import { parentOf } from './engine/planets'
import { loadDisplay, nebulaCss, saveDisplay, type DisplayOptions } from './lib/display'
import type { CatalogWorld } from './lib/catalog'
import { CURRENT_PARAMS, sanitize } from './lib/params'
import {
  addMoon,
  addRolledWorld,
  addWorld,
  duplicateBody,
  editableCopy,
  hasRoom,
  sanitizeSystem,
} from './lib/systems'
import type { ScanResult } from './lib/scan'
import {
  getSystem,
  getWorld,
  listSystems,
  listWorlds,
  saveSystem,
  saveWorld,
  type SavedSystem,
  type SavedWorld,
} from './lib/api'
import { CURRENT_GENERATOR_VERSION, type PlanetParams, type PresetKey, type SystemDef } from './engine/types'
import './styles.css'
import './workspace.css'
import './atlas.css'
import './observe.css'
import type { CameraMove } from './engine/viewport'
import { LookButtons } from './components/LookButtons'

const Observe = lazy(() => import('./components/Observe'))

const Home = lazy(() => import('./components/Home'))
const Spectrum = lazy(() => import('./components/Spectrum'))
const BrushTools = lazy(() => import('./components/BrushTools'))
const Timeline = lazy(() => import('./components/Timeline'))
const OrbitMap = lazy(() => import('./components/OrbitMap'))

function resume() {
  try {
    const draft = JSON.parse(localStorage.getItem('arc.current') ?? 'null')
    if (typeof draft?.name === 'string' && draft.params) {
      const params = sanitize(draft.params)
      return {
        restored: true,
        name: draft.name,
        params,
        locked: !!draft.locked || !!params.texture || isLittleWorldsOriginal(params),
      }
    }
  } catch {
    /* A new world is always available. */
  }
  return { name: 'Peachmoss', params: CURRENT_PARAMS, locked: false }
}

// Load the editing controls and full catalog only when requested.
const SculptPanel = lazy(async () => {
  const module = await import('./components/SculptPanel')
  return { default: module.SculptPanel }
})

const WorldsPanel = lazy(async () => {
  const module = await import('./components/WorldsPanel')
  return { default: module.WorldsPanel }
})

type Tab = 'solar' | 'worlds'
const panelTitles = {
  build: ['Surface studio', BrushIcon],
  browse: ['World atlas', BookOpen],
  analyze: ['Spectrometer', Telescope],
  system: ['Star systems', Orbit],
  time: ['Deep time', Hourglass],
} as const

const SPEEDS: Array<[number, string]> = [
  [0, 'Pause'],
  [0.5, '½×'],
  [1, '1×'],
  [4, '4×'],
  [20, '20×'],
]

const FINE_TERRAIN_KEYS = new Set<keyof PlanetParams>([
  'terrainType',
  'terrainAmplitude',
  'terrainSharpness',
  'terrainOffset',
  'terrainPeriod',
  'terrainPersistence',
  'terrainLacunarity',
  'terrainOctaves',
  'terrainLayers',
  'bumpStrength',
  'bumpOffset',
])

/** Read a share link out of the address bar: /w/:slug for a world, /s/:slug for a system. */
function routeFromLocation(): { kind: 'w' | 's'; slug: string } | null {
  const m = /^\/([ws])\/([A-Za-z0-9_-]{3,64})$/.exec(window.location.pathname)
  return m ? { kind: m[1] as 'w' | 's', slug: m[2] } : null
}

export default function App() {
  const [tab, setTab] = useState<Tab>('worlds')
  const [initial] = useState(resume)
  const [worldsView, setWorldsView] = useState<Destination>(routeFromLocation() ? 'observe' : 'home')
  const [name, setName] = useState(initial.name)
  const [params, setParams] = useState<PlanetParams>(initial.params)
  const [worldLocked, setWorldLocked] = useState(initial.locked)
  const [moment, showMoment] = useState<ReturnType<typeof historyAt> | null>(null)
  const [missionIndex, pickMission] = useState(0)
  const [tool, choose] = useState<Brush | null>(null)
  const [radius, onRadius] = useState(0.24)
  const [editingOrbit, setMap] = useState(false)
  const map = tab === 'solar' && editingOrbit
  useEffect(() => {
    if (tab !== 'solar') setMap(false)
  }, [tab])

  const [sun, setSun] = useState(0.38)
  const [report, setReport] = useState('')
  const [notice, notify] = useState('')
  const project = useRef<((x: number, y: number) => Point | null) | null>(null)
  const screen = tab === 'solar' ? 'system' : worldsView
  const camera = useRef<((action: CameraMove) => void) | null>(null)
  const copyDialog = useRef<HTMLDialogElement>(null)
  const observing = screen === 'observe'
  const home = screen === 'home' || screen === 'expeditions'
  const preview = screen === 'time' ? moment : null
  useEffect(() => {
    if (screen !== 'time') showMoment(null)
  }, [screen])
  const rocky = !isGas(PALETTES[params.preset] ?? PALETTES.temperate)
  const land = screen === 'land' && rocky
  const painting = screen === 'build' && rocky && !worldLocked && !params.texture
  const last = params.strokes?.at(-1)
  useEffect(() => {
    setReport('')
  }, [params.strokes])
  const visitedSeed = observing ? params.seed : null
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [screen, map, visitedSeed])
  // Keep the last studio session safe while the visitor travels between worlds.
  const draft = useRef<{ name: string; params: PlanetParams } | null>(
    !initial.locked && initial.restored ? initial : null,
  )
  useEffect(() => {
    if (screen === 'build' && !worldLocked) draft.current = { name, params }
  }, [screen, worldLocked, name, params])
  useEffect(() => {
    const persist = () => {
      try {
        localStorage.setItem(
          'arc.current',
          JSON.stringify(draft.current ?? { name, params, locked: worldLocked }),
        )
      } catch {
        notify('This browser could not store the draft. Save a link to keep it.')
      }
    }
    // Coalesce sliders, but flush a pending edit even on an immediate reload.
    const timer = window.setTimeout(persist, 180)
    window.addEventListener('pagehide', persist)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', persist)
    }
  }, [name, params, worldLocked])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => notify(''), 4500)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!painting) choose(null)
  }, [painting])
  const [system, setSystem] = useState<SystemDef>(MILKY_WAY)
  const [selectedBodyIndex, setSelectedBodyIndex] = useState<number | null>(null)
  const [view, setView] = useState<'single' | 'system'>('single')
  const [sizeMode, setSizeMode] = useState<'same' | 'scale'>('same')
  const [timeScale, setTimeScale] = useState(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1,
  )
  const [display, setDisplay] = useState<DisplayOptions>(loadDisplay)
  const [creating, setCreating] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const [scan, setScan] = useState<ScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanNonce, setScanNonce] = useState(0)
  const [resetNonce, setResetNonce] = useState(0)

  const [localWorlds, setLocalWorlds] = useState(() => localItems('worlds'))
  const [localSystems, setLocalSystems] = useState(() => localItems('systems'))
  const [remoteWorlds, setWorlds] = useState<SavedWorld[]>([])
  const [galleryLoading, setGalleryLoading] = useState(false)
  const [galleryError, setGalleryError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedSlug, setSavedSlug] = useState<string | null>(null)
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null)
  const [addedSlug, setAddedSlug] = useState<string | null>(null)

  const [remoteSystems, setSystems] = useState<SavedSystem[]>([])
  const worlds = useMemo(() => [...localWorlds, ...remoteWorlds], [localWorlds, remoteWorlds])
  const systems = useMemo(() => [...localSystems, ...remoteSystems], [localSystems, remoteSystems])
  const [systemsLoading, setSystemsLoading] = useState(false)
  const [systemsError, setSystemsError] = useState<string | null>(null)
  const [systemSaving, setSystemSaving] = useState(false)
  const [savedSystemSlug, setSavedSystemSlug] = useState<string | null>(null)

  const scanTimer = useRef<number | null>(null)
  const panelScroll = useRef<HTMLDivElement | null>(null)

  // Params handed to the engine. `view`, `timeScale` and the display toggles
  // are render concerns, not part of the world's identity, so they are merged
  // in only here.
  const climateSystem = useMemo(() => withSystemClimates(system), [system])
  const activeClimate = useMemo(() => {
    const selected = selectedBodyIndex == null ? null : system.bodies[selectedBodyIndex]
    const body =
      selected &&
      selected.params.preset === params.preset &&
      selected.params.seed === params.seed &&
      selected.params.generatorVersion === params.generatorVersion
        ? selected
        : system.bodies.find(
            (candidate) =>
              candidate.params.preset === params.preset &&
              candidate.params.seed === params.seed &&
              candidate.params.generatorVersion === params.generatorVersion,
          )
    return body ? climateForBody(system, body) : standaloneClimate(params)
  }, [params, selectedBodyIndex, system])

  const historicalAge =
    view === 'system' ? undefined : preview ? preview.age || undefined : referenceAge(params)
  const enginePar = useMemo<PlanetParams>(
    () => ({
      ...(preview?.params ?? params),
      ...(historicalAge
        ? {
            historicalAge,
            texture: historicalAge === 4000 ? 'images2k/mars.jpg' : 'history/earth.webp',
            cloudTexture: historicalAge === 4000 ? null : 'images2k/earthclouds.png',
            atmoColor: historicalAge === 3000 ? 0xeca364 : historicalAge === 4000 ? 0xe1b597 : 0x8fc7ff,
            clouds: historicalAge === 3000 ? 0.48 : 0.35,
            glow: 0.42,
          }
        : {}),
      climate: preview ? standaloneClimate(preview.params) : activeClimate,
      landed: land,
      observing: observing || !!preview,
      ...(land ? { lightAz: sun, lightEl: 0.55 } : {}),
      mode: view === 'system' ? 'system' : 'single',
      sizeMode,
      timeScale,
      autoRotate: timeScale > 0 && !preview && !(painting && tool) && !land && !map,
      showPaths: display.paths && !land && !historicalAge,
      showLabels: display.labels,
      showMoons: display.moons && !historicalAge,
      sky: display.sky || land,
      pauseOnHover: display.pauseOnHover,
      starDensity: display.starDensity,
      starBright: display.starBright,
      exposure: display.exposure,
    }),
    [
      params,
      historicalAge,
      activeClimate,
      view,
      sizeMode,
      timeScale,
      display,
      preview,
      painting,
      tool,
      land,
      sun,
      map,
      observing,
    ],
  )

  const toggleDisplay = useCallback((k: 'paths' | 'labels' | 'moons' | 'sky') => {
    setDisplay((d) => ({ ...d, [k]: !d[k] }))
  }, [])

  const setDisplayField = useCallback(<K extends keyof DisplayOptions>(k: K, v: DisplayOptions[K]) => {
    setDisplay((d) => ({ ...d, [k]: v }))
  }, [])

  // Persisted outside the updater, which must stay pure under StrictMode.
  useEffect(() => saveDisplay(display), [display])

  // Each destination starts at its first decision. Keeping the scroll offset
  // from a long Systems editor used to open a newly visited reference world
  // halfway down its disabled sliders, hiding the explanation and Clone action.
  useEffect(() => {
    if (panelScroll.current) panelScroll.current.scrollTop = 0
  }, [tab, worldsView, selectedBodyIndex, worldLocked])

  /* --- share links ------------------------------------------------------ */

  useEffect(() => {
    const route = routeFromLocation()
    if (!route) return
    // A dead link should still leave a usable app, so every failure falls back
    // to the world builder rather than an error page.
    const clear = () => window.history.replaceState(null, '', '/')

    if (route.kind === 'w') {
      getWorld(route.slug)
        .then((w) => {
          setParams(sanitize(w.params))
          setName(w.name)
          setSavedSlug(w.slug)
          setWorldLocked(isLittleWorldsOriginal(w.params) || !!w.params.texture)
          setTab('worlds')
          setWorldsView('observe')
        })
        .catch(clear)
    } else {
      getSystem(route.slug)
        .then((s) => {
          setSystem(sanitizeSystem(s.def))
          setSavedSystemSlug(s.slug)
          setTab('solar')
          setView('system')
        })
        .catch(clear)
    }
  }, [])

  /* --- galleries -------------------------------------------------------- */

  const refreshGallery = useCallback(() => {
    setGalleryLoading(true)
    setGalleryError(null)
    listWorlds()
      .then(setWorlds)
      .catch(() => setGalleryError('Reopen Worlds to retry.'))
      .finally(() => setGalleryLoading(false))
  }, [])

  const refreshSystems = useCallback(() => {
    setSystemsLoading(true)
    setSystemsError(null)
    listSystems()
      .then(setSystems)
      .catch(() => setSystemsError('Could not reach the gallery. Reopen Systems to retry.'))
      .finally(() => setSystemsLoading(false))
  }, [])

  useEffect(() => {
    // Both galleries feed both tabs now: the systems tab can add a saved
    // world, and the worlds tab can aim a world at any saved system.
    if (tab === 'worlds' || tab === 'solar') {
      refreshGallery()
      refreshSystems()
    }
  }, [tab, refreshGallery, refreshSystems])

  /* --- editing ---------------------------------------------------------- */

  const setParam = useCallback(
    <K extends keyof PlanetParams>(k: K, v: PlanetParams[K]) => {
      if (worldLocked) return
      // Changing the seed means this is no longer the real planet, so drop its
      // photographic map and fall back to procedural terrain. It also starts a
      // fresh world, so it is an explicit opt-in to the current generator; an
      // untouched v1 payload remains v1 when merely opened or edited.
      if (window.location.pathname.startsWith('/w/')) window.history.replaceState(null, '', '/')
      setParams((s) => ({
        ...s,
        [k]: v,
        ...(k === 'seed' ? { strokes: undefined, terrainSeed: undefined } : null),
        ...(k === 'strokes' || k === 'seed' || FINE_TERRAIN_KEYS.has(k)
          ? { generatorVersion: CURRENT_GENERATOR_VERSION, texture: null, cloudTexture: null }
          : null),
      }))
      setScan(null)
      setSavedSlug(null)
      setSelectedBodyIndex(null)
    },
    [worldLocked],
  )

  const applyPreset = useCallback((key: PresetKey) => {
    const p = PRESETS.find((x) => x.key === key)
    setParams((s) => ({
      ...s,
      ...(p?.def ?? {}),
      generatorVersion: CURRENT_GENERATOR_VERSION,
      preset: key,
      strokes: undefined,
      terrainSeed: undefined,
      texture: null,
      cloudTexture: null,
    }))
    setScan(null)
    setSavedSlug(null)
    setSelectedBodyIndex(null)
    setWorldLocked(false)
  }, [])

  /** Atlas neighbors and clickable moons use the same reference identity. */
  const visitReference = useCallback(
    (w: { preset: PresetKey; seed: number }) => {
      const m = [...SOLAR, ...MOONS].find((x) => x.key === w.preset && x.params.seed === w.seed)
      if (!m) return
      setParams({
        ...CURRENT_PARAMS,
        ...m.params,
        generatorVersion: CURRENT_GENERATOR_VERSION,
        preset: m.key,
      })
      window.history.replaceState(null, '', '/')
      setName(m.name)
      setScan(null)
      setSavedSlug(null)
      setWorldLocked(true)
      setSelectedBodyIndex(
        system.bodies.findIndex((body) => body.params.preset === w.preset && body.params.seed === w.seed),
      )
      setView('single')
      setTab('worlds')
      setWorldsView('observe')
    },
    [system],
  )

  /* --- systems ---------------------------------------------------------- */

  /** Select or replace the system on screen. */
  const chooseSystem = useCallback((def: SystemDef) => {
    setSystem(def)
    setSelectedBodyIndex(null)
    setSavedSystemSlug(null)
    // Choosing a system means wanting to look at it, not at whichever single
    // world happened to be on screen beforehand.
    setView('system')
    if (window.location.pathname.startsWith('/s/')) window.history.replaceState(null, '', '/')
  }, [])

  /**
   * Whether the system on screen would take another world.
   *
   * Adding to a read-only system means adding to a copy of it, so the question
   * is really about the copy — which is what `addWorld` builds, and the same
   * test it applies before it will take anything.
   */
  const systemTakesAnother = useMemo(() => hasRoom(editableCopy(system)), [system])

  /**
   * Where going back leads from whatever is on screen.
   *
   * Derived rather than remembered, so it cannot disagree with what is being
   * shown: a moon returns to the planet it orbits, a planet to the system it
   * belongs to, and a world of your own — which is not in any system yet —
   * offers to join one instead.
   */
  const back = useMemo(() => {
    if (view === 'system') return null
    const measured = parentOf(params)
    if (measured) {
      const host = SOLAR.find((x) => x.key === measured.key)
      if (host) return { kind: 'planet' as const, label: host.name, host }
    }
    const mine = system.bodies.find(
      (b) =>
        b.orbits &&
        b.params.preset === params.preset &&
        b.params.seed === params.seed &&
        b.params.generatorVersion === params.generatorVersion,
    )
    const invented = mine && system.bodies.find((b) => b.name === mine.orbits)
    if (invented) return { kind: 'body' as const, label: invented.name, body: invented }
    const inSystem = system.bodies.some(
      (b) =>
        b.params.preset === params.preset &&
        b.params.seed === params.seed &&
        b.params.generatorVersion === params.generatorVersion,
    )
    if (inSystem) return { kind: 'system' as const, label: system.name }
    // Only offer to join a system that will actually take the world. A full
    // one can still be looked at, and says so instead of promising a place it
    // has no room for.
    if (!systemTakesAnother) return { kind: 'system' as const, label: system.name }
    return { kind: 'orphan' as const, label: system.name }
  }, [view, params, system, systemTakesAnother])

  const goBack = useCallback(() => {
    if (!back) return
    if (back.kind === 'planet' || back.kind === 'body') setWorldsView('observe')
    if (back.kind === 'planet') {
      setParams({
        ...CURRENT_PARAMS,
        ...back.host.params,
        generatorVersion: CURRENT_GENERATOR_VERSION,
        preset: back.host.key,
      })
      setName(back.host.name)
      setScan(null)
      setSavedSlug(null)
      setWorldLocked(true)
      return
    }
    if (back.kind === 'body') {
      setParams(sanitize(back.body.params))
      setSelectedBodyIndex(system.bodies.indexOf(back.body))
      setName(back.body.name)
      setScan(null)
      setSavedSlug(null)
      setWorldLocked(isLittleWorldsOriginal(back.body.params) || !!back.body.params.texture)
      return
    }
    if (back.kind === 'orphan') {
      // The button offers to put this world into the system, so the click has
      // to do it rather than merely show where it would have gone. Adding
      // first means the orbit that opens is the one it has just taken, and the
      // panel comes along so the new world is in the list as well as the sky.
      setSystem((s) => addWorld(s, name, params))
      setSavedSystemSlug(null)
      setTab('solar')
    }
    setTab('solar')
    setView('system')
  }, [back, name, params, system])

  /**
   * Clicking the planet in a moon's sky travels to it.
   *
   * The same journey the back button makes, because it is the same journey:
   * the planet up there and the planet named on the button are one body, and
   * two ways of reaching it that disagreed would be a bug waiting to happen.
   */
  const visitParent = useCallback(() => {
    if (back?.kind === 'planet' || back?.kind === 'body') goBack()
  }, [back, goBack])

  /** Visit one of the bodies in the current system. */
  const visitBody = useCallback(
    (i: number) => {
      const b = climateSystem.bodies[i]
      if (!b) return
      setParams(sanitize(b.params))
      setSelectedBodyIndex(i)
      setName(b.name)
      setScan(null)
      setSavedSlug(null)
      setWorldLocked(isLittleWorldsOriginal(b.params) || !!b.params.texture)
      setView('single')
      setTab('worlds')
      setWorldsView('observe')
    },
    [climateSystem],
  )

  /** Turn any reference world into a new editable member of the same family. */
  const cloneIntoWorlds = useCallback((sourceName: string, source: PlanetParams) => {
    const nextSeed = (Math.random() * 99_999) | 0
    setParams({
      ...sanitize(source),
      seed: nextSeed,
      generatorVersion: CURRENT_GENERATOR_VERSION,
      texture: null,
      cloudTexture: null,
    })
    setName(`${sourceName} Clone`)
    setScan(null)
    setSavedSlug(null)
    setSelectedBodyIndex(null)
    setWorldLocked(false)
    setView('single')
    setTab('worlds')
    setWorldsView('build')
    if (window.location.pathname.startsWith('/w/')) window.history.replaceState(null, '', '/')
  }, [])

  const cloneCurrentWorld = useCallback(() => {
    cloneIntoWorlds(name, params)
  }, [cloneIntoWorlds, name, params])

  /*
   * Four ways in, one destination. Adding no longer forces the view to change:
   * both views already show the new world — a card in the body list, a planet
   * in orbit — and being thrown into the orbit view on every click made adding
   * several in a row unpleasant. Any of them invalidates the share link, since
   * the saved system no longer matches the one on screen.
   */

  /** Drop the world currently in the builder into the system. */
  const addCurrentWorld = useCallback(() => {
    if (worldLocked) return
    setSystem((s) => addWorld(s, name, params))
    setSavedSystemSlug(null)
  }, [name, params, worldLocked])

  /** Roll a new world of a given type — or of any type — straight into orbit. */
  const addRolled = useCallback((preset?: PresetKey) => {
    // Seeded out here rather than inside the updater: under StrictMode React
    // runs an updater twice, and a random seed drawn in there would roll two
    // different worlds and keep whichever ran last.
    const seed = (Math.random() * 99999) | 0
    setSystem((s) => addRolledWorld(s, preset, seed))
    setSavedSystemSlug(null)
  }, [])

  /**
   * Add a world from the gallery, from either the systems or the worlds tab.
   * A target makes that saved system the active one first, so the world lands
   * where it was aimed and the Systems tab is already showing the result.
   */
  const addSavedWorld = useCallback((w: SavedWorld, target?: SavedSystem | null) => {
    if (target) {
      setSystem(addWorld(sanitizeSystem(target.def), w.name, sanitize(w.params)))
      if (window.location.pathname.startsWith('/s/')) window.history.replaceState(null, '', '/')
    } else {
      setSystem((s) => addWorld(s, w.name, sanitize(w.params)))
    }
    setSavedSystemSlug(null)
    setAddedSlug(w.slug)
    window.setTimeout(() => setAddedSlug(null), 1600)
  }, [])

  /** Another world like the one already in orbit, further out. */
  /** Roll a moon into orbit around one of the system's own worlds. */
  const addMoonTo = useCallback((index: number) => {
    setSystem((s) => addMoon(s, index))
    setSavedSystemSlug(null)
  }, [])

  /**
   * Make a moon from Worlds home, and land in the builder with it.
   *
   * The ☾ button on the Systems tab rolls a satellite and leaves it in orbit;
   * this is the Worlds-home half of the same thing, and it has to end where
   * starting a new world of any other type ends — in the sculptor, with the
   * sliders. So the new system is built here rather than inside the updater:
   * the moon has to be found in it before it can be opened, and `addMoon`
   * sorts the bodies by distance, so its index is not knowable in advance.
   */
  const createMoon = useCallback(
    (hostIndex: number, preset?: PresetKey) => {
      const seed = (Math.random() * 99_999) | 0
      const next = addMoon(system, hostIndex, preset, seed)
      // Refused — a full system, or a parent that is itself a satellite. Say
      // nothing and change nothing rather than pretending a world was made.
      if (next === system) return
      const index = next.bodies.findIndex((b) => b.orbits && b.params.seed === seed)
      const moon = index === -1 ? null : next.bodies[index]
      if (!moon) return

      setSystem(next)
      setSavedSystemSlug(null)
      setParams(sanitize(moon.params))
      setName(moon.name)
      setSelectedBodyIndex(index)
      setScan(null)
      setSavedSlug(null)
      setWorldLocked(false)
      setView('single')
      setTab('worlds')
      setWorldsView('build')
      if (window.location.pathname.startsWith('/w/')) window.history.replaceState(null, '', '/')
    },
    [system],
  )

  const duplicateWorld = useCallback((i: number) => {
    setSystem((s) => duplicateBody(s, i))
    setSavedSystemSlug(null)
  }, [])

  const onSaveSystem = useCallback(async () => {
    setSystemSaving(true)
    setSystemsError(null)
    try {
      const s = await saveSystem(system)
      setSavedSystemSlug(s.slug)
      notify('System saved. Share the link in your address bar.')
      window.history.replaceState(null, '', s.slug.startsWith('local:') ? '/' : `/s/${s.slug}`)
      try {
        await navigator.clipboard?.writeText(`${window.location.origin}/s/${s.slug}`)
      } catch {
        // Clipboard permission is not essential — the URL bar already updated.
      }
      setSystems((prev) => [s, ...prev.filter((x) => x.slug !== s.slug)])
    } catch {
      try {
        const slug = 'local:' + crypto.randomUUID()
        setLocalSystems(
          saveLocal('systems', {
            slug,
            name: system.name,
            def: system,
            dot: starDot(system),
            sub: 'On this device',
            createdAt: new Date().toISOString(),
          }),
        )
        setSavedSystemSlug(slug)
        window.history.replaceState(null, '', '/')
        notify('System saved on this device. Sharing needs a gallery connection.')
      } catch {
        notify('Could not save. Check browser storage and your connection.')
      }
    } finally {
      setSystemSaving(false)
    }
  }, [system])

  const openSavedSystem = useCallback((s: SavedSystem) => {
    setSystem(sanitizeSystem(s.def))
    setSavedSystemSlug(s.slug)
    setView('system')
    setMap(false)
    window.history.replaceState(null, '', s.slug.startsWith('local:') ? '/' : `/s/${s.slug}`)
  }, [])

  /* --- scan ------------------------------------------------------------- */

  const runScan = useCallback(() => {
    if (scanning) return
    setScanning(true)
    setScan(null)
    setScanNonce((n) => n + 1)
    if (scanTimer.current) window.clearTimeout(scanTimer.current)
    const token = window.setTimeout(() => {
      // The sweep animation has been masking the wait, so the profile chunk
      // has had 2.1 s of runway; a failed fetch just yields no reading.
      import('./lib/scan')
        .then((m) => m.computeScan(enginePar))
        .then((result) => {
          if (scanTimer.current === token) setScan(result)
        })
        .catch(() => {
          if (scanTimer.current === token) notify('Scan failed. Run the spectrometer again.')
        })
        .finally(() => {
          if (scanTimer.current === token) setScanning(false)
        })
    }, 2100)
    scanTimer.current = token
  }, [scanning, enginePar])
  useEffect(() => {
    if (scanTimer.current) window.clearTimeout(scanTimer.current)
    scanTimer.current = null
    setScanning(false)
    setScan(null)
  }, [params, activeClimate])

  useEffect(
    () => () => {
      if (scanTimer.current) window.clearTimeout(scanTimer.current)
    },
    [],
  )

  /* --- saving ----------------------------------------------------------- */

  const onSave = useCallback(async () => {
    if (worldLocked) return
    setSaving(true)
    try {
      const w = await saveWorld(name.trim() || 'Untitled world', params)
      setSavedSlug(w.slug)
      notify('World saved. Share the link in your address bar.')
      window.history.replaceState(null, '', w.slug.startsWith('local:') ? '/' : `/w/${w.slug}`)
      try {
        await navigator.clipboard?.writeText(`${window.location.origin}/w/${w.slug}`)
      } catch {
        // Clipboard permission is not essential — the URL bar already updated.
      }
      setWorlds((prev) => [w, ...prev.filter((x) => x.slug !== w.slug)])
    } catch {
      try {
        const slug = 'local:' + crypto.randomUUID()
        setLocalWorlds(
          saveLocal('worlds', {
            slug,
            name: name.trim() || 'Untitled world',
            params,
            dot: typeOf(params.preset).dot,
            sub: 'On this device',
            createdAt: new Date().toISOString(),
          }),
        )
        setSavedSlug(slug)
        window.history.replaceState(null, '', '/')
        notify('World saved on this device. Sharing needs a gallery connection.')
      } catch {
        notify('Could not save. Check browser storage and your connection.')
      }
    } finally {
      setSaving(false)
    }
  }, [name, params, worldLocked])

  const openWorld = useCallback((w: SavedWorld) => {
    setParams(sanitize(w.params))
    setSelectedBodyIndex(null)
    setName(w.name)
    setSavedSlug(w.slug)
    setWorldLocked(isLittleWorldsOriginal(w.params) || !!w.params.texture)
    setView('single')
    setTab('worlds')
    setWorldsView('observe')
    window.history.replaceState(null, '', w.slug.startsWith('local:') ? '/' : `/w/${w.slug}`)
  }, [])

  /**
   * Open anything on Worlds home.
   *
   * One entry point for the whole catalog, because a card is a card: a saved
   * world, a measured planet, a moon, a reconstruction, an exoplanet, a homage
   * and a world type all arrive here. Everything but a type is loaded whole and
   * locks itself by the identity rule the rest of the app already uses — a
   * canonical seed or a photographic map means a reference world, which you can
   * explore and scan but not overwrite. A type has no world yet, so it rolls
   * one.
   */
  const openCatalogWorld = useCallback(
    (w: CatalogWorld) => {
      if (w.saved) {
        openWorld(w.saved)
        return
      }
      if (w.preset) {
        const p = PRESETS.find((x) => x.key === w.preset)
        setParams({
          ...CURRENT_PARAMS,
          ...(p?.def ?? {}),
          preset: w.preset,
          seed: (Math.random() * 99_999) | 0,
        })
        setName(`New ${w.name}`)
        setWorldLocked(false)
      } else if (w.params) {
        setParams(sanitize(w.params))
        setName(w.name)
        setWorldLocked(isLittleWorldsOriginal(w.params) || !!w.params.texture)
      } else {
        return
      }
      setScan(null)
      setSavedSlug(null)
      setSelectedBodyIndex(null)
      setView('single')
      setTab('worlds')
      setWorldsView(w.preset ? 'build' : 'observe')
      if (window.location.pathname.startsWith('/w/')) window.history.replaceState(null, '', '/')
    },
    [openWorld],
  )

  const copyLink = useCallback((w: SavedWorld) => {
    navigator.clipboard
      ?.writeText(`${window.location.origin}/w/${w.slug}`)
      .then(() => {
        setCopiedSlug(w.slug)
        window.setTimeout(() => setCopiedSlug(null), 1600)
      })
      .catch(() => {})
  }, [])

  /**
   * Return to the Worlds collection after opening a planet from a saved-world
   * card or a system body. Keep the current world in memory so leaving and
   * returning is non-destructive, but put the collection controls back in
   * view instead of trapping the user inside the editor.
   */
  const goWorldsHome = useCallback(() => {
    setTab('worlds')
    setWorldsView('browse')
    setSelectedBodyIndex(null)
    setSavedSlug(null)
    // The Worlds workspace is about one world at a time, so it brings the
    // viewport back with it. This used to live on the tab button itself.
    setView('single')
    if (window.location.pathname.startsWith('/w/')) window.history.replaceState(null, '', '/')
  }, [])

  /**
   * The Systems counterpart, reached the same way — by its own pill.
   *
   * Switching the viewport is the whole point: the tab used to change the panel
   * and leave a single world sitting in the canvas, so "Systems" showed you
   * orbit controls for a system you could not see.
   */
  const goSystemsHome = useCallback(() => {
    setMap(false)
    setTab('solar')
    setView('system')
  }, [])

  /* --- render ----------------------------------------------------------- */

  useEffect(() => {
    function exit(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (screen === 'build') choose(null)
      if (screen === 'analyze' || screen === 'land' || screen === 'time') setWorldsView('observe')
    }
    window.addEventListener('keydown', exit)
    return () => window.removeEventListener('keydown', exit)
  }, [screen])

  function resumeDraft() {
    if (!draft.current) return
    setParams(draft.current.params)
    setName(draft.current.name)
    setWorldLocked(false)
    setSelectedBodyIndex(null)
    setSavedSlug(null)
    setScan(null)
    window.history.replaceState(null, '', '/')
    setWorldsView('build')
  }
  function go(dest: Destination) {
    if (dest === 'build' && preview) {
      takeMoment(true)
      return
    }
    if (dest === 'build' && worldLocked) {
      copyDialog.current?.showModal()
      return
    }
    setMap(false)
    setTab('worlds')
    setView('single')
    setWorldsView(dest)
  }
  function editOrbit(def: SystemDef) {
    if (def !== system) chooseSystem(def)
    goSystemsHome()
    setMap(true)
  }
  function takeMoment(branch: boolean) {
    if (!moment || (!branch && !moment.canScan)) return
    setName(moment.name + (branch ? ' branch' : ''))
    setParams(
      branch
        ? {
            ...moment.params,
            terrainSeed: moment.params.terrainSeed ?? moment.params.seed,
            seed: 100000 + Math.floor(Math.random() * 800000),
            texture: null,
            cloudTexture: null,
          }
        : moment.params,
    )
    setSelectedBodyIndex(null)
    setWorldLocked(!branch)
    setSavedSlug(null)
    window.history.replaceState(null, '', '/')
    setScan(null)
    setWorldsView(branch ? 'build' : 'analyze')
  }
  const preset = typeOf(params.preset)
  const subtitle =
    view === 'system'
      ? `${system.sub} · click a planet to visit it`
      : historicalAge
        ? 'Historical model · ' + historicalAge + ' Ma'
        : `seed ${params.seed} · ${preset.label.toLowerCase()} world`

  const panelTitle = home || observing || screen === 'land' ? null : panelTitles[screen]
  const PanelIcon = panelTitle?.[1]
  const parent = parentOf(params)
  return (
    <div className="app" data-screen={screen} data-map={map} data-result={screen === 'analyze' && !!scan}>
      {screen === 'home' && <div className="panorama" aria-hidden="true" />}
      <header>
        <div className="identity">
          <button className="brand" aria-label="Arc Worlds home" onClick={() => go('home')}>
            <img src="/favicon.svg" alt="" />
            <span>Arc Worlds</span>
          </button>
          <div
            role="tablist"
            aria-label="Library"
            onKeyDown={(e) => {
              if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return
              e.preventDefault()
              const solar = e.key === 'End' || (e.key !== 'Home' && tab !== 'solar')
              const next = e.currentTarget.querySelectorAll('button')[solar ? 1 : 0]
              next.focus()
              next.click()
            }}
          >
            <button
              role="tab"
              tabIndex={tab === 'worlds' ? 0 : -1}
              aria-selected={tab === 'worlds'}
              onClick={() => {
                setMap(false)
                goWorldsHome()
              }}
            >
              Worlds
            </button>
            <button
              role="tab"
              tabIndex={tab === 'solar' ? 0 : -1}
              aria-selected={tab === 'solar'}
              onClick={goSystemsHome}
            >
              Systems
            </button>
          </div>
        </div>
        <nav className="modes" aria-label="World mode">
          <button
            aria-pressed={observing || ['land', 'time', 'analyze'].includes(screen)}
            onClick={() => go('observe')}
          >
            <Eye />
            Observe
          </button>
          <button
            aria-pressed={screen === 'build'}
            aria-haspopup={worldLocked && !preview ? 'dialog' : undefined}
            onClick={() => go('build')}
          >
            <BrushIcon />
            Sculpt
          </button>
        </nav>
        <div className="actions">
          <button
            className="settings"
            title="Expeditions"
            aria-label="Expeditions"
            aria-pressed={screen === 'expeditions'}
            onClick={() => go('expeditions')}
          >
            <Compass />
          </button>
          <button
            className="settings"
            aria-label="Settings"
            title="Settings"
            aria-haspopup="dialog"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings />
          </button>
          {screen === 'home' ? (
            <button className="new-world" aria-haspopup="dialog" onClick={() => setCreating(true)}>
              <Plus />
              New world
            </button>
          ) : screen === 'expeditions' ? (
            <button onClick={goWorldsHome}>Browse</button>
          ) : tab === 'solar' ? (
            <button
              className="primary"
              disabled={systemSaving || !system.bodies.length}
              onClick={onSaveSystem}
            >
              <Bookmark />
              Save
            </button>
          ) : screen === 'time' ? (
            <button className="primary" disabled={!moment} onClick={() => takeMoment(true)}>
              <GitBranch />
              Branch
            </button>
          ) : (
            screen === 'build' && (
              <button className="primary" disabled={saving} onClick={onSave}>
                {savedSlug ? <Check /> : <Bookmark />}
                {saving ? 'Saving…' : savedSlug ? 'Saved' : 'Save'}
              </button>
            )
          )}
        </div>
      </header>

      <dialog
        className="copy-dialog"
        ref={copyDialog}
        aria-labelledby="copy-title"
        aria-describedby="copy-details"
      >
        <h2 id="copy-title">Sculpt a copy of {name}?</h2>
        <p id="copy-details">
          The original stays intact. Your editable copy uses a new seed, so its surface will look different.
        </p>
        <form method="dialog">
          <button>Cancel</button>
          <button className="primary" onClick={cloneCurrentWorld}>
            Clone {name} to build
          </button>
        </form>
      </dialog>
      <div className="stage">
        <div className="view">
          <Viewport
            onReport={setReport}
            project={project}
            camera={camera}
            params={enginePar}
            system={climateSystem}
            scanNonce={scanNonce}
            resetNonce={resetNonce}
            onPick={visitBody}
            onPickMoon={visitReference}
            onPickParent={visitParent}
            background={nebulaCss(display.nebula)}
          />
          {!home && !observing && !map && (
            <div className="title-block">
              <span className="eyebrow">{land ? 'Surface view' : preview ? 'Deep time' : subtitle}</span>
              <h2>{preview?.name ?? (view === 'system' ? system.name : name)}</h2>
              {land && parent && (
                <p>
                  {SOLAR.find((s) => s.key === parent.key)?.name ?? parent.key} ·{' '}
                  {((2 * Math.asin(parent.radius / parent.distance) * 180) / Math.PI).toFixed(1)}° across
                </p>
              )}
              {back && (screen === 'build' || screen === 'system') && (
                <button className="btn-back" onClick={goBack}>
                  ‹ {back.kind === 'orphan' ? 'Add to ' : ''}
                  {back.label}
                </button>
              )}
            </div>
          )}
          {screen === 'home' && (
            <div className="planet-controls">
              <span>
                <Mouse />
                Drag to rotate
              </span>
              <button
                aria-label={timeScale ? 'Pause' : 'Play'}
                title={timeScale ? 'Pause rotation' : 'Play rotation'}
                onClick={() => setTimeScale(timeScale ? 0 : 1)}
              >
                {timeScale ? <Pause /> : <Play />}
              </button>
              <button
                aria-pressed={display.pauseOnHover}
                aria-label="Hold on hover"
                title="Hold on hover"
                onClick={() => setDisplayField('pauseOnHover', !display.pauseOnHover)}
              >
                <MousePointer2 />
              </button>
              <button aria-label="Reset view" title="Reset view" onClick={() => setResetNonce((n) => n + 1)}>
                <RotateCcw />
              </button>
            </div>
          )}
          {screen === 'system' && !map && (
            <div className="clock">
              {SPEEDS.map(([v, label]) => (
                <button
                  key={label}
                  aria-pressed={timeScale === v}
                  onClick={() => {
                    choose(null)
                    setTimeScale(v)
                  }}
                >
                  {label}
                </button>
              ))}
              <button
                aria-pressed={display.pauseOnHover}
                onClick={() => setDisplayField('pauseOnHover', !display.pauseOnHover)}
              >
                Hold on hover
              </button>
            </div>
          )}
          {!home && !observing && !map && screen !== 'time' && (
            <div className="view-controls">
              {(screen === 'analyze' || screen === 'browse') && (
                <button onClick={() => go('observe')}>Visit world</button>
              )}
              {screen === 'build' && !tool && (
                <button
                  aria-label={timeScale ? 'Pause' : 'Play'}
                  onClick={() => setTimeScale(timeScale ? 0 : 1)}
                >
                  {timeScale ? <Pause /> : <Play />}
                </button>
              )}
              <button onClick={() => setResetNonce((n) => n + 1)}>Reset view</button>
              {screen === 'system' && view === 'system' && (
                <button onClick={() => editOrbit(system)}>Edit orbits ↗</button>
              )}
            </div>
          )}
          <Suspense fallback={null}>
            {map && (
              <OrbitMap
                key={system.bodies.map((b) => b.name).join('|')}
                system={system}
                change={chooseSystem}
                close={goSystemsHome}
              />
            )}
            {painting && (
              <BrushTools
                project={project}
                tool={tool}
                choose={choose}
                radius={radius}
                onRadius={onRadius}
                strokes={params.strokes ?? []}
                change={(strokes) => setParam('strokes', strokes)}
              />
            )}
            {screen === 'analyze' && scan && <Spectrum key={scanNonce} scan={scan} />}
          </Suspense>
          {land && (
            <div className="landing">
              <div className="row">
                <LookButtons move={(action) => camera.current?.(action)} />
                <button onClick={() => go('observe')}>Fly up ↑</button>
              </div>
              <label>
                Sun direction · {Math.round(sun * 360)}°
                <input
                  aria-label="Local sun direction"
                  aria-valuetext={Math.round(sun * 360) + '°'}
                  type="range"
                  min="0"
                  max="1"
                  step=".01"
                  value={sun}
                  onChange={(e) => setSun(+e.target.value)}
                />
              </label>
              <div className="sun-presets" role="group" aria-label="Local lighting">
                {(
                  [
                    ['Morning', 0.025],
                    ['Noon', 0.21],
                    ['Evening', 0.38],
                    ['Night', 0.71],
                  ] as const
                ).map(([label, value]) => (
                  <button key={label} aria-pressed={sun === value} onClick={() => setSun(value)}>
                    {label}
                  </button>
                ))}
              </div>
              {historicalAge ? (
                <small>Illustrative landing site · Local terrain and light are simulated.</small>
              ) : (
                <small>
                  Modeled mean {Math.round(activeClimate.meanSurfaceTemperatureK - 273.15)} °C ·{' '}
                  {activeClimate.stellarFlux.toPrecision(2)}× Earth sunlight
                </small>
              )}
            </div>
          )}
          {screen === 'land' && !rocky && (
            <div className="landing">
              This giant has no solid surface. <button onClick={goWorldsHome}>Find a rocky world</button>
            </div>
          )}
        </div>
      </div>
      <Suspense fallback={<p className="note">Loading workspace…</p>}>
        {observing && (
          <Observe
            name={name}
            params={enginePar}
            locked={worldLocked}
            rocky={rocky}
            go={go}
            visit={visitReference}
            camera={camera}
            speed={timeScale}
            setSpeed={setTimeScale}
            orbit={() => {
              if (
                back?.kind !== 'system' &&
                (parent || SOLAR.some((s) => s.key === params.preset && s.params.seed === params.seed))
              )
                chooseSystem(MILKY_WAY)
              goSystemsHome()
            }}
            back={goBack}
            parentName={back?.kind === 'planet' || back?.kind === 'body' ? back.label : undefined}
            resume={resumeDraft}
            returnTo={
              draft.current && draft.current.params !== params
                ? draft.current.name.trim() || 'untitled world'
                : null
            }
          />
        )}
        {home && (
          <Home
            creating={creating}
            closeCreator={() => setCreating(false)}
            name={name}
            params={enginePar}
            scan={scan}
            worlds={worlds}
            system={system}
            go={go}
            visit={openCatalogWorld}
            selected={missionIndex}
            pick={pickMission}
            orbit={editOrbit}
            expeditions={screen === 'expeditions'}
          />
        )}
        {!home && !observing && screen !== 'land' && (
          <aside className="panel">
            {panelTitle && PanelIcon && (
              <h2 className="instrument">
                <PanelIcon />
                {panelTitle[0]}
              </h2>
            )}
            <div className="panel-scroll" ref={panelScroll}>
              {screen === 'time' && (
                <Timeline
                  initial={params.preset === 'mars' || params.preset === 'noachian' ? 'Mars' : 'Earth'}
                  initialAge={referenceAge(params)}
                  show={showMoment}
                  branch={() => takeMoment(true)}
                  scan={() => takeMoment(false)}
                />
              )}
              {screen === 'build' && painting && (
                <div className="stroke-report" role="status">
                  {tool && <span className="eyebrow">{tool} · Drag on globe</span>}
                  {last ? (
                    <p>
                      Last stroke · {last.tool} · {Math.round((last.radius * 180) / Math.PI)}° radius
                      <br />
                      {report || 'Updating terrain…'}
                    </p>
                  ) : (
                    <p>
                      {tool ? 'Choose Rotate to move the globe again.' : 'Drag to rotate or choose a brush.'}
                    </p>
                  )}
                </div>
              )}
              {tab === 'solar' && (
                <SystemsPanel
                  system={system}
                  view={view}
                  sizeMode={sizeMode}
                  onView={(v) => {
                    setMap(false)
                    setView(v)
                  }}
                  onSizeMode={setSizeMode}
                  onVisit={visitBody}
                  onSystem={chooseSystem}
                  onAddCurrent={addCurrentWorld}
                  onAddRolled={addRolled}
                  onAddSaved={addSavedWorld}
                  onAddMoon={addMoonTo}
                  onDuplicate={duplicateWorld}
                  currentWorld={name}
                  canAddCurrent={!worldLocked}
                  worlds={worlds}
                  worldsError={galleryError}
                  onSave={onSaveSystem}
                  saving={systemSaving}
                  savedSlug={savedSystemSlug}
                  systems={systems}
                  systemsLoading={systemsLoading}
                  systemsError={systemsError}
                  onOpenSaved={openSavedSystem}
                />
              )}

              {tab === 'worlds' && (
                <>
                  {worldsView === 'build' && (
                    <Suspense fallback={<div className="note">Loading builder…</div>}>
                      <SculptPanel
                        params={params}
                        name={name}
                        onName={(v) => {
                          setName(v)
                          setSavedSlug(null)
                        }}
                        onParam={setParam}
                        onPreset={applyPreset}
                      />
                    </Suspense>
                  )}

                  {worldsView === 'analyze' && (
                    <ScanPanel worldName={name} scan={scan} scanning={scanning} onScan={runScan} />
                  )}

                  {worldsView === 'browse' && (
                    <Suspense fallback={<div className="note">Loading worlds…</div>}>
                      <WorldsPanel
                        worlds={worlds}
                        loading={galleryLoading}
                        error={galleryError}
                        onOpen={openCatalogWorld}
                        onCopyLink={copyLink}
                        copiedSlug={copiedSlug}
                        system={system}
                        systems={systems}
                        onAdd={addSavedWorld}
                        addedSlug={addedSlug}
                        onCreateMoon={createMoon}
                      />
                    </Suspense>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </Suspense>
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {settingsOpen && (
        <SettingsModal
          display={display}
          onToggle={toggleDisplay}
          onSet={setDisplayField}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  )
}
