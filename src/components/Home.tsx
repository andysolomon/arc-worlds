import { useRef, useState, useEffect } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  Telescope,
  ScanLine,
  Mountain,
  Thermometer,
  Rotate3D,
  Moon,
  X,
  Compass,
  Sparkle,
  Clock3,
  Plus,
} from 'lucide-react'
import { isGas, PALETTES } from '../engine/palettes'
import type { PlanetParams, SystemDef } from '../engine/types'
import type { SavedWorld } from '../lib/api'
import type { ScanResult } from '../lib/scan'
import { buildCatalog, type CatalogWorld } from '../lib/catalog'
import { PRESETS, typeOf } from '../data/presets'
import { TRAPPIST } from '../data/systems'
import { resonance } from '../lib/orbit-edit'
import { parentOf, realFor } from '../engine/planets'
import { dayFor } from '../lib/systems'

export type Destination =
  'observe' | 'build' | 'analyze' | 'browse' | 'time' | 'land' | 'expeditions' | 'home'
interface Props {
  creating: boolean
  closeCreator: () => void
  selected: number
  pick: (index: number) => void
  name: string
  params: PlanetParams
  worlds: SavedWorld[]
  system: SystemDef
  scan: ScanResult | null
  visit: (w: CatalogWorld) => void
  go: (dest: Destination) => void
  orbit: (s: SystemDef) => void
  expeditions: boolean
}

function achievements() {
  try {
    const saved = JSON.parse(localStorage.getItem('arc.expeditions') ?? '[]')
    if (Array.isArray(saved)) return saved.filter((v) => typeof v === 'string') as string[]
  } catch {
    /* storage may be disabled */
  }
  return []
}

