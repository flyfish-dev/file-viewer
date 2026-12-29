import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { renderFileViewerOpenDocument } from '../dist/index.js';

const office = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const text = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
const table = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';

async function render(content) {
  const dom = new JSDOM('<main></main>');
  const original = { document: globalThis.document, DOMParser: globalThis.DOMParser };
  globalThis.document = dom.window.document;
  globalThis.DOMParser = dom.window.DOMParser;
  const target = dom.window.document.querySelector('main');
  let instance;
  try {
    const zip = new JSZip().file('content.xml', content);
    instance = await renderFileViewerOpenDocument(await zip.generateAsync({ type: 'arraybuffer' }), target, 'odt');
    return [...target.querySelectorAll('.odf-page p')].map(block => block.textContent);
  } finally {
    instance?.unmount();
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
    dom.window.close();
  }
}

function documentWith(body, prefix = 'text', other = '') {
  return `<o:document-content xmlns:o="${office}" xmlns:${prefix}="${text}" xmlns:tbl="${table}" xmlns:ext="urn:vendor" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0">
    ${other}<o:body><o:text>${body}</o:text></o:body></o:document-content>`;
}

test('ODT reads interleaved headings and paragraphs in document order', async () => {
  assert.deepEqual(await render(documentWith(
    '<text:h>Heading A</text:h><text:p>Body A</text:p><text:h>Heading B</text:h><text:p>Body B</text:p>',
  )), ['Heading A', 'Body A', 'Heading B', 'Body B']);
});

test('ODT follows namespaced blocks in lists and tables without selecting other parts', async () => {
  const body = `<t:p>First</t:p><t:list><t:list-item><t:h>List heading</t:h>
    <t:p>List <t:span>body</t:span></t:p></t:list-item></t:list><ext:p>Foreign block</ext:p>
    <tbl:table><tbl:table-row><tbl:table-cell><t:p>Cell</t:p></tbl:table-cell></tbl:table-row></tbl:table>
    <t:h>Last</t:h>`;
  assert.deepEqual(await render(documentWith(body, 't',
    '<o:scripts><o:script><t:p>Not document content</t:p></o:script></o:scripts>',
  )), ['First', 'List heading', 'List body', 'Cell', 'Last']);
});

test('ODT emits inline descendant text once, preserving text before and after it', async () => {
  const body = '<text:p>Left[<text:note text:id="n" text:note-class="footnote"><text:note-citation>1</text:note-citation>' +
    '<text:note-body><text:p>Footnote</text:p></text:note-body></text:note>]Right</text:p><text:h>After</text:h>';
  assert.deepEqual(await render(documentWith(body)), ['Left[1Footnote]Right', 'After']);
});

test('ODT keeps consecutive embedded paragraphs distinct, including through containers', async () => {
  const frame = '<draw:frame><draw:text-box>';
  const end = '</draw:text-box></draw:frame>';
  const body = '<text:p>Before</text:p><text:p>' + frame +
    '<text:p>Blue whale</text:p><text:list><text:list-item><text:p>Red fox</text:p>' +
    '</text:list-item><text:list-item><text:h>Green bird</text:h></text:list-item></text:list>' +
    end + '</text:p><text:p>After</text:p>';
  assert.deepEqual(await render(documentWith(body)), [
    'Before', 'Blue whale', 'Red fox', 'Green bird', 'After',
  ]);
});

test('ODT separates consecutive note and annotation paragraphs without duplication', async () => {
  const body = '<text:p>Before note<text:note><text:note-citation>1</text:note-citation>' +
    '<text:note-body><text:p>Blue whale</text:p><text:p>Red fox</text:p></text:note-body>' +
    '</text:note> after note.</text:p>' +
    '<text:p>Actual body<o:annotation><text:p>Blue whale</text:p><text:p>Red fox</text:p>' +
    '</o:annotation> after anchor.</text:p><text:p>Fin.</text:p>';
  assert.deepEqual(await render(documentWith(body)), [
    'Before note1Blue whale', 'Red fox after note.',
    'Actual bodyBlue whale', 'Red fox after anchor.', 'Fin.',
  ]);
});

test('ODT does not add boundaries to ruby, literal text or separate inline notes', async () => {
  const note = citation => '<text:note><text:note-citation>' + citation + '</text:note-citation>' +
    '<text:note-body><text:p>Embedded</text:p></text:note-body></text:note>';
  const body = '<text:p><text:ruby><text:ruby-base>水</text:ruby-base>' +
    '<text:ruby-text>みず</text:ruby-text></text:ruby> / &lt;symbol&gt;<![CDATA[ & literal]]></text:p>' +
    '<text:p>' + note('1') + ' and ' + note('2') + '</text:p>';
  assert.deepEqual(await render(documentWith(body)), ['水みず / <symbol> & literal', '1Embedded and 2Embedded']);
});
