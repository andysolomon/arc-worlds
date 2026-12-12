import { useRef, type PointerEvent, type RefObject } from 'react'
import { brushes, pointBudget, pointCount, type Brush, type Point, type Stroke } from '../engine/brush'

const icons = [
  'M2 18 9 6l5 8 3-4 5 8H2M9 2v5',
  'M2 7h5l5 11 5-11h5M12 2v9m-3-3 3 3 3-3',
  'M3 10q3-4 6 0t6 0 6 0M3 16q3-4 6 0t6 0 6 0',
  'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3',
  'M12 21v-8Q11 4 2 5q0 10 10 8M12 17Q11 8 22 8q0 9-10 9',
  'M7 12a4 4 0 1 0 5 5L21 3 7 12ZM3 9l7-5m5 17 5-6',
]

interface Props {
  project: RefObject<((x: number, y: number) => Point | null) | null>
  tool: Brush | null
  choose: (tool: Brush | null) => void
  radius: number
  onRadius: (n: number) => void
  strokes: Stroke[]
  change: (next: Stroke[]) => void
}

export default function BrushTools({ project, tool, choose, radius, onRadius, strokes, change }: Props) {
  const cursor = useRef<HTMLSpanElement>(null)
  const path = useRef<SVGPolylineElement>(null)
  const points = useRef<Point[]>([])
  const room = pointBudget - pointCount(strokes)
  function add(p: Point | null) {
    if (!p || points.current.length >= room) return
    const last = points.current.at(-1)
    if (!last || Math.hypot(last[0] - p[0], last[1] - p[1], last[2] - p[2]) > radius * 0.4)
      points.current.push(p)
  }
  function paint(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || !cursor.current || !path.current) return
    const box = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - box.left,
      y = e.clientY - box.top
    const p = project.current?.(e.clientX, e.clientY)
    cursor.current.hidden = !p
    cursor.current.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)'
    if (p && e.currentTarget.hasPointerCapture(e.pointerId)) {
      add(p)
      if (path.current.points.length < 512)
        path.current.setAttribute('points', (path.current.getAttribute('points') ?? '') + ' ' + x + ',' + y)
    }
  }
  function finish(commit: boolean) {
    if (tool && commit && points.current.length)
      change([...strokes, { tool, radius, points: points.current }])
    points.current = []
    path.current?.removeAttribute('points')
  }
  return (
    <>
      {tool && room > 0 && (
        <div
          className="paint"
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            paint(e)
          }}
          onPointerMove={paint}
          onPointerLeave={() => {
            if (cursor.current) cursor.current.hidden = true
          }}
          onPointerUp={(e) => {
            if (e.isPrimary) finish(true)
          }}
          onLostPointerCapture={(e) => {
            if (e.isPrimary) finish(false)
          }}
        >
          <svg width="100%" height="100%">
            <polyline
              ref={path}
              fill="none"
              stroke="var(--hi)"
              opacity=".5"
              strokeWidth={6}
              strokeLinecap="round"
            />
          </svg>
          <span ref={cursor} hidden style={{ width: radius * 75 + 'cqh' }} />
        </div>
      )}
      <div className="brushes" role="group" aria-label="Surface tools">
        <button aria-pressed={!tool} onClick={() => choose(null)}>
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" />
            <ellipse cx="12" cy="12" rx="4" ry="9" />
            <path d="M3 12h18" />
          </svg>
          Rotate
        </button>
        {brushes.map((b, i) => (
          <button key={b} aria-pressed={tool === b} onClick={() => choose(tool === b ? null : b)}>
            <svg viewBox="0 0 24 24">
              <path d={icons[i]} />
            </svg>
            {b}
          </button>
        ))}
      </div>
      {(tool || strokes.length > 0) && (
        <div className="brush-options">
          {!room
            ? 'Stroke limit reached'
            : tool && (
                <>
                  <label>
                    Size{' '}
                    <input
                      type="range"
                      aria-label="Brush radius"
                      min={0.12}
                      max={0.45}
                      step={0.01}
                      value={radius}
                      onChange={(e) => onRadius(+e.target.value)}
                    />
                  </label>
                  <button
                    onClick={(e) => {
                      const r = e.currentTarget
                        .closest('.view')!
                        .querySelector('canvas')!
                        .getBoundingClientRect()
                      add(project.current?.(r.left + r.width / 2, r.top + r.height / 2) ?? null)
                      finish(true)
                    }}
                  >
                    Apply at center
                  </button>
                </>
              )}
          <button aria-label="Undo" disabled={!strokes.length} onClick={() => change(strokes.slice(0, -1))}>
            ↶ Undo
          </button>
        </div>
      )}
    </>
  )
}
