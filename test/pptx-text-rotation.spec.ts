import { describe, expect, it } from 'vitest'
import { resolveDrawingMlTextRotation } from '../packages/renderers/pptx/src/engine/support/layout'

describe('PPTX DrawingML text rotation', () => {
  it('compensates a vertically flipped shape', () => {
    expect(resolveDrawingMlTextRotation({ flipV: true })).toBe(180)
    expect(resolveDrawingMlTextRotation({ shapeRotation: 30, flipV: true })).toBe(210)
    expect(resolveDrawingMlTextRotation({ bodyRotation: 90, flipV: true })).toBe(270)
    expect(resolveDrawingMlTextRotation({ direction: 'vert', flipV: true })).toBe(270)
  })

  it('keeps the existing rotation when the shape is not vertically flipped', () => {
    expect(resolveDrawingMlTextRotation({ shapeRotation: 30 })).toBe(30)
    expect(resolveDrawingMlTextRotation({ shapeRotation: 30, flipV: false })).toBe(30)
  })

  it('only applies the vertical flip to inherited shape rotation', () => {
    for (const shapeRotation of [0, 30, 90, 180, 210, 270]) {
      expect(resolveDrawingMlTextRotation({ shapeRotation, upright: true, flipV: true })).toBe(0)
      expect(resolveDrawingMlTextRotation({ shapeRotation, flipV: true })).toBe((shapeRotation + 180) % 360)
    }
    expect(resolveDrawingMlTextRotation({ textTransformRotation: 45, flipV: true })).toBe(45)
    expect(resolveDrawingMlTextRotation({ textTransformRotation: 0, shapeRotation: 120, flipV: true })).toBe(0)
    expect(resolveDrawingMlTextRotation({ upright: true, flipV: true, direction: 'vert', bodyRotation: 20 })).toBe(110)
  })
})
