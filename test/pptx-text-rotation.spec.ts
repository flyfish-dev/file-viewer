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

  it('applies the flip compensation after upright and text transform overrides', () => {
    expect(resolveDrawingMlTextRotation({ shapeRotation: 90, upright: true, flipV: true })).toBe(180)
    expect(resolveDrawingMlTextRotation({ textTransformRotation: 45, flipV: true })).toBe(225)
    expect(resolveDrawingMlTextRotation({ shapeRotation: 270, flipV: true })).toBe(90)
  })
})
