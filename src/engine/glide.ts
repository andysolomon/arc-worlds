/** What is left of a flick's speed after each sixtieth of a second. */
const KEEP = 0.94

/**
 * Carry a flick forward, in speed per sixtieth of a second.
 *
 * Measured against time, not frames. Slowing a little on every frame instead
 * would leave a struggling device gliding for many seconds, and stop a 120 Hz
 * screen in half the distance.
 */
export function glide(speed: number, seconds: number): { speed: number; travel: number } {
  const kept = KEEP ** (seconds * 60)
  return { speed: speed * kept, travel: (speed * KEEP * (1 - kept)) / (1 - KEEP) }
}
