import { useState, type PointerEvent } from 'react'
import { habitableZoneFor } from '../engine/climate'
import type { SystemDef } from '../engine/types'
import { periodFor } from '../engine/scale'
import { beats, moveOrbit, resonance } from '../lib/orbit-edit'
import { A_MIN, A_MAX } from '../lib/systems'

export default function OrbitMap({
  system,
  change,
  close,
}: {
  system: SystemDef
  change: (s: SystemDef) => void
  close: () => void
}) {
  const planets = system.bodies.map((body, i) => ({ ...body, i })).filter((b) => !b.orbits)
  const [index, select] = useState(() => planets.find((b) => b.name.endsWith(' e'))?.i ?? planets[0]?.i)
  const [draft, preview] = useState<number | null>(null)
  const body = planets.find((b) => b.i === index) ?? planets[0]
  if (!body) return <button onClick={close}>Add a planet first</button>
  const a = draft ?? body.a
  const max = Math.min(A_MAX, Math.max(...planets.map((b) => b.a)) * 1.18)
  // Use a linear axis for compact systems and a labelled log axis for wide ones.
  const wide = max / Math.min(...planets.map((b) => b.a)) > 12
  const radius = (d: number) => 240 * (wide ? Math.log1p(d / A_MIN) / Math.log1p(max / A_MIN) : d / max)
  const zone = habitableZoneFor(system.star)
  const inner = radius(Math.min(max, zone.innerAU)),
    outer = radius(Math.min(max, zone.outerAU))
  const next = planets.filter((b) => b.a > body.a).sort((a, b) => a.a - b.a)[0]
  const year = periodFor(a, system.star.mass)
  const ratio = next?.period / year
  const beat = resonance(ratio)
  function drag(e: PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const f = Math.min(
      1,
      Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) /
        ((r.width * 240) / 540),
    )
    return Math.max(A_MIN, wide ? A_MIN * Math.expm1(f * Math.log1p(max / A_MIN)) : max * f)
  }
  const commit = (d: number) => {
    change(moveOrbit(system, body.i, d))
    preview(null)
  }
  return (
    <div className="orrery">
      <svg
        viewBox="-270 -270 540 540"
        aria-label="Planet orbits"
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) preview(drag(e))
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId) && draft !== null) commit(drag(e))
        }}
        onLostPointerCapture={() => preview(null)}
      >
        <circle
          r={(inner + outer) / 2}
          fill="none"
          stroke="var(--c3)"
          opacity=".18"
          strokeWidth={outer - inner}
        />
        <circle r="10" fill={'#' + system.star.color.toString(16).padStart(6, '0')} />
        {planets.map((b) => (
          <circle
            key={b.i}
            r={radius(b.i === body.i ? a : b.a)}
            stroke={b.i === body.i ? 'var(--hi)' : '#424249'}
            fill="none"
          />
        ))}
        {planets.map((b, i) => {
          const r = radius(b.i === body.i ? a : b.a),
            angle = i * 2.4
          return (
            <g
              key={b.i}
              transform={'translate(' + Math.cos(angle) * r + ' ' + Math.sin(angle) * r + ')'}
              onPointerDown={(e) => {
                if (!e.isPrimary) return
                select(b.i)
                e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
              }}
              style={{ cursor: 'grab' }}
            >
              <circle r="15" fill="transparent" />
              <circle r={b.i === body.i ? 7 : 5} fill={b.i === body.i ? 'var(--hi)' : 'var(--fg)'} />
              <text y="-11" textAnchor="middle" fontSize="11" fill="var(--fg)">
                {b.name.split(' ').at(-1)}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="map-controls">
        <strong>{system.name}</strong>
        <div className="row">
          <select aria-label="Move planet" value={body.i} onChange={(e) => select(+e.target.value)}>
            {planets.map((b) => (
              <option key={b.i} value={b.i}>
                {b.name}
              </option>
            ))}
          </select>
          <button onClick={close}>Back to 3D</button>
        </div>
        <b>
          {a.toFixed(5)} AU · {(year * 365.25).toFixed(2)} days
        </b>
        <input
          type="range"
          aria-label="Orbit distance"
          min={A_MIN}
          max={max}
          step=".00001"
          value={a}
          onChange={(e) => preview(+e.target.value)}
          onPointerUp={(e) => commit(+e.currentTarget.value)}
          onKeyUp={(e) => {
            if (draft !== null) commit(+e.currentTarget.value)
          }}
          onBlur={() => {
            if (draft !== null) commit(draft)
          }}
        />
        {next && (
          <>
            <span>
              {next.name} · {beat ? beat.join(':') + ' rhythm' : 'Off beat'} ({ratio.toFixed(3)})
            </span>
            <div className="chips">
              {beats.slice(0, 3).map(([n, d]) => {
                const target = Math.cbrt(((next.period * d) / n) ** 2 * system.star.mass)
                return (
                  <button key={n} disabled={target < A_MIN} onClick={() => commit(target)}>
                    Snap {n}:{d}
                  </button>
                )
              })}
            </div>
          </>
        )}
        <small>
          Drag a planet · {wide ? 'Log' : 'Linear'} distance ·{' '}
          <span style={{ color: 'var(--c3)' }}>Habitable zone</span>
          {system.origin !== 'custom' && ' · Edits create a copy'}
        </small>
      </div>
    </div>
  )
}
