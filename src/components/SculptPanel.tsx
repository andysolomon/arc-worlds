import { isGas as gasPalette, PALETTES } from '../engine/palettes'
import { PRESETS } from '../data/presets'
import { DEFAULT_PARAMS, SEED_LIMIT, WORLD_NAME_MAX, seedFromField } from '../lib/params'
import { Chip, Field, Slider } from './ui'
import type { PlanetParams, PresetKey, TerrainLayer, TerrainNoiseType } from '../engine/types'

const ATMOS = ['#8fc7ff', '#ffcf8f', '#9fe8c9', '#ff8fc7', '#b9a8ff']
const TERRAIN_TYPES: Array<[TerrainNoiseType, string]> = [
  ['fractal', 'Fractal'],
  ['ridged', 'Ridged'],
  ['plates', 'Plates'],
]

const TERRAIN_LAYERS = DEFAULT_PARAMS.terrainLayers!

const actualToSlider = (value: number, min: number, max: number) =>
  Math.max(0, Math.min(1, (value - min) / (max - min)))

const layerHex = (value: number) =>
  `#${Math.max(0, Math.min(0xffffff, Math.round(value)))
    .toString(16)
    .padStart(6, '0')}`

function layerValue(layers: TerrainLayer[] | undefined, index: number): TerrainLayer {
  return layers?.[index] ?? TERRAIN_LAYERS[index]
}

interface Props {
  params: PlanetParams
  name: string
  onName: (v: string) => void
  onParam: <K extends keyof PlanetParams>(k: K, v: PlanetParams[K]) => void
  onPreset: (key: PresetKey) => void
}

