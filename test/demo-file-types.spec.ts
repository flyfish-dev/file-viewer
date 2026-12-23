import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SUPPORTED_EXTENSIONS } from '@file-viewer/core'
import {
  extensionOf,
  fileIconMeta,
  fileNameOf,
  getFileIconMeta,
  safeDecodeURIComponent
} from '../apps/viewer-demo/src/composables/useDemoFileTypes'
import { resolveDemoFormatSettingsSection } from '../apps/viewer-demo/src/composables/useDemoViewerSettings'
import {
  DEMO_BRAND_DARK_COLORS,
  DEMO_BRAND_ICONS
} from '../apps/viewer-demo/src/data/demoFileBrandIcons'
import { DEMO_FILE_ICON_PALETTES } from '../apps/viewer-demo/src/data/demoFileIconPalettes'

const relativeLuminance = (hex: string): number => {
  const channels =
    hex
      .replace('#', '')
      .match(/.{2}/g)
      ?.map((value) => Number.parseInt(value, 16) / 255) ?? []
  const [red = 0, green = 0, blue = 0] = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  )
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

const contrastRatio = (foreground: string, background: string): number => {
  const brighter = Math.max(relativeLuminance(foreground), relativeLuminance(background))
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background))
  return (brighter + 0.05) / (darker + 0.05)
}

describe('demo file type helpers', () => {
  it('uses a local file name literally and treats only URL strings as URLs', () => {
    const file = { name: '季度报表 #2?价格%23.tsv' }
    expect(fileNameOf(file)).toBe(file.name)
    expect(extensionOf(file)).toBe('tsv')
    expect(getFileIconMeta(file).family).toBe('sheet')
    expect(extensionOf({ name: 'document%2Edocx' })).toBe('')
    expect(extensionOf({ name: '方案#1.tar.gz' })).toBe('tar.gz')
    expect(extensionOf('https://example.test/file%231.tsv?name=other.docx#end')).toBe('tsv')
  })

  it('never throws on malformed percent-encoded paths', () => {
    expect(safeDecodeURIComponent('%')).toBe('%')
    expect(fileNameOf('/files/quarterly%report.docx?token=private')).toBe('quarterly%report.docx')
  })

  it('hides query and hash data from the displayed filename', () => {
    expect(fileNameOf('https://example.test/reports/board%20pack.pdf?token=secret#page=2')).toBe(
      'board pack.pdf'
    )
  })

  it('normalizes Windows paths and compound archive extensions', () => {
    expect(fileNameOf('C:\\Documents\\archive.tar.gz')).toBe('archive.tar.gz')
    expect(extensionOf('C:\\Documents\\archive.tar.gz')).toBe('tar.gz')
  })

  it('returns licensed brand marks for known formats', () => {
    expect(getFileIconMeta('word.docx')).toEqual({
      icon: 'W',
      family: 'word',
      brand: 'microsoft-word'
    })
    expect(getFileIconMeta('drawing.dwfx')).toEqual({
      icon: 'DWFx',
      family: 'cad',
      brand: 'autocad'
    })
  })

  it('provides a professional family fallback for every core extension', () => {
    for (const extension of DEFAULT_SUPPORTED_EXTENSIONS) {
      expect(fileIconMeta[extension.toLowerCase()], extension).toBeDefined()
      expect(fileIconMeta[extension.toLowerCase()]?.family, extension).toBeTruthy()
      expect(fileIconMeta[extension.toLowerCase()]?.family, extension).not.toBe('generic')
      expect(fileIconMeta[extension.toLowerCase()]?.icon, extension).toBeTruthy()
    }
  })

  it('ships a complete, contrast-safe light and dark palette for every icon family', () => {
    const families = new Set(Object.values(fileIconMeta).map((meta) => meta.family))
    families.add('generic')

    expect(Object.keys(DEMO_FILE_ICON_PALETTES).sort()).toEqual([...families].sort())
    for (const [family, palette] of Object.entries(DEMO_FILE_ICON_PALETTES)) {
      for (const [theme, tokens] of Object.entries(palette)) {
        expect(
          contrastRatio(tokens.accent, tokens.surface),
          `${family}/${theme} accent`
        ).toBeGreaterThanOrEqual(3)
        expect(
          contrastRatio(tokens.label, tokens.surface),
          `${family}/${theme} label`
        ).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('provides a dedicated dark color for every licensed brand mark', () => {
    expect(Object.keys(DEMO_BRAND_DARK_COLORS).sort()).toEqual(Object.keys(DEMO_BRAND_ICONS).sort())

    for (const [extension, meta] of Object.entries(fileIconMeta)) {
      if (!meta.brand) continue
      const contrast = contrastRatio(
        DEMO_BRAND_DARK_COLORS[meta.brand],
        DEMO_FILE_ICON_PALETTES[meta.family].dark.surface
      )
      expect(contrast, `${extension}/${meta.brand}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('keeps the file icon shell flat and theme-native', () => {
    const iconSource = readFileSync(
      new URL('../apps/viewer-demo/src/components/demo/DemoFileTypeIcon.vue', import.meta.url),
      'utf8'
    )

    expect(iconSource).not.toContain('linear-gradient')
    expect(iconSource).not.toMatch(/\bfilter\s*:/)
    expect(iconSource).toContain("medical: 'stethoscope'")
    expect(iconSource).toContain("signature: 'signature'")
    expect(iconSource).toContain(".demo-shell[data-demo-theme='dark'] .demo-file-type-icon")
  })

  it('does not show unrelated PDF settings for formats without a settings section', () => {
    expect(resolveDemoFormatSettingsSection('slides.pptx')).toBe('none')
    expect(resolveDemoFormatSettingsSection('invoice.ofd')).toBe('none')
    expect(resolveDemoFormatSettingsSection('manual.pdf')).toBe('pdf')
  })
})
