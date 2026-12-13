import ages from '../data/earth-ages.json'
import { ANCIENT, SOLAR } from '../data/presets'
import { CURRENT_PARAMS } from './params'
import { epochInfo } from './deep-time'

export const timelines = {
  Earth: [...ages].reverse().concat(0),
  Mars: [4000, 0],
}
export type HistoryBody = keyof typeof timelines

// Stop at available maps. Interpolating between seeds or assumed gas
// concentrations would invent geography and oxygenation events.
export function historyAt(world: HistoryBody, requested: number) {
  const age = timelines[world].reduce((a, b) => (Math.abs(b - requested) < Math.abs(a - requested) ? b : a))
  const info = age ? epochInfo(age) : null
  const body = age
    ? ANCIENT.find((a) => a.key === (age === 4000 ? 'noachian' : age === 3000 ? 'archean' : 'proterozoic'))!
    : SOLAR.find((s) => s.name === world)!
  const canScan = !age || body.name === info?.label
  return {
    age,
    name: info?.label ?? body.name,
    info,
    canScan,
    params: {
      ...CURRENT_PARAMS,
      ...body.params,
      preset: body.key,
      // A plate-only stop must never acquire the profile of the 1 Ga reference.
      ...(!canScan ? { seed: 50000 + age } : {}),
    },
  }
}
