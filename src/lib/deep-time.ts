import { ANCIENT } from '../data/presets'
import type { PlanetParams } from '../engine/types'

export const historySources = {
  plates: ['Cao et al. · Plate model', 'https://zenodo.org/records/13628813'],
  archean: ['Catling & Zahnle · Archean air', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7043912/'],
  mars: [
    'NASA · Early Mars',
    'https://www.nasa.gov/solar-system/nasa-funded-study-extends-period-when-mars-could-have-supported-life/',
  ],
} as const

// Only canonical identities get a historical map. Branches remain editable simulations.
export function referenceAge(p: PlanetParams) {
  if (!ANCIENT.some((a) => a.key === p.preset && a.params.seed === p.seed)) return undefined
  return p.preset === 'archean' ? 3000 : p.preset === 'proterozoic' ? 1000 : 4000
}

export function epochInfo(age: number) {
  if (age === 4000)
    return {
      label: 'Noachian Mars',
      source: historySources.mars,
      evidence: 'Ancient valleys and lake deposits show that liquid water flowed on Mars.',
      limits:
        'The map shows modern Mars for orientation. The extent of any ancient northern ocean remains uncertain.',
    }
  if (age === 3000)
    return {
      label: 'Archean Earth',
      source: historySources.archean,
      evidence:
        'Oceans covered much of Earth. Very little oxygen was present in the air. A methane haze may have formed at times.',
      limits:
        'Illustration only. The islands, water color, clouds and haze are artistic choices. No reliable global map survives.',
    }
  return {
    label: age === 1000 ? 'Proterozoic Earth' : 'Earth · ' + age + ' Ma',
    source: historySources.plates,
    evidence:
      age === 700
        ? 'Earth was in the Sturtian glaciation. The plate view leaves ice cover off so the continental fragments are visible.'
        : age === 1000
          ? 'Continental blocks were gathering into Rodinia. Their relative positions remain debated.'
          : age >= 230 && age <= 275
            ? 'Much of the continental crust was joined in Pangaea. North America and Africa sat side by side.'
            : age >= 66 && age <= 150
              ? 'The Atlantic was opening as the continents moved apart. Compare the gaps between Africa and the Americas with today.'
              : 'The light areas trace continental fragments carried back in time by a plate motion model.',
    limits:
      'The model moves present-day fragments back in time. Outlines approximate continental positions. Color and weather are illustrative.',
  }
}
