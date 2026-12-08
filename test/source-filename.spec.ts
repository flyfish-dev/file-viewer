import { describe, expect, it } from 'vitest'
import {
  getExtension,
  normalizeFilename,
  normalizeSource,
  resolveFileViewerSourceFilename,
  wrapFileViewerFileRef,
} from '../packages/core/src/source'
import { resolveFileViewerRemoteSourcePlan } from '../packages/core/src/source/loading'
import { buildFileViewerLifecycleContext } from '../packages/core/src/lifecycle/operations'

describe('issue #542: literal filenames and URL paths', () => {
  const names = [
    '1234#ASD.docx',
    'report?draft.xlsx',
    '进度 100%.pdf',
    'literal%23hash%3Fquestion.txt',
    '%E6%8A%A5%E5%91%8A.docx',
    'report%2523draft.docx',
    '#首份?.docx',
  ]

  it.each(names)('preserves File and explicit Blob/buffer names: %s', filename => {
    const file = new File(['sample'], filename)
    const expectedExtension = filename.slice(filename.lastIndexOf('.') + 1)
    expect(normalizeFilename(filename)).toBe(filename)
    expect(getExtension(filename)).toBe(expectedExtension)
    expect(resolveFileViewerSourceFilename({ file })).toBe(filename)
    expect(normalizeSource({ file })).toMatchObject({ filename, extension: expectedExtension })
    expect(normalizeSource({ file: new Blob(['sample']), filename })).toMatchObject({
      filename, extension: expectedExtension,
    })
    expect(normalizeSource({ buffer: new ArrayBuffer(1), filename })).toMatchObject({
      filename, extension: expectedExtension,
    })
    expect(wrapFileViewerFileRef(new Blob(['sample']), filename).name).toBe(filename)
  })

  it.each([
    ['https://example.test/reports/1234%23ASD.docx?token=one#preview', '1234#ASD.docx'],
    ['/reports/report%3Fdraft.xlsx?download=1#sheet', 'report?draft.xlsx'],
    ['reports/%E6%8A%A5%E5%91%8A.pdf?token=a.pdf#page=2', '报告.pdf'],
    ['//example.test/reports/literal%2523hash.txt?token=1', 'literal%23hash.txt'],
    ['/reports/invalid%escape.docx?download=1', 'invalid%escape.docx'],
  ])('decodes only the URL path once: %s', (url, filename) => {
    expect(resolveFileViewerSourceFilename({ url })).toBe(filename)
    expect(normalizeSource({ url })).toMatchObject({
      filename,
      extension: filename.slice(filename.lastIndexOf('.') + 1),
    })
    expect(resolveFileViewerRemoteSourcePlan({ url })).toMatchObject({ filename })
    // A URL-derived filename becomes a literal name at the next lifecycle stage.
    expect(normalizeSource({ url, filename })).toMatchObject({ filename })
    expect(buildFileViewerLifecycleContext({ phase: 'load-start', version: 1, source: 'url', url }))
      .toMatchObject({ filename })
  })

  it('prefers a literal filename over URL query/fragment metadata', () => {
    const filename = '显示#名称%23?.docx'
    const url = '/download?filename=ignored.pdf#response.txt'
    expect(resolveFileViewerSourceFilename({ filename, url })).toBe(filename)
    expect(resolveFileViewerRemoteSourcePlan({ filename, url })).toMatchObject({
      filename, extension: 'docx',
    })
    expect(buildFileViewerLifecycleContext({
      phase: 'load-start', version: 1, source: 'file',
      file: new File(['sample'], filename), url,
    })).toMatchObject({ filename, type: 'docx' })
  })
})
