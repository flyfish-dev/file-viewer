import { definitions } from './geo3dEpsgDefinitions.js'

export function offlineEpsgDefinition(id: string): string | null | undefined {
  const entry = /^EPSG:(\d+)$/.exec(id)
  const definition = entry ? definitions[entry[1]!] : undefined
  if (definition && /\+nadgrids=(?!@?null(?:\s|$))/.test(definition))
    throw new Error(`Geo3D CRS ${id} requires its offline datum grids; register the complete verified definition before loading.`)
  return definition
}