export function SculptPanel({ params: P, name, onName, onParam, onPreset }: Props) {
  const isGas = gasPalette(PALETTES[P.preset] ?? PALETTES.temperate)
  const terrainType = P.terrainType ?? 'fractal'
  const updateLayer = (index: number, patch: Partial<TerrainLayer>) => {
    const layers = TERRAIN_LAYERS.map((_, i) => ({ ...layerValue(P.terrainLayers, i) }))
    layers[index] = { ...layers[index], ...patch }
    onParam('terrainLayers', layers)
  }

  return (
    <>
      <fieldset className="world-builder-fields">
        {P.terrainSeed != null && (
          <div className="note">
            Branch from terrain seed {P.terrainSeed}. Changing the seed starts new terrain.
          </div>
        )}
        <div className="row">
          <div style={{ flex: 1 }}>
            <Field label="Name">
              <input
                type="text"
                value={name}
                maxLength={WORLD_NAME_MAX}
                onChange={(e) => onName(e.target.value)}
                aria-label="World name"
              />
            </Field>
          </div>
          <div style={{ width: 96 }}>
            <Field label="Seed">
              <input
                type="number"
                value={P.seed}
                min={0}
                max={SEED_LIMIT - 1}
                aria-label="Seed"
                onChange={(e) => onParam('seed', seedFromField(e.target.value))}
              />
            </Field>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button
              className="icon-btn"
              style={{ height: 44 }}
              title="Random seed"
              aria-label="Random seed"
              type="button"
              onClick={() => onParam('seed', (Math.random() * 99999) | 0)}
            >
              ⟳
            </button>
          </div>
        </div>

        <Field label="World type">
          <div className="chips">
            {PRESETS.map((p) => (
              <Chip key={p.key} on={P.preset === p.key} dot={p.dot} onClick={() => onPreset(p.key)}>
                {p.label}
              </Chip>
            ))}
          </div>
        </Field>

        {!isGas && (
          <>
            <Slider name="Mountains" value={P.mountains} onChange={(v) => onParam('mountains', v)} />
            <Slider name="Sea level" value={P.water} onChange={(v) => onParam('water', v)} />
          </>
        )}
        <Slider name="Roughness" value={P.roughness} onChange={(v) => onParam('roughness', v)} />

        {!isGas && (
          <details className="fine-controls">
            <summary>Terrain detail</summary>
            <div className="fine-controls-body">
              <div className="field-label">Terrain</div>
              <div className="seg">
                {TERRAIN_TYPES.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={terrainType === key}

                    onClick={() => onParam('terrainType', key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="note" style={{ marginTop: 10 }}>
                The seed still defines the geography. These controls shape its elevation field, while Layer 1
                sets the base surface colour, later Layers blend across elevation transitions, and Bump
                Mapping adds local relief without moving coastlines or changing the climate model.
              </div>
              <Slider
                name="Amplitude"
                value={actualToSlider(P.terrainAmplitude ?? 1, 0, 2)}

                format={() => (P.terrainAmplitude ?? 1).toFixed(2)}
                onChange={(v) => onParam('terrainAmplitude', v * 2)}
              />
              <Slider
                name="Sharpness"
                value={actualToSlider(P.terrainSharpness ?? 2.6, 0.1, 6)}

                format={() => (P.terrainSharpness ?? 2.6).toFixed(2)}
                onChange={(v) => onParam('terrainSharpness', 0.1 + v * 5.9)}
              />
              <Slider
                name="Offset"
                value={actualToSlider(P.terrainOffset ?? 0, -1, 1)}

                format={() => (P.terrainOffset ?? 0).toFixed(3)}
                onChange={(v) => onParam('terrainOffset', -1 + v * 2)}
              />
              <Slider
                name="Period"
                value={actualToSlider(P.terrainPeriod ?? 0.6, 0.08, 3)}

                format={() => (P.terrainPeriod ?? 0.6).toFixed(2)}
                onChange={(v) => onParam('terrainPeriod', 0.08 + v * 2.92)}
              />
              <Slider
                name="Persistence"
                value={actualToSlider(P.terrainPersistence ?? 0.48, 0.05, 1)}

                format={() => (P.terrainPersistence ?? 0.48).toFixed(3)}
                onChange={(v) => onParam('terrainPersistence', 0.05 + v * 0.95)}
              />
              <Slider
                name="Lacunarity"
                value={actualToSlider(P.terrainLacunarity ?? 1.8, 1, 4)}

                format={() => (P.terrainLacunarity ?? 1.8).toFixed(2)}
                onChange={(v) => onParam('terrainLacunarity', 1 + v * 3)}
              />
              <Slider
                name="Octaves"
                value={actualToSlider(P.terrainOctaves ?? 6, 1, 10)}

                format={() => String(Math.round(P.terrainOctaves ?? 6))}
                onChange={(v) => onParam('terrainOctaves', Math.round(1 + v * 9))}
              />

              <div className="field-label fine-section-label">Layers</div>
              <div className="layer-editors">
                {TERRAIN_LAYERS.map((fallback, index) => {
                  const layer = layerValue(P.terrainLayers, index)
                  return (
                    <details className="layer-editor" key={index} open={index === 0}>
                      <summary>Layer {index + 1}</summary>
                      <div className="layer-editor-body">
                        {index > 0 && (
                          <>
                            <Slider
                              name="Transition point"
                              value={layer.transition}

                              onChange={(v) => updateLayer(index, { transition: v })}
                            />
                            <Slider
                              name={`Blend factor (${index}->${index + 1})`}
                              value={layer.blend}

                              onChange={(v) => updateLayer(index, { blend: v })}
                            />
                          </>
                        )}
                        <label className="color-field">
                          <span>Layer colour</span>
                          <input
                            type="color"
                            aria-label={`Layer ${index + 1} colour`}
                            value={layerHex(layer.color ?? fallback.color)}

                            onChange={(e) =>
                              updateLayer(index, { color: Number.parseInt(e.target.value.slice(1), 16) })
                            }
                          />
                        </label>
                        <Slider
                          name="Red"
                          value={((layer.color >>> 16) & 0xff) / 255}

                          format={(v) => String(Math.round(v * 255))}
                          onChange={(v) =>
                            updateLayer(index, {
                              color: (Math.round(v * 255) << 16) | (layer.color & 0x00ffff),
                            })
                          }
                        />
                        <Slider
                          name="Green"
                          value={((layer.color >>> 8) & 0xff) / 255}

                          format={(v) => String(Math.round(v * 255))}
                          onChange={(v) =>
                            updateLayer(index, {
                              color: (layer.color & 0xff00ff) | (Math.round(v * 255) << 8),
                            })
                          }
                        />
                        <Slider
                          name="Blue"
                          value={(layer.color & 0xff) / 255}

                          format={(v) => String(Math.round(v * 255))}
                          onChange={(v) =>
                            updateLayer(index, { color: (layer.color & 0xffff00) | Math.round(v * 255) })
                          }
                        />
                      </div>
                    </details>
                  )
                })}
              </div>

              <div className="field-label fine-section-label">Bump Mapping</div>
              <Slider
                name="Bump strength"
                value={actualToSlider(P.bumpStrength ?? 0.72, 0, 2)}

                format={() => (P.bumpStrength ?? 0.72).toFixed(3)}
                onChange={(v) => onParam('bumpStrength', v * 2)}
              />
              <Slider
                name="Bump offset"
                value={actualToSlider(P.bumpOffset ?? 0.001, 0, 0.02)}

                format={() => (P.bumpOffset ?? 0.001).toFixed(4)}
                onChange={(v) => onParam('bumpOffset', v * 0.02)}
              />
            </div>
          </details>
        )}

        <details className="fine-controls">
          <summary>Sky and sunlight</summary>
          <div className="fine-controls-body">
            {!isGas && (
              <>
                <Slider name="Clouds" value={P.clouds} onChange={(v) => onParam('clouds', v)} />
                <Slider name="Ice inventory" value={P.ice} onChange={(v) => onParam('ice', v)} />
              </>
            )}
            <Slider name="Sky glow" value={P.glow} onChange={(v) => onParam('glow', v)} />

            <Field label="Atmosphere tint">
              <div className="chips">
                <Chip on={P.atmoColor == null} onClick={() => onParam('atmoColor', null)}>
                  Natural
                </Chip>
                {ATMOS.map((hex, i) => (
                  <Chip
                    key={hex}
                    dot={hex}
                    on={P.atmoColor === Number(`0x${hex.slice(1)}`)}
                    onClick={() => onParam('atmoColor', Number(`0x${hex.slice(1)}`))}
                  >
                    <span className="visually-hidden">{['Blue', 'Amber', 'Mint', 'Pink', 'Violet'][i]}</span>
                  </Chip>
                ))}
              </div>
            </Field>

            <Field label="Sunlight">
              <Slider
                name="Direction"
                value={P.lightAz}
                onChange={(v) => onParam('lightAz', v)}
                format={(v) => `${Math.round(v * 360)}°`}
              />
              <Slider
                name="Height"
                value={P.lightEl}
                onChange={(v) => onParam('lightEl', v)}
                format={(v) => `${Math.round((v - 0.5) * 180)}°`}
              />
            </Field>
          </div>
        </details>
        <details className="fine-controls">
          <summary>Rotation, moons and rings</summary>
          <div className="fine-controls-body">
            <Field label="Spin">
              <Slider name="Speed" value={P.spinSpeed} onChange={(v) => onParam('spinSpeed', v)} />
              <div className="seg" style={{ marginTop: 8 }}>
                <button type="button" aria-pressed={P.spinDir === 1} onClick={() => onParam('spinDir', 1)}>
                  Prograde
                </button>
                <button type="button" aria-pressed={P.spinDir === -1} onClick={() => onParam('spinDir', -1)}>
                  Retrograde
                </button>
              </div>
            </Field>

            <Field label="Moons">
              <div className="chips">
                {[0, 1, 2, 3].map((n) => (
                  <Chip key={n} on={P.moons === n} onClick={() => onParam('moons', n)}>
                    {n === 0 ? 'None' : n}
                  </Chip>
                ))}
              </div>
            </Field>

            <Field label="Rings">
              <div className="seg">
                <button type="button" aria-pressed={!P.rings} onClick={() => onParam('rings', false)}>
                  Off
                </button>
                <button type="button" aria-pressed={P.rings} onClick={() => onParam('rings', true)}>
                  On
                </button>
              </div>
            </Field>

            {P.rings && (
              <>
                <Field label="Ring bands">
                  <div className="chips">
                    {[1, 2, 3, 4].map((n) => (
                      <Chip key={n} on={P.ringN === n} onClick={() => onParam('ringN', n)}>
                        {n}
                      </Chip>
                    ))}
                  </div>
                </Field>
                <Slider name="Inner radius" value={P.ringInner} onChange={(v) => onParam('ringInner', v)} />
                <Slider name="Width" value={P.ringWidth} onChange={(v) => onParam('ringWidth', v)} />
                <Slider name="Gap" value={P.ringGap} onChange={(v) => onParam('ringGap', v)} />
                <Slider name="Tilt" value={P.ringTilt} onChange={(v) => onParam('ringTilt', v)} />
                <Slider name="Opacity" value={P.ringOpacity} onChange={(v) => onParam('ringOpacity', v)} />
              </>
            )}
          </div>
        </details>
      </fieldset>
    </>
  )
}
