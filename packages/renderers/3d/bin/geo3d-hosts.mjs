import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

// The shipped point/raster factories and Workers are still built from
// 2.0.7. The optional host supplies live classes, not a second decoder.
// 3.0.0 moves view/disposal into InstanceBase and changes the tileset event.
// Pin that boundary independently of the unchanged producer and its grants.
export const producerVersion = '2.0.7'
export const hosts = Object.freeze({
  '2.0.7': '5ff59eb77eba3a88b52175b7d5fb70379ad0e591ba55574ea3e37059787e10d4',
  '3.0.0': '7633a20959d790666705cf392fb97909e3f92fb876adb8ce6cb5c1405b5900eb'
})

const shared = [
  'core/Instance.js',
  'core/geographic/CoordinateSystem.js',
  'core/geographic/Extent.js',
  'core/layer/ColorLayer.js',
  'entities/Map.js',
  'entities/PointCloud.js',
  'entities/Tiles3D.js',
  'entities/3dtiles/PointCloudPlugin.js',
  'renderer/PointCloudMaterial.js',
  'renderer/pointcloudmaterial/slots/ClassificationSlot.js',
  'sources/COPCSource.js',
  'sources/GeoTIFFSource.js',
  'sources/ImageSource.js',
  'sources/LASSource.js',
  'sources/PointCloudSource.js',
  'sources/las/config.js',
  'sources/las/worker.js',
  'src/renderer/shader/PointsVS.glsl',
  'utils/Fetcher.js',
  'utils/TextureGenerator.js'
]

export async function verifyGeo3dHost(folder, version, builtFrom) {
  if (builtFrom !== producerVersion || !Object.hasOwn(hosts, version)) {
    throw new Error(`Unsupported Giro3D host ${version} for Worker source ${builtFrom}`)
  }
  const files = version === '3.0.0' ? [...shared, 'core/InstanceBase.js'] : shared
  const digest = createHash('sha256')
  for (const path of files) {
    const bytes = await readFile(join(folder, path))
    digest.update(path + '\0').update(createHash('sha256').update(bytes).digest())
  }
  if (digest.digest('hex') !== hosts[version]) {
    throw new Error(`Unreviewed Giro3D ${version} runtime files`)
  }
}
