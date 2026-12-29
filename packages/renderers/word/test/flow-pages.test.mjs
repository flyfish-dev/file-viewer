import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountDocumentFlow } from '../dist/documentFlow.js';
import { prepareRtfLayout, rtfFlowBlocks } from '../dist/rtfLayout.js';
import { readOdtFlowStyles } from '../dist/odtFlowStyles.js';

const R = String.raw;
const buf = (raw) => new Uint8Array(Buffer.from(raw, 'latin1')).buffer;
const decode = (b) => Buffer.from(b).toString('latin1');
const uid = () => 'abc123';

test('ordinary text, escaped words, unicode fallback, binary bytes and destinations do not create page breaks', () => {
  for (const raw of [
    R`{\rtf1 hello \\page world}`,
    R`{\rtf1 hello \pagex world}`,
    R`{\rtf1 {\*\note \page raw} \u97? end}`,
    R`{\rtf1{\header \page A}body}`,
    R`{\rtf1{\pict\bin5 \page}body}`,
    R`{\rtf1\uc1\u233\page body}`,
  ]) {
    const input = buf(raw);
    const out = prepareRtfLayout(input, uid);
    assert.equal(out.marker, '');
    assert.equal(out.buffer, input);
  }
});

test('only authored body controls change; paper and solid margins convert from twips', () => {
  const input = buf(
    R`{\rtf1\paperw12240\paperh15840\margl1080\margr1080\margt720\margb720 Before\page \b Next\b0\page Last}`,
  );
  const out = prepareRtfLayout(input, uid);
  assert.deepEqual(out.paper, { width: 816, height: 1056, margins: [48, 72, 48, 72] });
  assert.equal(out.marker, 'FvPageabc123End');
  assert.equal(decode(out.buffer).split(out.marker).length - 1, 2);
  assert.ok(decode(input).includes(R`Before\page`));
  assert.ok(decode(out.buffer).includes(R`\b Next\b0`));
});

test('an authored break inside multiple formatting runs keeps text and both sides of their styling', () => {
  const dom = new JSDOM('<article><p><b>OneFv</b><i>PageXEndTwoFvPageXEndThree</i></p></article>');
  try {
    const parts = rtfFlowBlocks(dom.window.document.querySelector('p'), 'FvPageXEnd');
    assert.deepEqual(
      parts.map((p) => p.element.textContent),
      ['One', 'Two', 'Three'],
    );
    assert.deepEqual(
      parts.map((p) => Boolean(p.before)),
      [false, true, true],
    );
    assert.equal(parts[0].element.querySelector('b')?.textContent, 'One');
    assert.equal(parts[1].element.querySelector('i')?.textContent, 'Two');
    assert.equal(parts[2].element.querySelector('i')?.textContent, 'Three');
  } finally {
    dom.window.close();
  }
});

test('ODF namespaced, inherited styles retain source breaks and page dimensions', () => {
  const ns = 'urn:oasis:names:tc:opendocument:xmlns:';
  const dom = new JSDOM();
  try {
    const s = new dom.window.DOMParser().parseFromString(
      '<o:d xmlns:o="' +
        ns +
        'office:1.0" xmlns:s="' +
        ns +
        'style:1.0" xmlns:f="' +
        ns +
        'xsl-fo-compatible:1.0"><s:default-style s:family="paragraph"><s:text-properties f:font-size="12pt"/></s:default-style><s:style s:name="Body" s:family="paragraph"><s:paragraph-properties f:break-before="page" f:margin-top="0.5in"/></s:style><s:style s:name="Child" s:family="paragraph" s:parent-style-name="Body"><s:paragraph-properties f:break-after="page"/></s:style><s:page-layout s:name="A"><s:page-layout-properties f:page-width="8.5in" f:page-height="11in" f:margin="1in"/></s:page-layout><s:master-page s:page-layout-name="A"/></o:d>',
      'text/xml',
    );
    const content = new dom.window.DOMParser().parseFromString('<r/>', 'text/xml');
    const result = readOdtFlowStyles(content, s);
    const st = result.resolve('Child');
    assert.equal(st.fontSize, 16);
    assert.equal(st.top, 48);
    assert.equal(st.before, true);
    assert.equal(st.after, true);
    assert.deepEqual(result.paper, { width: 816, height: 1056, margins: [96, 96, 96, 96] });
  } finally {
    dom.window.close();
  }
});

test('a failed first measurement releases observers and listeners before rejecting the mount', () => {
  const dom = new JSDOM('<main><section></section></main>');
  try {
    const doc = dom.window.document,
      host = doc.querySelector('main'),
      shell = doc.querySelector('section');
    let observed = false;
    dom.window.ResizeObserver = class {
      observe() {
        observed = true;
      }
      disconnect() {
        observed = false;
      }
    };
    const registrations = new Set(),
      fonts = new dom.window.EventTarget();
    Object.defineProperty(doc, 'fonts', { value: fonts });
    for (const [target, type] of [
      [shell, 'load'],
      [fonts, 'loadingdone'],
    ]) {
      const add = target.addEventListener.bind(target),
        remove = target.removeEventListener.bind(target);
      target.addEventListener = (kind, listener, ...opts) => {
        if (kind === type) registrations.add(listener);
        return add(kind, listener, ...opts);
      };
      target.removeEventListener = (kind, listener, ...opts) => {
        if (kind === type) registrations.delete(listener);
        return remove(kind, listener, ...opts);
      };
    }
    const noGeometry = new Error('layout unavailable');
    Object.defineProperty(shell, 'clientWidth', {
      get() {
        throw noGeometry;
      },
    });
    assert.throws(
      () =>
        mountDocumentFlow(shell, host, 'page', [], {
          width: 700,
          height: 1000,
          margins: [40, 40, 40, 40],
        }),
      (e) => e === noGeometry,
    );
    assert.equal(observed, false);
    assert.equal(registrations.size, 0);
  } finally {
    dom.window.close();
  }
});
