// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createRendererRegistry } from '../packages/core/src'
import { mountViewer } from '../packages/core/src/browser'

describe('issue #542: names through the browser controller', () => {
  it.each([
    ['local File', { file: new File(['sample'], '1234#ASD.docx') }, '1234#ASD.docx'],
    ['explicit buffer name', { buffer: new Uint8Array([1]).buffer, filename: '文档?literal%23.docx' }, '文档?literal%23.docx'],
    ['encoded URL', { url: '/files/literal%2523%3Fname.docx?token=one#preview' }, 'literal%23?name.docx'],
  ] as const)('preserves %s and selects the document renderer', async (_name, source, filename) => {
    const host = document.createElement('main'); document.body.append(host)
    const seen: string[] = []
    const controller = mountViewer(host, { options: { autoRenderers: false, toolbar: false } }, {
      fetchFile: async () => new Blob(['sample']),
      registry: createRendererRegistry([{
        id: 'filename-fixture', label: 'Filename fixture', category: 'document', extensions: ['docx'],
        load: async ({ source, surface }) => {
          seen.push(source.filename)
          surface.container.textContent = source.filename
          return {}
        },
      }]),
    })
    try {
      await controller.load(source)
      expect(seen).toEqual([filename])
      expect(controller.getState()).toMatchObject({ ready: true, error: null })
      expect(controller.getApi()?.getSource?.()).toMatchObject({ filename, extension: 'docx' })
    } finally { controller.destroy(); host.remove() }
  })
})
