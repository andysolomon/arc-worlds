/**
 * The surface view's scene: one landing site, lit.
 *
 * Loaded the first time anyone lands and not before. The viewport keeps drawing
 * the true sky — stars, planets, the world a moon goes round — and this is
 * drawn over it: air first, so daylight washes the stars out, then the ground.
 *
 * Nothing here animates and nothing here owns a loop. A frame is drawn when the
 * visitor looks around or moves the sun, and the sun is the only thing that can
 * invalidate light, so the sky table and shadow map are rebuilt then and only
 * then.
 */
import * as THREE from 'three'
import { lightFor, SKY_H, SKY_W } from './atmosphere'
import type { GroundRequest, GroundResponse } from './ground.worker'
import { DOME_FRAG, DOME_VERT, GROUND_FRAG, GROUND_VERT, THING_FRAG, THING_VERT, WATER_FRAG, WATER_VERT } from './shaders'
import type { RGB, Site } from './site'
import { random, RINGS, SECTOR_STEPS, SECTORS, SKYLINE, sunAt, TEXTURE, type GroundMesh } from './terrain'

type Uniforms = Record<string, THREE.IUniform>

/** How far out stones and tufts throw their own shadows, in metres. */
const SHADOW = 46

export class GroundScene {
  readonly key: string
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(54, 1, 0.3, 90000)
  private readonly site: Site
  private readonly uniforms: Uniforms
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1)
  private readonly owned: Array<{ dispose(): void }> = []
  private readonly sky: THREE.DataTexture
  private worker: Worker | null = null
  private lit = Number.NaN
  /** What fills one direction only, and that direction, clockwise from ahead. */
  private readonly wedges: { mesh: THREE.Mesh; at: number; half: number }[] = []
  /** Broad-leaved woods rather than conifers. */
  private readonly broad: boolean

  constructor(site: Site) {
    this.site = site
    this.key = site.key
    this.broad = site.preset === 'pandora' || site.preset === 'candy'
    this.sky = new THREE.DataTexture(
      new Uint16Array(SKY_W * SKY_H * 2 * 4), SKY_W, SKY_H * 2, THREE.RGBAFormat, THREE.HalfFloatType,
    )
    this.sky.minFilter = this.sky.magFilter = THREE.LinearFilter
    this.owned.push(this.sky)
    const c = site.color
    const v = (a: RGB) => ({ value: new THREE.Vector3(...a) })
    const n = (a: number) => ({ value: a })
    this.uniforms = {
      uSky: { value: this.sky }, uSoil: { value: null }, uRock: { value: null },
      uSunDir: v([0, 1, 0]), uSun: v([0, 0, 0]), uSkyLight: v([0, 0, 0]), uHaze: v([0, 0, 0]),
      uDust: v(site.air?.g ?? [0, 0, 0]), uExposure: n(1), uSunAt: n(0.5), uCurve: n(1 / (2000 * site.radiusKm)), uDark: n(0),
      uBounce: v([0, 0, 0]), uDisc: v([0, 0, 0]), uSunRadius: n(site.sunRadius),
      uCover: n(site.clouds), uVeil: n(site.air?.veil ? 1 : 0),
      uCloudAt: { value: new THREE.Vector2((site.seed % 97) * 0.37, (site.seed % 89) * 0.41) },
      uSoilA: v(c.soil), uSoilB: v(c.soil2), uRockA: v(c.rock), uRockB: v(c.rock2), uSnow: v(c.snow),
      uGrass: v(c.grass), uWood: v(c.wood), uStain: v(c.stain), uGlow: v(site.glow),
      uLunar: n(site.lunar), uGloss: n(site.gloss), uSnowline: n(site.snowline), uLife: n(site.grass),
      uStrata: n(site.strata), uRipples: n(site.ripples), uPlates: n(site.plates), uRound: n(site.rocks.round),
      uWater: n(-1e6), uWaterColor: v(site.water?.color ?? [0, 0, 0]), uFrozen: n(site.water?.frozen ? 1 : 0),
      uShore: v([0, 0, 0]), uSkyline: { value: null }, uEye: v([0, 0, 0]),
    }
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.normalBias = 0.03
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.autoUpdate = false
    const box = this.sun.shadow.camera
    box.left = box.bottom = -SHADOW
    box.right = box.top = SHADOW
    box.near = 1
    box.far = 400
    this.scene.add(this.sun, this.sun.target)
    this.owned.push(this.sun.shadow)
  }

  /** Build the site in a worker. */
  async load(): Promise<void> {
    const worker = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' })
    this.worker = worker
    const answer = await new Promise<GroundResponse>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<GroundResponse>) => resolve(e.data)
      worker.onerror = (e) => reject(new Error(e.message))
      worker.postMessage({ id: 1, site: this.site, textures: !maps } satisfies GroundRequest)
    })
    worker.terminate()
    this.worker = null
    if (answer.textures) maps = { soil: tile(answer.textures.soil), rock: tile(answer.textures.rock) }
    this.uniforms.uSoil.value = maps!.soil
    this.uniforms.uRock.value = maps!.rock
    this.assemble(answer.mesh)
  }

  private material(vertexShader: string, fragmentShader: string, extra: Uniforms = {}, options: THREE.ShaderMaterialParameters = {}) {
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, toneMapped: false, ...options,
      uniforms: options.lights
        ? { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...this.uniforms, ...extra }
        : { ...this.uniforms, ...extra },
    })
    this.owned.push(material)
    return material
  }

  private assemble(mesh: GroundMesh) {
    this.camera.position.set(0, mesh.eye, 0)
    this.uniforms.uEye.value.copy(this.camera.position)

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 32),
      this.material(DOME_VERT, DOME_FRAG, {}, {
        side: THREE.BackSide, depthWrite: false, transparent: true,
        // Premultiplied over: the sky adds its own light and dims what is behind.
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    )
    dome.frustumCulled = false
    dome.renderOrder = -1
    this.add(dome)

    // One index serves every sector. Splitting the disc lets the two thirds of
    // it that are behind the visitor be skipped.
    const rings = RINGS.length
    const wide = SECTOR_STEPS + 1
    const per = wide * rings
    const index: number[] = []
    for (let i = 0; i < rings - 1; i++) {
      for (let k = 0; k < SECTOR_STEPS; k++) {
        const a = i * wide + k
        if (i > 0) index.push(a, a + 1, a + wide)
        index.push(a + 1, a + wide + 1, a + wide)
      }
    }
    const shared = new THREE.BufferAttribute(new Uint16Array(index), 1)
    const ground = this.material(GROUND_VERT, GROUND_FRAG, {}, { lights: true })
    for (let s = 0; s < SECTORS; s++) {
      const geometry = new THREE.BufferGeometry()
      geometry.setIndex(shared)
      geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions.subarray(s * per * 3, (s + 1) * per * 3), 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals.subarray(s * per * 4, (s + 1) * per * 4), 4, true))
      geometry.setAttribute('mark', new THREE.BufferAttribute(mesh.marks.subarray(s * per * 4, (s + 1) * per * 4), 4, true))
      geometry.setAttribute('sun', new THREE.BufferAttribute(mesh.sun.subarray(s * per * 2, (s + 1) * per * 2), 2, true))
      const sector = new THREE.Mesh(geometry, ground)
      sector.receiveShadow = true
      this.add(sector)
      this.wedge(sector, (s + 0.5) / SECTORS, 1 / SECTORS, 0.02)
    }

    if (this.site.water && !Number.isNaN(mesh.water)) {
      this.uniforms.uWater.value = mesh.water
      const skyline = new THREE.DataTexture(
        Uint16Array.from(mesh.skyline, (t) => THREE.DataUtils.toHalfFloat(t)), SKYLINE, 1, THREE.RedFormat, THREE.HalfFloatType,
      )
      skyline.minFilter = skyline.magFilter = THREE.LinearFilter
      skyline.wrapS = THREE.RepeatWrapping
      skyline.needsUpdate = true
      this.owned.push(skyline)
      this.uniforms.uSkyline.value = skyline
      const water = new THREE.Mesh(disc(mesh.water), this.material(WATER_VERT, WATER_FRAG, {}, { transparent: true, depthWrite: false }))
      water.frustumCulled = false
      this.add(water)
    }
    this.plantRocks(mesh.rocks)
    if (mesh.grass.length) this.plant(mesh.grass, 1, [[tuft(13, 3), 9], [tuft(8, 2), SHADOW * 0.5], [tuft(8, 2), Infinity]])
    if (mesh.trees.length) {
      this.plant(mesh.trees, 2, this.broad
        ? [[canopy(130), 170], [canopy(50), 420], [canopy(14), Infinity]]
        : [[conifer(26), 170], [conifer(16), 420], [conifer(9), Infinity]])
    }
  }

  /** Everything in a wedge reaches back to the visitor, so no sphere around it can rule it out. */
  private wedge(mesh: THREE.Mesh, turn: number, width: number, spare: number) {
    mesh.frustumCulled = false
    this.wedges.push({ mesh, at: turn * Math.PI * 2, half: width * Math.PI + spare })
  }

  private add(mesh: THREE.Mesh) {
    mesh.matrixAutoUpdate = false
    this.owned.push(mesh.geometry)
    this.scene.add(mesh)
  }

  private thing(kind: number) {
    return this.material(THING_VERT, THING_FRAG, { uKind: { value: kind }, uBroad: { value: this.broad ? 1 : 0 } }, {
      lights: true, side: kind ? THREE.DoubleSide : THREE.FrontSide,
    })
  }

  private instances(geometry: THREE.BufferGeometry, material: THREE.Material, rows: number[], place: (i: number, o: THREE.Object3D) => number, shadow: boolean) {
    const mesh = new THREE.InstancedMesh(geometry, material, rows.length)
    const o = new THREE.Object3D()
    const tint = new Float32Array(rows.length)
    rows.forEach((row, k) => {
      tint[k] = place(row, o)
      o.updateMatrix()
      mesh.setMatrixAt(k, o.matrix)
    })
    geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 1))
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    this.owned.push(mesh)
    this.add(mesh)
    return mesh
  }

  private plantRocks(data: Float32Array) {
    const material = this.thing(0)
    const count = data.length / 8
    // Largest on screen first, so the first few are the ones worth the detail.
    const tiers = [[0, 40, 9], [40, 160, 5], [160, 600, 3], [600, count, 1]]
    for (let shape = 0; shape < 4; shape++) {
      for (const [from, to, detail] of tiers) {
        const rows: number[] = []
        for (let i = from; i < Math.min(to, count); i++) if (data[i * 8 + 7] === shape) rows.push(i)
        if (!rows.length) continue
        this.instances(stone(this.site.seed + shape, detail, this.site.rocks.round), material, rows, (i, o) => {
          const [x, y, z, size, yaw, lean, squash] = data.subarray(i * 8, i * 8 + 8)
          o.position.set(x, y + size * (squash * 0.5 - 0.22), z)
          o.rotation.set(lean, yaw, lean * 0.6)
          o.scale.set(size * (0.8 + squash * 0.35), size * squash * 0.8, size)
          return (Math.abs(Math.sin(i * 12.9898)) * 43758.5453) % 1
        }, true)
      }
    }
  }

  /**
   * Tufts and trees, split by direction so those out of view are skipped, and
   * by distance so each gets only the detail that can be seen from there.
   */
  private plant(data: Float32Array, kind: number, tiers: [THREE.BufferGeometry, number][]) {
    const material = this.thing(kind)
    const parts = 12
    const groups: number[][] = Array.from({ length: parts * tiers.length }, () => [])
    for (let i = 0; i < data.length / 6; i++) {
      const x = data[i * 6]
      const z = data[i * 6 + 2]
      const part = Math.floor(((Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1) * parts)
      const away = Math.hypot(x, z)
      groups[part * tiers.length + tiers.findIndex(([, within]) => away < within)].push(i)
    }
    groups.forEach((rows, g) => {
      if (!rows.length) return
      const tier = g % tiers.length
      const mesh = this.instances(tiers[tier][0].clone(), material, rows, (i, o) => {
        const [x, y, z, height, yaw, tint] = data.subarray(i * 6, i * 6 + 6)
        o.position.set(x, y - height * 0.03, z)
        o.rotation.set(0, yaw, 0)
        const girth = kind === 2 ? height * (0.8 + tint * 0.45) : height * (0.9 + tint * 0.6)
        o.scale.set(girth, height, girth)
        return tint
      }, kind === 1 && tier < 2)
      // A plant is rooted in its wedge but leans out of it, most of all up close.
      this.wedge(mesh, (Math.floor(g / tiers.length) + 0.5) / parts, 1 / parts, 0.35)
    })
    for (const [geometry] of tiers) geometry.dispose()
  }

  /** Put the sun at `t` along its arc: 0 rises, 1 sets, past either end is night. */
  setSun(t: number) {
    if (t === this.lit) return
    this.lit = t
    const [x, y, z] = sunAt(t)
    const { uniforms: u, site } = this
    const light = lightFor(site, Math.asin(y))
    const half = this.sky.image.data as unknown as Uint16Array
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(light.table[i])
    this.sky.needsUpdate = true
    u.uSunDir.value.set(x, y, z)
    this.sunDirection = [x, y, z]
    // Beside sunlit ground no eye or camera can see a star, air or no air.
    this.night = 1 - THREE.MathUtils.smoothstep(y, site.air ? -0.16 : -0.02, site.air ? 0.02 : 0.1) * (site.air ? 1 : 0.82)
    u.uSunAt.value = t
    u.uDark.value = 1 - THREE.MathUtils.smoothstep(y, -0.3, -0.08)
    u.uSun.value.set(...light.sun)
    u.uDisc.value.set(...light.sun)
    u.uSkyLight.value.set(...light.sky)
    u.uHaze.value.set(...light.haze)
    this.exposure = light.exposure
    const c = site.color
    const floor = c.soil.map((s, i) => s * (1 - site.grass * 0.8) + c.grass[i] * site.grass * 0.5)
    const down = light.sun.map((s, i) => s * Math.max(0, y) + light.sky[i])
    u.uBounce.value.set(floor[0] * down[0], floor[1] * down[1], floor[2] * down[2]).multiplyScalar(0.55)
    u.uShore.value.set(
      (c.rock[0] + c.grass[0] * site.grass) * down[0], (c.rock[1] + c.grass[1] * site.grass) * down[1], (c.rock[2] + c.grass[2] * site.grass) * down[2],
    ).multiplyScalar(0.11)
    this.sun.position.set(x, Math.max(y, 0.03), z).multiplyScalar(200).add(this.camera.position)
    this.sun.target.position.copy(this.camera.position)
    this.sun.shadow.needsUpdate = true
  }
  private exposure = 1
  /** Toward the sun, in the site's frame. */
  sunDirection: [number, number, number] = [0, 1, 0]
  /** How much of the starfield shows: none by day, even where the sky is black. */
  night = 0

  /** Look along a heading (0 is ahead, growing to the left) and a pitch. */
  look(bearing: number, pitch: number) {
    this.camera.rotation.set(pitch, bearing, 0, 'YXZ')
  }

  resize(aspect: number, fov: number) {
    this.camera.aspect = aspect
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()
  }

  async compile(renderer: THREE.WebGLRenderer) {
    await renderer.compileAsync(this.scene, this.camera)
  }

  /** Draw over whatever sky is already in the frame. */
  render(renderer: THREE.WebGLRenderer) {
    this.uniforms.uExposure.value = this.exposure * renderer.toneMappingExposure
    const clear = renderer.autoClear
    renderer.autoClear = false
    renderer.clearDepth()
    // What is behind the visitor can still throw a shadow in front of them.
    const reach = this.sun.shadow.needsUpdate ? Math.PI : sideways(this.camera)
    const heading = -this.camera.rotation.y
    for (const { mesh, at, half } of this.wedges) {
      const off = at - heading
      mesh.visible = Math.abs(off - Math.round(off / (Math.PI * 2)) * Math.PI * 2) < reach + half
    }
    renderer.render(this.scene, this.camera)
    renderer.autoClear = clear
  }

  /** The graphics context was lost and is back, with nothing left on the GPU. */
  restore() {
    this.sun.shadow.needsUpdate = true
  }

  dispose() {
    this.worker?.terminate()
    this.worker = null
    for (const o of this.owned) o.dispose()
    this.owned.length = 0
    this.scene.clear()
  }
}

