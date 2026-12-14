import { describe, expect, it } from 'vitest'
import { selectSlideWindow, type SlideWindowOptions } from '../packages/renderers/pptx/src/slide-window'

const options = { initialSlides: 2, batchSize: 2, overscanViewport: 0.5 }
type Rect = { top: number, bottom: number }

// Exhaustive reference for the previous preview policy: retain the first
// slides, then intersecting slots in document order, or the nearest slot.
function exhaustive(slots: Rect[], viewport: Rect & { height: number }, opts: SlideWindowOptions) {
  const visible = new Set(slots.slice(0, opts.initialSlides).map((_, i) => i))
  const extra = viewport.height * opts.overscanViewport
  const cap = Math.max(12, opts.initialSlides + 4 * opts.batchSize)
  let nearest = -1
  let gap = Infinity
  slots.forEach((slot, i) => {
    const distance = Math.max(0, viewport.top - extra - slot.bottom, slot.top - viewport.bottom - extra)
    if (distance === 0 && visible.size < cap) visible.add(i)
    if (distance < gap) {
      gap = distance
      nearest = i
    }
  })
  if (nearest >= 0) visible.add(nearest)
  return [...visible]
}

describe('PPTX preview window', () => {
  it('matches exhaustive selection with gaps, mixed heights, zoom, overscan and the mount cap', () => {
    let y = -43.5
    const slots = Array.from({ length: 120 }, (_, i) => {
      const top = y
      const bottom = top + 10.5 + (i % 7) * 29
      y = bottom + 45
      return { top, bottom }
    })
    for (const height of [5, 70, 500, 50_000]) {
      for (let top = -1000; top < y + 1000; top += 83.5) {
        const viewport = { top, height, bottom: top + height }
        const selected = selectSlideWindow(slots.length, options, viewport, i => slots[i]!)
        expect([...selected]).toEqual(exhaustive(slots, viewport, options))
      }
    }
  })

  it('uses a bounded number of geometry reads for a jump across 100,000 slides', () => {
    let reads = 0
    const window = selectSlideWindow(100_000, options, { top: 0, bottom: 600, height: 600 }, i => {
      reads++
      const top = (i - 80_000) * 900
      return { top, bottom: top + 860 }
    })
    expect([...window]).toEqual([0, 1, 79_999, 80_000, 80_001])
    expect(reads).toBeLessThan(24)
  })

  it('keeps the earlier slot on a tie and handles an empty deck', () => {
    const viewport = { top: 140, bottom: 160, height: 20 }
    const measure = (i: number) => ({ top: i * 100, bottom: i * 100 + 100 })
    expect([...selectSlideWindow(0, options, viewport, measure)]).toEqual([])
    expect([...selectSlideWindow(6, options, { top: 340, bottom: 360, height: 20 },
      i => ({ top: i * 100 + 80, bottom: i * 100 + 120 }))]).toEqual([0, 1, 2])
  })
})
