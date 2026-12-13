import { useEffect, useLayoutEffect, useState } from 'react'
import { historyAt, timelines, type HistoryBody } from '../lib/history'
import { Segmented } from './ui'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'

function dateLabel(age: number) {
  return age >= 1000 ? age / 1000 + ' billion years ago' : age ? age + ' million years ago' : 'Today'
}

export default function Timeline({
  initial,
  initialAge,
  show,
  branch,
  visit,
}: {
  initial: HistoryBody
  initialAge?: number
  show: (p: ReturnType<typeof historyAt>) => void
  branch: () => void
  visit: () => void
}) {
  const [world, select] = useState(initial)
  const [index, set] = useState(() => Math.max(0, timelines[initial].indexOf(initialAge ?? -1)))
  const [playing, play] = useState(false)
  const [speed, rate] = useState(1600)
  const stops = timelines[world]
  const age = stops[index]
  const current = historyAt(world, age)
  const info = current.info
  useLayoutEffect(() => show(historyAt(world, age)), [world, age, show])
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      if (!document.hidden) set((i) => Math.min(stops.length - 1, i + 1))
    }, speed)
    return () => window.clearInterval(timer)
  }, [playing, speed, stops])
  useEffect(() => {
    if (!age) play(false)
  }, [age])
  function seek(i: number) {
    play(false)
    set(i)
  }
  const markers = world === 'Earth' ? [3000, 1000, 250, 66, 0] : [4000, 0]
  return (
    <div className="timeline">
      <Segmented
        options={[
          ['Earth', 'Earth'],
          ['Mars', 'Mars'],
        ]}
        value={world}
        onChange={(v) => {
          select(v)
          seek(0)
        }}
      />
      <h2 aria-live={playing ? 'off' : 'polite'}>{dateLabel(age)}</h2>
      <div className="scrubber">
        <div className="epoch-controls">
          <button aria-label="Older map" disabled={!index} onClick={() => seek(index - 1)}>
            <ChevronLeft />
          </button>
          <select aria-label="Choose a date" value={index} onChange={(e) => seek(+e.target.value)}>
            {stops.map((s, i) => (
              <option value={i} key={s}>
                {s ? s + ' million years ago' : 'Today'}
              </option>
            ))}
          </select>
          <button
            aria-label="Newer map"
            disabled={index === stops.length - 1}
            onClick={() => seek(index + 1)}
          >
            <ChevronRight />
          </button>
        </div>
        <input
          type="range"
          min={0}
          max={stops.length - 1}
          step={1}
          value={index}
          aria-label="Deep time"
          aria-valuetext={dateLabel(age)}
          onChange={(e) => seek(+e.target.value)}
        />
        <div className="epoch-stops">
          {markers.map((a) => (
            <button key={a} aria-pressed={age === a} onClick={() => seek(stops.indexOf(a))}>
              {a >= 1000 ? a / 1000 + ' Ga' : a ? a + ' Ma' : 'Today'}
            </button>
          ))}
        </div>
        {world === 'Earth' && (
          <div className="row">
            <button
              className="epoch-play"
              onClick={() => {
                if (!age) set(0)
                play(!playing)
              }}
            >
              {playing ? <Pause /> : <Play />}
              {playing ? 'Stop' : 'Play maps'}
            </button>
            <select aria-label="Timeline speed" value={speed} onChange={(e) => rate(+e.target.value)}>
              <option value={3200}>Slow</option>
              <option value={1600}>Normal</option>
              <option value={800}>Fast</option>
            </select>
          </div>
        )}
      </div>
      {info ? (
        <div className="evidence">
          <span className="eyebrow">
            {age === 3000 ? 'Illustration' : age === 4000 ? 'Modern basemap' : 'Plate reconstruction'}
          </span>
          <p>{info.evidence}</p>
          <p>{info.limits}</p>
          <a target="_blank" rel="noreferrer" href={info.source[1]}>
            {info.source[0]} ↗
          </a>
        </div>
      ) : (
        <p>Present-day surface map. Use the date selector to compare earlier views.</p>
      )}
      {current.reference && (
        <button className="primary" onClick={visit}>
          Visit this moment
        </button>
      )}
      <button onClick={branch}>Branch from here ↗</button>
      <small>Branches use editable procedural terrain. The reference map stays in Time.</small>
    </div>
  )
}