/**
 * How far to either side of its heading a level-standing camera sees. Looking up
 * or down swings the corners of the view around, until it takes in every way.
 */
export function sideways({ rotation, fov, aspect }: Pick<THREE.PerspectiveCamera, 'fov' | 'aspect'> & { rotation: { x: number } }): number {
  const tall = Math.tan((fov * Math.PI) / 360)
  const forward = Math.cos(rotation.x) - tall * Math.abs(Math.sin(rotation.x))
  return forward <= 0 ? Math.PI : Math.atan2(tall * aspect, forward)
}

/** The two tiling maps, kept for the life of the page: every site uses them. */
let maps: { soil: THREE.DataTexture; rock: THREE.DataTexture } | null = null
function tile(data: Uint8Array): THREE.DataTexture {
  const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, TEXTURE, TEXTURE, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/* --- shapes -------------------------------------------------------------- */

/** A flat disc of rings at the water's level. The shader bends it to the globe. */
function disc(level: number): THREE.BufferGeometry {
  const around = 96
  const rings = 40
  const at: number[] = []
  const index: number[] = []
  for (let i = 0; i <= rings; i++) {
    const r = i ? 2 * (42000 / 2) ** ((i - 1) / (rings - 1)) : 0
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2
      at.push(Math.sin(a) * r, level, -Math.cos(a) * r)
      if (i < rings) {
        const p = i * around + k
        const q = i * around + ((k + 1) % around)
        index.push(p, q, p + around, q, q + around, p + around)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setIndex(index)
  return g
}

/**
 * A stone. Angular ones are a ball with slices taken off it, which is how
 * broken rock gets its faces; worn ones keep the ball and lose the slices.
 */
function stone(seed: number, detail: number, round: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail)
  const rand = random(seed * 31 + 7)
  const cuts = Array.from({ length: Math.round(20 * (1 - round)) + 2 }, () => {
    const u = rand() * 2 - 1
    const a = rand() * Math.PI * 2
    const f = Math.sqrt(1 - u * u)
    return [Math.cos(a) * f, u, Math.sin(a) * f, 0.6 + rand() * 0.3 + round * 0.18]
  })
  const bumps = Array.from({ length: 5 }, () => [rand() * 3 + 1.2, rand() * 3 + 1.2, rand() * 3 + 1.2, rand() * 6])
  const at = g.attributes.position.array as Float32Array
  const v = new THREE.Vector3()
  for (let i = 0; i < at.length; i += 3) {
    v.fromArray(at, i).normalize()
    // A soft minimum over the slices, so edges are chipped rather than cut.
    let sum = 1
    for (const [x, y, z, d] of cuts) {
      const along = v.x * x + v.y * y + v.z * z
      if (along > 0.05) sum += (along / d) ** 16
    }
    const r = sum ** (-1 / 16)
    let lump = 0
    for (const [a, b, c, d] of bumps) lump += Math.sin(v.x * a + d) * Math.sin(v.y * b + d * 2) * Math.sin(v.z * c - d)
    v.multiplyScalar(r * (1 + lump * 0.1) * 0.6).toArray(at, i)
  }
  g.deleteAttribute('uv')
  // Faces stay faceted on broken rock; rounded cobbles share their normals.
  if (round > 0.6) {
    for (let i = 0; i < at.length; i += 3) v.fromArray(at, i).normalize().toArray(g.attributes.normal.array as Float32Array, i)
  } else g.computeVertexNormals()
  return g
}

/** A tuft: a handful of blades leaning out from one root. */
function tuft(blades: number, bends: 2 | 3): THREE.BufferGeometry {
  const rand = random(5)
  const at: number[] = []
  const normal: number[] = []
  for (let b = 0; b < blades; b++) {
    const a = rand() * Math.PI * 2
    const out = 0.12 + rand() * 0.55
    const tall = 0.5 + rand() * 0.55
    const x0 = (rand() - 0.5) * 0.5
    const z0 = (rand() - 0.5) * 0.5
    const w = (0.022 + rand() * 0.016) * (13 / blades) ** 0.7
    const sx = Math.cos(a + 1.57) * w
    const sz = Math.sin(a + 1.57) * w
    const point = (t: number, side: number) => {
      const k = side * (1 - t * t)
      return [x0 + Math.cos(a) * out * t * t + sx * k, tall * (t - 0.18 * t * t * out), z0 + Math.sin(a) * out * t * t + sz * k]
    }
    for (const [lo, hi] of bends === 3 ? [[0, 0.45], [0.45, 0.8], [0.8, 1]] : [[0, 0.6], [0.6, 1]]) {
      at.push(...point(lo, -1), ...point(lo, 1), ...point(hi, 1))
      if (hi < 1) at.push(...point(lo, -1), ...point(hi, 1), ...point(hi, -1))
      for (let i = 0; i < (hi < 1 ? 6 : 3); i++) normal.push(Math.cos(a), 0.5, Math.sin(a))
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  return g
}

/**
 * A conifer, one unit tall: whorls of drooping boughs, shorter toward the top.
 * Far ones get fewer, wider boughs, which at that size look the same.
 */
function conifer(whorls: number): THREE.BufferGeometry {
  const rand = random(11)
  const at: number[] = []
  const normal: number[] = []
  const tri = (a: number[], b: number[], c: number[], n: number[]) => {
    at.push(...a, ...b, ...c)
    normal.push(...n, ...n, ...n)
  }
  const sides = 5
  for (let i = 0; i < sides; i++) {
    const p = (i / sides) * Math.PI * 2
    const q = ((i + 1) / sides) * Math.PI * 2
    tri([Math.cos(p) * 0.013, 0, Math.sin(p) * 0.013], [0, 0.9, 0], [Math.cos(q) * 0.013, 0, Math.sin(q) * 0.013], [Math.cos(p), 0, Math.sin(p)])
  }
  const boughs = whorls > 12 ? 9 : 6
  for (let w = 0; w < whorls; w++) {
    const t = (w + rand() * 0.6) / whorls
    const y = 0.1 + t * 0.88
    const reach = 0.19 * (1 - t) ** 0.8 * (0.35 + 0.65 * Math.min(1, t * 7)) + 0.008
    const turn = rand() * 6.28
    for (let b = 0; b < boughs; b++) {
      const a = turn + ((b + rand() * 0.5) / boughs) * Math.PI * 2
      const c = Math.cos(a)
      const s = Math.sin(a)
      const long = reach * (0.65 + rand() * 0.5)
      const wide = (reach * 3.6) / boughs * (0.5 + rand() * 0.3) + 0.004
      const droop = long * (0.28 + rand() * 0.3)
      const root = [c * 0.006, y + 0.012, s * 0.006]
      const tip = [c * long, y - droop, s * long]
      const l = [c * long * 0.62 - s * wide, y - droop * 0.75, s * long * 0.62 + c * wide]
      const r = [c * long * 0.62 + s * wide, y - droop * 0.75, s * long * 0.62 - c * wide]
      const ridge = [c * long * 0.6, y - droop * 0.3, s * long * 0.6]
      const left = [c * 0.55 - s * 0.6, 0.6, s * 0.55 + c * 0.6]
      const right = [c * 0.55 + s * 0.6, 0.6, s * 0.55 - c * 0.6]
      tri(root, l, ridge, left)
      tri(ridge, l, tip, left)
      tri(root, ridge, r, right)
      tri(ridge, tip, r, right)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  return g
}

/**
 * A broad-leaved crown, one unit tall: sprays of leaves around a few boughs.
 * Each leaf takes the normal of the bough's whole mass, so light falls on the
 * crown as a volume while its edge stays ragged against the sky.
 */
function canopy(leaves: number): THREE.BufferGeometry {
  const rand = random(23)
  const at: number[] = []
  const normal: number[] = []
  for (let i = 0; i < 5; i++) {
    const p = (i / 5) * Math.PI * 2
    const q = ((i + 1) / 5) * Math.PI * 2
    at.push(Math.cos(p) * 0.018, 0, Math.sin(p) * 0.018, 0, 0.7, 0, Math.cos(q) * 0.018, 0, Math.sin(q) * 0.018)
    for (let k = 0; k < 3; k++) normal.push(Math.cos(p), 0, Math.sin(p))
  }
  const n = new THREE.Vector3()
  const u = new THREE.Vector3()
  const v = new THREE.Vector3()
  const size = 0.4 / Math.sqrt(leaves)
  for (let b = 0; b < 11; b++) {
    const a = b * 2.4 + rand()
    const out = b ? 0.08 + rand() * 0.2 : 0
    const x = Math.cos(a) * out
    const y = 0.45 + rand() * 0.4 - out * 0.35
    const z = Math.sin(a) * out
    const r = 0.1 + rand() * 0.09
    for (let l = 0; l < leaves; l++) {
      n.set(rand() - 0.5, rand() - 0.4, rand() - 0.5).normalize()
      u.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(n).normalize()
      v.crossVectors(n, u).addScaledVector(n, rand() - 0.5).normalize()
      const k = r * (0.7 + rand() * 0.45)
      const s = size * (0.6 + rand() * 0.8)
      const px = x + n.x * k
      const py = y + n.y * k * 0.75
      const pz = z + n.z * k
      for (const [c, d] of [[-0.6, -1], [0.6, -0.7], [0.1, 1]]) {
        at.push(px + (u.x * c + v.x * d) * s, py + (u.y * c + v.y * d) * s, pz + (u.z * c + v.z * d) * s)
        normal.push(n.x, n.y + 0.25, n.z)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  return g
}
