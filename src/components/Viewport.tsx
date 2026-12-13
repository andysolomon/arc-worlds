import { useEffect, useRef } from 'react'
import { PlanetViewport, type CameraMove } from '../engine/viewport'
import type { PlanetParams, PresetKey, SystemDef } from '../engine/types'

interface Props {
  onReport?: (report: string) => void
  camera?: React.RefObject<((action: CameraMove) => void) | null>
  project?: React.RefObject<((x: number, y: number) => import('../engine/brush').Point | null) | null>
  params: PlanetParams
  /** The system drawn in orbit view. Diffed by the engine, so passing the
   *  same object on every render is free. */
  system: SystemDef
  /** Bumping this number re-frames the camera. */
  resetNonce?: number
  onPick?: (index: number) => void
  /** A moon that is a world was clicked in the single-world view. */
  onPickMoon?: (world: { preset: PresetKey; seed: number }) => void
  /** The planet a moon orbits was clicked, in that moon's own view. */
  onPickParent?: () => void
  /** The surface view arrived, or could not be built. */
  onGround?: (standing: boolean) => void
  /** Nebula tint: plain CSS behind the transparent canvas, free to the GPU. */
  background?: string
}

/**
 * React wrapper around the Three.js viewport.
 *
 * The engine owns its own animation loop and GPU resources, so it is created
 * once on mount and fed params imperatively — re-rendering React must never
 * rebuild the scene.
 */
export function Viewport({
  params,
  system,
  camera,
  project,
  onReport,
  resetNonce = 0,
  onPick,
  onPickMoon,
  onPickParent,
  onGround,
  background,
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<PlanetViewport | null>(null)
  const pickRef = useRef(onPick)
  pickRef.current = onPick
  const moonRef = useRef(onPickMoon)
  moonRef.current = onPickMoon
  const parentRef = useRef(onPickParent)
  parentRef.current = onPickParent
  const groundRef = useRef(onGround)
  groundRef.current = onGround

  useEffect(() => {
    if (!host.current) return
    const v = new PlanetViewport(host.current)
    v.onPick = (i) => pickRef.current?.(i)
    v.onPickMoon = (w) => moonRef.current?.(w)
    v.onPickParent = () => parentRef.current?.()
    v.onGround = (standing) => groundRef.current?.(standing)
    v.onReport = onReport
    if (project) project.current = (x, y) => v.surfacePoint(x, y)
    if (camera) camera.current = (action) => v.moveCamera(action)
    engine.current = v
    return () => {
      if (project) project.current = null
      if (camera) camera.current = null
      v.dispose()
      engine.current = null
    }
  }, [project, camera, onReport])

  useEffect(() => {
    engine.current?.setParams(params)
  }, [params])

  useEffect(() => {
    engine.current?.setSystem(system)
  }, [system])

  useEffect(() => {
    if (resetNonce > 0) engine.current?.resetView()
  }, [resetNonce])

  return (
    <div
      className="universe"
      ref={host}
      role="group"
      aria-label={
        params.landed
          ? 'Surface panorama. Use arrow keys to look around and Home to reset.'
          : '3D view. Use arrow keys to turn, plus and minus to zoom and Home to reset.'
      }
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        const keys: Record<string, CameraMove> = {
          ArrowLeft: 'left',
          ArrowRight: 'right',
          ArrowUp: 'up',
          ArrowDown: 'down',
          '+': 'in',
          '=': 'in',
          '-': 'out',
        }
        if (event.key === 'Home') engine.current?.resetView()
        else if (keys[event.key]) engine.current?.moveCamera(keys[event.key])
        else return
        event.preventDefault()
      }}
      data-nebula={background ? 'on' : 'off'}
      style={{ width: '100%', height: '100%', background: background || undefined }}
    />
  )
}
