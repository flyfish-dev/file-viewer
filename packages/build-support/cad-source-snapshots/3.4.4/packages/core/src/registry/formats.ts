export {
  DEFAULT_REGISTERED_EXTENSIONS,
  DEFAULT_RENDERER_DEFINITIONS,
  DEFAULT_STABLE_SUPPORTED_EXTENSIONS,
  DEFAULT_SUPPORTED_EXTENSIONS,
} from './formats.generated';

import { DEFAULT_RENDERER_DEFINITIONS } from './formats.generated';

const extensionsFor = (rendererId: string) => Object.freeze(
  [...(DEFAULT_RENDERER_DEFINITIONS.find(definition => definition.id === rendererId)?.extensions ?? [])]
);

export const ARCHIVE_EXTENSIONS = extensionsFor('archive');
/** Layer files which can share a coordinate system with sibling files in an archive. */
export const PCB_LAYER_EXTENSIONS: readonly string[] = Object.freeze([
  'gbr', 'ger', 'gerber', 'gtl', 'gbl', 'gts', 'gbs', 'gto', 'gbo', 'gtp', 'gbp', 'gm1', 'gml', 'gko', 'gta', 'gba', 'gdl', 'gdd',
  'drl', 'xln', 'exc', 'ncd', 'xnc', 'excellon',
]);
export const MODEL_EXTENSIONS = extensionsFor('model');
export const TEXT_EXTENSIONS = extensionsFor('code');
export const IMAGE_EXTENSIONS = extensionsFor('image');
