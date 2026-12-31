import { getExtension, PCB_LAYER_EXTENSIONS, type FileRenderContext } from '@file-viewer/core'
import { check, cooperate, bounds, extend } from './geometry.js'
import { MAX_WEIGHT, type Layer } from './plot.js'
import { boardColors, paintPlot } from './paint.js'

export type Side = 'single' | 'top' | 'bottom'
type Related = NonNullable<FileRenderContext['relatedFiles']>

export async function parseLayer(
  bytes: ArrayBuffer,
  name: string,
  type: string,
  signal?: AbortSignal
) {
  const header = new TextDecoder().decode(bytes.slice(0, 512))
  const drill =
    /(?:^|[\n\r])\s*M48\b/i.test(header) ||
    (/^(drl|xln|exc|ncd|xnc|excellon)$/.test(type) && !/%(?:FS|MO|AD)/.test(header))
  return drill
    ? (await import('./drill.js')).parseDrill(bytes, name, type, signal)
    : (await import('./gerber.js')).parseGerber(bytes, name, type, signal)
}

export function boardSiblings(related: Related = [], primary: string) {
  return related.filter(
    (file) => file.name !== primary && PCB_LAYER_EXTENSIONS.includes(getExtension(file.name))
  )
}

export async function assemble(primary: Layer, size: number, others: Related, signal: AbortSignal) {
  const layers = [primary]
  let total = size,
    cost = primary.plot.weight
  if (others.length > 63) throw new RangeError('Too many layers')
  for (const file of others) {
    if (
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      file.size > 16 * 1024 * 1024 ||
      (total += file.size) > 32 * 1024 * 1024
    ) {
      throw new RangeError('Board exceeds preview limit')
    }
  }
  for (const file of others) {
    await cooperate(signal)
    const buffer = await file.arrayBuffer()
    check(signal)
    if (buffer.byteLength > file.size) throw new RangeError('Layer size mismatch')
    const layer = await parseLayer(buffer, file.name, getExtension(file.name), signal)
    cost += layer.plot.weight
    if (cost > MAX_WEIGHT) throw new RangeError('Board too complex')
    layers.push(layer)
  }
  return layers
}

const LAYER_ORDER: Record<Layer['kind'], number> = {
  other: 0,
  copper: 1,
  mask: 2,
  paste: 3,
  ink: 4,
  outline: 5,
  drill: 6
}

function selectVisibleLayers(layers: Layer[], side: Side): Layer[] {
  return (
    side === 'single'
      ? layers.slice(0, 1)
      : layers.filter((layer) => layer.side === side || layer.side === 'both')
  )
    .filter((layer) => layer.plot.marks.length > 0)
    .sort((a, b) => LAYER_ORDER[a.kind] - LAYER_ORDER[b.kind])
}

export function projectBoard(layers: Layer[], side: Side) {
  const visible = selectVisibleLayers(layers, side)
  const box = bounds()
  for (const { plot } of side === 'single' ? visible : layers) {
    if (!plot.marks.length) continue
    extend(box, plot.box.left, plot.box.bottom)
    extend(box, plot.box.right, plot.box.top)
  }
  return {
    box,
    count: visible.length,
    warnings: visible.some((layer) => layer.warnings > 0),
    paint(ctx: CanvasRenderingContext2D, scale: number) {
      for (const { kind, plot } of visible) {
        ctx.globalAlpha = kind === 'mask' && side !== 'single' ? 0.56 : 1
        paintPlot(ctx, plot, side === 'single' ? '#f3b472' : boardColors[kind], scale)
      }
      ctx.globalAlpha = 1
    }
  }
}
