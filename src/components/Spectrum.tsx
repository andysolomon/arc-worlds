import { useState } from 'react'
import type { ScanResult } from '../lib/scan'

export default function Spectrum({ scan }: { scan: ScanResult }) {
  const [index, select] = useState(0)
  const [infrared, toggle] = useState(false)
  const lines = scan.lines.filter((l) => (infrared ? l.nm > 1000 : l.nm <= 1000))
  const active = lines[index] ?? lines[0]
  const x = (nm: number) => 12 + 576 * (infrared ? (nm - 1000) / 4000 : (nm - 380) / 620)
  return (
    <section className="chart">
      <div className="row">
        <strong>{scan.historical ? 'Simulated lines' : 'Spectral lines'}</strong>
        <button
          onClick={() => {
            select(0)
            toggle(!infrared)
          }}
        >
          {infrared ? 'Visible + near IR' : 'Infrared →'}
        </button>
      </div>
      <svg viewBox="0 0 600 140" role="img" aria-label="Absorption dips and emission peaks">
        {[20, 70, 120].map((y) => (
          <path key={y} d={'M12 ' + y + 'h576'} stroke="var(--line)" />
        ))}
        <path d="M12 70h576" stroke="var(--dim)" />
        {lines.map((l, i) => (
          <g
            key={i}
            transform={'translate(' + x(l.nm) + ' 70)'}
            onClick={() => select(i)}
            style={{ cursor: 'pointer' }}
          >
            <path
              d={'M-7 0 Q-2 0 0 ' + (l.emission ? -48 : 48) + ' Q2 0 7 0'}
              fill="var(--surface)"
              stroke={i === index ? 'var(--hi)' : 'var(--c2)'}
              strokeWidth="2"
            />
            <rect x="-5" y="-55" width="10" height="110" fill="transparent" />
          </g>
        ))}
        <text x="10" y="138">
          {infrared ? '1 µm' : '380 nm'}
        </text>
        <text textAnchor="end" x="590" y="138">
          {infrared ? '5 µm' : '1 µm'}
        </text>
      </svg>
      <div className="chips">
        {lines.map((l, i) => (
          <button key={i} aria-pressed={i === index} onClick={() => select(i)}>
            {l.label}
          </button>
        ))}
      </div>
      <p>{active ? active.nmLabel + ' · ' + active.desc : 'No bands in this range for this profile.'}</p>
      <small>Line positions only · Heights are illustrative</small>
      <p>Estimates use the global climate. Local brush strokes only affect the surface.</p>
      <h3>{scan.bio.title}</h3>
      <p>{scan.bio.desc}</p>
    </section>
  )
}