export default function Home({
  creating,
  closeCreator,
  selected,
  pick,
  name,
  params: p,
  worlds,
  system,
  scan,
  visit,
  go,
  orbit,
  expeditions,
}: Props) {
  const creator = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (creating) creator.current?.showModal()
  }, [creating])
  const [done, update] = useState(achievements)
  const catalog = buildCatalog(worlds).flatMap((g) => g.worlds)
  const climate = p.climate!
  const pair = system.bodies.filter((b) => !b.orbits).sort((a, b) => a.a - b.a)
  const missions = [
    {
      title: 'Pale orange dot',
      goal: 'Find Archean Earth in Time and scan its air.',
      action: 'Open Time',
      start: () => go('time'),
      checks: [
        ['Archean Earth', p.preset === 'archean' && p.seed === 3042],
        ['Methane in the scan', scan?.gases.some((g) => g.f === 'CH₄')],
      ],
    },
    {
      title: 'Hold the chain',
      goal: 'Move TRAPPIST-1 e into a 4:3 rhythm with f.',
      action: 'Open TRAPPIST-1',
      start: () => orbit(TRAPPIST),
      checks: [
        ['Editable system', system.origin === 'custom'],
        [
          '4:3 period ratio',
          pair.some(
            (b, i) =>
              b.name === 'TRAPPIST-1 e' &&
              pair[i + 1]?.name === 'TRAPPIST-1 f' &&
              resonance(pair[i + 1].period / b.period)?.join(':') === '4:3',
          ),
        ],
      ],
    },
    {
      title: 'First forest',
      goal: 'Raise land, then seed life on your world.',
      action: 'Sculpt terrain',
      start: () => go('build'),
      checks: [
        ['Raised terrain', p.strokes?.some((s) => s.tool === 'Raise')],
        [
          'Life planted afterward',
          p.strokes?.some(
            (s, i, a) => s.tool === 'Seed life' && a.slice(0, i).some((r) => r.tool === 'Raise'),
          ),
        ],
      ],
    },
    {
      title: 'Ocean under ice',
      goal: 'Visit Europa and run the spectrometer.',
      action: 'Visit Europa',
      start: () => visit(catalog.find((w) => w.kind === 'moon' && w.params?.preset === 'europa')!),
      checks: [
        ['Europa', p.preset === 'europa' && p.seed === 1611],
        ['Scan complete', !!scan],
      ],
    },
  ]
  const mission = missions[selected]
  if (expeditions)
    return (
      <section className="missions">
        <span className="eyebrow">
          <Compass />
          Expeditions · {done.length} of {missions.length} complete
        </span>
        <h1>Choose an expedition</h1>
        <div className="mission-list">
          {missions.map((m, i) => (
            <button key={m.title} aria-pressed={i === selected} onClick={() => pick(i)}>
              <b>{done.includes(m.title) ? '✓ ' : '0' + (i + 1) + ' '}</b>
              {m.title}
            </button>
          ))}
        </div>
        <article>
          <h2>{mission.title}</h2>
          <p>{mission.goal}</p>
          {mission.checks.map(([label, met]) => (
            <div className="row" key={String(label)}>
              <span>{label}</span>
              <b>{met ? '✓ Met' : 'Pending'}</b>
            </div>
          ))}
          <button className="primary" onClick={mission.start}>
            {mission.action} ↗
          </button>
          <button
            disabled={done.includes(mission.title) || !mission.checks.every((c) => c[1])}
            onClick={() => {
              const next = [...done, mission.title]
              update(next)
              try {
                localStorage.setItem('arc.expeditions', JSON.stringify(next))
              } catch {
                /* available this session */
              }
            }}
          >
            {done.includes(mission.title) ? 'Completed' : 'Claim expedition'}
          </button>
        </article>
      </section>
    )
  const types = catalog.filter((w) => w.kind === 'type')
  const parent = parentOf(p)
  const planet = realFor(p)
  const spin = Math.abs(planet?.day ?? (parent ? parent.period * 24 : dayFor(p)))
  const gas = isGas(PALETTES[p.preset] ?? PALETTES.temperate)
  const destinations = ['Earth', 'Mars', 'Europa', 'Titan'].map((name) =>
    catalog.find((w) => !w.saved && w.name === name)!,
  )
  return (
    <>
      <section className="home" aria-label="Current world">
        <div className="kicker">
          <Sparkle />
          Current world <i />
          {typeOf(p.preset).label}
        </div>
        <h1 data-long={name.length > 11 ? 'true' : undefined}>{name.trim() || 'Untitled world'}</h1>
        {p.historicalAge ? (
          <p>Historical model · {p.historicalAge} million years ago</p>
        ) : (
          <dl className="stats">
            <div>
              <dt>
                <Thermometer />
                Mean temp.
              </dt>
              <dd>{Math.round(climate.meanSurfaceTemperatureK - 273.15)} °C</dd>
            </div>
            <div>
              <dt>
                <Rotate3D />
                Rotation
              </dt>
              <dd>{spin.toFixed(1)} h</dd>
            </div>
            <div>
              <dt>
                <Moon />
                Moons
              </dt>
              <dd>{planet?.moons.length ?? p.moons}</dd>
            </div>
          </dl>
        )}
        <div className="actions">
          <button className="primary" onClick={() => go('observe')}>
            <Telescope />
            Visit world
          </button>
          {gas ? (
            <button onClick={() => go('analyze')}>
              <Compass />
              Scan atmosphere
            </button>
          ) : (
            <button onClick={() => go('land')}>
              <Mountain />
              Land here
            </button>
          )}
        </div>
      </section>
      <section className="atlas" aria-label="World atlas">
        <div className="section-heading">
          <h2>Explore the atlas</h2>
          <span />
          <button aria-label="Browse" onClick={() => go('browse')}>
            Browse <ArrowRight />
          </button>
        </div>
        <div className="journeys">
          {destinations.map((body, i) => (
            <button
              className={'journey place-' + i}
              aria-label={body.name}
              key={body.id}
              onClick={() => visit(body)}
            >
              <small>{body.kind === 'planet' ? 'Planet' : 'Moon'}</small>
              {body.name}
              <ArrowUpRight />
            </button>
          ))}
          <button
            className="journey place-4"
            aria-label="TRAPPIST-1 · 7 planets"
            onClick={() => orbit(TRAPPIST)}
          >
            <small>Star system</small>TRAPPIST-1
            <ArrowUpRight />
          </button>
        </div>
        <div className="logbook">
          <button onClick={() => go('expeditions')}>
            <Compass />
            Expeditions{' '}
            <span>
              {done.length} / {missions.length} complete
            </span>
          </button>
          <button onClick={() => go('time')}>
            <Clock3 />
            Time
          </button>
          <button onClick={() => go('analyze')}>
            <ScanLine />
            Scan
          </button>
          {worlds.slice(0, 3).map((w) => (
            <button key={w.slug} onClick={() => visit(catalog.find((c) => c.saved === w)!)}>
              {w.name}
              <ArrowUpRight />
            </button>
          ))}
        </div>
      </section>
      {creating && (
        <dialog
          ref={creator}
          className="creator"
          aria-labelledby="new-title"
          onClose={closeCreator}
          onClick={(e) => {
            if (e.target === e.currentTarget) creator.current?.close()
          }}
        >
          <div>
            <div className="section-heading">
              <h2 id="new-title">Create a world</h2>
              <button aria-label="Close" onClick={() => creator.current?.close()}>
                <X />
              </button>
            </div>
            <p>Choose a starting landscape. Each one gets a fresh seed.</p>
            <div className="types">
              {types.map((w) => {
                const label = PRESETS.find((t) => t.key === w.preset)!.label
                return (
                  <button
                    key={w.id}
                    onClick={() => {
                      closeCreator()
                      visit(w)
                    }}
                  >
                    <img alt="" src={'/previews/w-' + label.toLowerCase().replace(' ', '-') + '.jpg'} />
                    {label}
                    <Plus />
                  </button>
                )
              })}
            </div>
          </div>
        </dialog>
      )}
    </>
  )
}
