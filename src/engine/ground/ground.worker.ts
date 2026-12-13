/** Builds one landing site off the rendering thread. */
import type { Site } from './site'
import { buildGround, buildTextures, type GroundMesh } from './terrain'

export interface GroundRequest {
  id: number
  site: Site
  /** Only the first visit needs the tiling maps; every site shares them. */
  textures: boolean
}
export interface GroundResponse {
  id: number
  mesh: GroundMesh
  textures: { soil: Uint8Array; rock: Uint8Array } | null
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<GroundRequest>) => void) | null
  postMessage(message: GroundResponse, transfer: Transferable[]): void
}

scope.onmessage = ({ data }) => {
  const mesh = buildGround(data.site)
  const textures = data.textures ? buildTextures() : null
  const transfer = Object.values(mesh)
    .concat(textures ? [textures.soil, textures.rock] : [])
    .filter((v): v is Float32Array => ArrayBuffer.isView(v))
    .map((v) => v.buffer as ArrayBuffer)
  scope.postMessage({ id: data.id, mesh, textures }, transfer)
}
