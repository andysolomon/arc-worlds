import { describe, expect, it } from 'vitest'
import { glide } from './glide'

/** How far a flick goes, and how long it lasts, at a given frame rate. */
function flick(fps: number) {
  let speed = 0.05
  let distance = 0
  let seconds = 0
  while (speed > 0.0001) {
    const step = glide(speed, 1 / fps)
    speed = step.speed
    distance += step.travel
    seconds += 1 / fps
  }
  return { distance, seconds }
}

describe('a flick', () => {
  it('goes as far and lasts as long on a slow device as on a fast screen', () => {
    const usual = flick(60)
    for (const fps of [4, 15, 30, 120, 144]) {
      const other = flick(fps)
      expect(other.distance / usual.distance).toBeCloseTo(1, 1)
      expect(Math.abs(other.seconds - usual.seconds)).toBeLessThanOrEqual(1 / fps + 1 / 60)
    }
  })
  it('settles within two seconds', () => {
    expect(flick(60).seconds).toBeLessThan(2)
  })
})
