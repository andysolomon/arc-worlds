import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Hourglass,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Mountain,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sun,
  Sunset,
  X,
} from 'lucide-react'
import { LookButtons } from './LookButtons'
import { ANCIENT, FICTION, SOLAR, MOONS, typeOf } from '../data/presets'
import { parentOf, realFor } from '../engine/planets'
import type { PlanetParams, PresetKey } from '../engine/types'
import type { CameraMove } from '../engine/viewport'
import { epochInfo } from '../lib/deep-time'
import { dayFor } from '../lib/systems'
import type { Destination } from './Home'

interface Props {
  name: string
  params: PlanetParams
  locked: boolean
  rocky: boolean
  go: (dest: Destination) => void
  visit: (target: { preset: PresetKey; seed: number }) => void
  speed: number
  setSpeed: (v: number) => void
  camera: RefObject<((action: CameraMove) => void) | null>
  orbit: () => void
  returnTo: string | null
  resume: () => void
  parentName?: string
  back: () => void
}

const notes: Record<string, string> = {
  Earth: 'Follow the cloud bands over the oceans, then swing around to the edge of daylight.',
  Mars: 'Look for a dark canyon cutting across rust-colored plains and ice at the poles.',
  Europa: 'Long fractures cross the ice. Land on the surface to see Jupiter above the horizon.',
  Titan: 'Amber haze hides a frozen landscape. On the ground, that same haze leaves a dim orange dusk over rounded pebbles of ice.',
  Jupiter: 'Bands of cloud race past one another. Visit the moons below to see this giant from the ground.',
  Saturn: 'Turn the planet to see sunlight fall through the gaps in its rings.',
}
const stops = [...SOLAR, ...MOONS]
const shots = [
  ['day', 'Daylight', Sun],
  ['crescent', 'Crescent', Sunset],
  ['wide', 'Wide view', Orbit],
] as const
export default function Observe({
  name,
  params: p,
  locked,
  rocky,
  go,
  visit,
  speed,
  setSpeed,
  camera,
  orbit,
  returnTo,
  resume,
  parentName,
  back,
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const [directions, setDirections] = useState(false)
  const padButton = useRef<HTMLButtonElement>(null)
  const focusButton = useRef<HTMLButtonElement>(null)
  const index = stops.findIndex((s) => s.key === p.preset && s.params.seed === p.seed)
  const current = stops[index]
  const description =
    current ?? [...ANCIENT, ...FICTION].find((s) => s.key === p.preset && s.params.seed === p.seed)
  const info = p.historicalAge ? epochInfo(p.historicalAge) : null
  const parent = parentOf(p)
  const real = realFor(p)
  const moons = (real?.moons ?? []).filter((m) => m.world)
  const day = Math.abs(real?.day ?? (parent ? parent.period * 24 : dayFor(p)))
  const move = (action: CameraMove) => camera.current?.(action)
  useEffect(() => {
    if (!expanded && !directions) return
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
      e.preventDefault()
      if (directions) {
        setDirections(false)
        padButton.current?.focus()
      } else {
        setExpanded(false)
        focusButton.current?.focus()
      }
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [expanded, directions])
  function hop(offset: number) {
    const target = stops[(index + offset + stops.length) % stops.length]
    visit({ preset: target.key, seed: target.params.seed! })
  }
  return (
    <>
      <section className="guide" aria-label="World guide" hidden={expanded}>
        <div className="kicker">
          {parent
            ? 'Moon of ' + parentName
            : real
              ? 'Solar system'
              : locked
                ? typeOf(p.preset).label + ' world'
                : 'Created world'}{' '}
          <i />
          {info
            ? p.historicalAge === 1000
              ? 'Plate model'
              : 'Illustration'
            : p.texture
              ? 'Mapped'
              : 'Procedural'}
        </div>
        <h1
          aria-live="polite"
          data-long={name.length > 11}
          style={{ '--letters': Math.max(1, ...name.split(/\s+/).map((word) => word.length)) } as React.CSSProperties}
        >
          {name || 'Untitled world'}
        </h1>
        <p>
          {(current && notes[current.name]) ||
            description?.sub ||
            typeOf(p.preset).label + ' world · Seed ' + p.seed}
        </p>
        {info ? (
          <div className="evidence">
            <p>{info.limits}</p>
            <a href={info.source[1]} target="_blank" rel="noreferrer">
              {info.source[0]} ↗
            </a>
          </div>
        ) : (
          <dl className="stats">
            <div>
              <dt>Mean temp.</dt>
              <dd>{Math.round(p.climate!.meanSurfaceTemperatureK - 273.15)} °C</dd>
            </div>
            <div>
              <dt>Rotation</dt>
              <dd>{day >= 48 ? (day / 24).toFixed(1) + ' d' : day.toFixed(1) + ' h'}</dd>
            </div>
            <div>
              <dt>Moons shown</dt>
              <dd>{p.showMoons === false ? 0 : (real?.moons.length ?? p.moons)}</dd>
            </div>
          </dl>
        )}
        <div className="visit-actions">
          {rocky && (
            <button className="primary" onClick={() => go('land')}>
              <Mountain />
              Land
            </button>
          )}
          <button onClick={() => go('time')} title="Explore Earth and Mars through time">
            <Hourglass />
            Time
          </button>
          <button onClick={orbit} title="Open current system">
            <Orbit />
            Orbit
          </button>
        </div>
        {!!moons.length && (
          <div className="links" aria-label="Visit a moon">
            <span>
              <Moon />
              Visit
            </span>
            {moons.map((m) => (
              <button key={m.n} onClick={() => visit(m.world!)}>
                {m.n}
              </button>
            ))}
          </div>
        )}
        <div className="links">
          {parentName && (
            <button onClick={back}>
              <ArrowLeft />
              {parentName}
            </button>
          )}
          {returnTo && (
            <button onClick={resume}>
              <RotateCcw />
              Resume {returnTo}
            </button>
          )}
        </div>
      </section>
      <div className="lens" role="group" aria-label="Camera views" hidden={expanded}>
        {shots.map(([id, label, Icon]) => (
          <button key={id} onClick={() => move(id)}>
            <Icon />
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        ref={focusButton}
        className="focus-planet"
        aria-pressed={expanded}
        onClick={() => setExpanded(!expanded)}
        aria-label={expanded ? 'Show guide' : 'Hide guide'}
        title={expanded ? 'Show guide (Escape)' : 'Hide guide'}
      >
        {expanded ? <Minimize2 /> : <Maximize2 />}
      </button>
      <div className="visit-footer">
        {current && !expanded && (
          <button className="nearby" aria-label="Previous world" onClick={() => hop(-1)}>
            <ChevronLeft />
            <span>{stops[(index + stops.length - 1) % stops.length].name}</span>
          </button>
        )}
        <div className="camera-strip" role="group" aria-label="Camera controls">
          <button
            aria-label={speed ? 'Pause' : 'Play'}
            title={speed ? 'Pause' : 'Play'}
            onClick={() => setSpeed(speed ? 0 : 1)}
          >
            {speed ? <Pause /> : <Play />}
          </button>
          <select value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-label="Simulation speed">
            {[0, 0.5, 1, 4, 20].map((n) => (
              <option key={n} value={n}>
                {n ? n + '×' : 'Off'}
              </option>
            ))}
          </select>
          <button aria-label="Zoom out" title="Zoom out (−)" onClick={() => move('out')}>
            <Minus />
          </button>
          <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => move('in')}>
            <Plus />
          </button>
          <button
            ref={padButton}
            aria-label="Rotate camera"
            title="Rotate camera"
            aria-expanded={directions}
            onClick={() => setDirections(!directions)}
          >
            {directions ? <X /> : <Crosshair />}
          </button>
          <button aria-label="Reset view" title="Reset view (Home)" onClick={() => move('day')}>
            <RotateCcw />
          </button>
          {directions && (
            <div className="direction-pad">
              <LookButtons move={move} />
              <small>Drag or use arrow keys on the globe</small>
            </div>
          )}
        </div>
        {current && !expanded && (
          <button className="nearby" aria-label="Next world" onClick={() => hop(1)}>
            <span>{stops[(index + 1) % stops.length].name}</span>
            <ChevronRight />
          </button>
        )}
      </div>
    </>
  )
}
