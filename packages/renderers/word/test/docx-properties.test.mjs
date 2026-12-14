import assert from 'node:assert/strict'
import test from 'node:test'
import { notifyDocumentProperties } from '../dist/docxProperties.js'

const model = {
  corePropsPart: {
    props: {
      title: ' Title ',
      subject: 'Topic',
      creator: 'Author',
      lastModifiedBy: 'Editor',
      created: '2026-01-01T15:30:40Z',
      modified: '2026-01-01T18:30:40+03:00',
      private: 'ignored'
    }
  },
  extendedPropsPart: { props: { application: 'Word', company: 'Sample', pages: 0, words: 123 } }
}

test('Word emits only scalar metadata for OOXML, with the parent identity for nested documents', () => {
  const events = []
  const context = {
    filename: 'nested.docx',
    rendererSelection: { parent: { source: { filename: 'input.zip' } } },
    options: { onDocumentProperties: (...args) => events.push(args) }
  }
  for (const type of ['docx', 'DOCM', 'dotx', 'dotm', 'doc', 'wordml', 'odt', 'rtf', undefined])
    notifyDocumentProperties(model, type, context)
  assert.deepEqual(
    events.map(([, item]) => item.type),
    ['docx', 'docm', 'dotx', 'dotm']
  )
  assert.deepEqual(events[0], [
    {
      title: 'Title',
      subject: 'Topic',
      creator: 'Author',
      lastModifiedBy: 'Editor',
      created: '2026-01-01T15:30:40Z',
      modified: '2026-01-01T18:30:40+03:00',
      Application: 'Word',
      Company: 'Sample',
      Pages: '0',
      Words: '123'
    },
    { filename: 'nested.docx', type: 'docx', parentFilename: 'input.zip' }
  ])
  events[0][0].title = 'Changed'
  assert.equal(model.corePropsPart.props.title, ' Title ')
  assert.equal(events[1][0].title, 'Title')
})

test('absent or malformed properties are omitted and stale previews deliver nothing', () => {
  const values = []
  const abort = new AbortController()
  const context = { signal: abort.signal, options: { onDocumentProperties: (p) => values.push(p) } }
  notifyDocumentProperties(undefined, 'docx', context)
  notifyDocumentProperties(
    {
      corePropsPart: { props: { title: {}, subject: ' ' } },
      extendedPropsPart: { props: { pages: -1, words: NaN } }
    },
    'docx',
    context
  )
  abort.abort()
  notifyDocumentProperties(model, 'docx', context)
  assert.deepEqual(values, [{}, {}])
  for (const onDocumentProperties of [
    () => {
      throw Error('observer')
    },
    async () => {
      throw Error('observer')
    }
  ])
    assert.doesNotThrow(() =>
      notifyDocumentProperties(model, 'docx', { options: { onDocumentProperties } })
    )
})
