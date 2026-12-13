import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import type { CameraMove } from '../engine/viewport'

const turns = [
  ['left', 'Turn left', ArrowLeft],
  ['up', 'Look up', ArrowUp],
  ['down', 'Look down', ArrowDown],
  ['right', 'Turn right', ArrowRight],
] as const

export function LookButtons({ move }: { move: (action: CameraMove) => void }) {
  return (
    <div className="turns" role="group" aria-label="Look around">
      {turns.map(([id, label, Icon]) => (
        <button key={id} aria-label={label} title={label} onClick={() => move(id)}>
          <Icon />
        </button>
      ))}
    </div>
  )
}
