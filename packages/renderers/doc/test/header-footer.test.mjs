import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMsDoc, renderMsDoc } from '../dist/index.js';
import { runningStoryDoc } from './helpers/header-footer-fixture.mjs';

for (const evenAndOdd of [true, false]) {
  test('header and footer slots stay separate from body, inherit and explicitly clear; even/odd = ' + evenAndOdd, () => {
    const parsed = parseMsDoc(runningStoryDoc({ evenAndOdd }), { includePageGeometry: true });
    const { sections, stories, evenAndOdd: enabled } = parsed.headerFooters;
    const rendered = renderMsDoc(parsed);
    assert.equal(enabled, evenAndOdd);
    assert.equal(sections.length, 3);
    assert.deepEqual(parsed.pageSections.map(s => [s.blockIndex, s.headerFooterIndex, s.section.differentFirstPage]), [[0, 0, true], [1, 1, false], [2, 2, false]]);
    assert.deepEqual(parsed.pageSections.map(s => s.section.footerDistanceTwips), [360, 360, 360]);
    assert.deepEqual(sections[1], sections[0]);
    assert.equal(stories.length, 7);
    for (const [type, text] of Object.entries({ evenHeader: 'Even header', oddHeader: 'Regular header', evenFooter: 'Even footer', oddFooter: 'Regular footer' }))
      assert.match(rendered.headerFooterHtml[sections[0][type]], new RegExp(text));
    const plain = html => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').trim();
    assert.equal(plain(rendered.headerFooterHtml[sections[0].firstHeader]), '');
    assert.equal(plain(rendered.headerFooterHtml[sections[0].firstFooter]), '');
    assert.notEqual(sections[2].oddFooter, sections[1].oddFooter);
    assert.equal(plain(rendered.headerFooterHtml[sections[2].oddFooter]), '');
    assert.equal(parsed.meta.counts.paragraphs, 3);
    assert.equal(parsed.blocks.length, 3);
    assert.doesNotMatch(rendered.html, /header|footer|footnote/i);
    assert.deepEqual(parsed.blocks.map(b => b.text), ['Body one', 'Body two', 'Body three']);
    assert.equal(parsed.warnings.some(w => w.code === 'MSDOC_HEADER_FOOTER_DIRECTORY_INVALID'), false);
  });
}

test('SEPX page counters retain Word 97 and modern restart operands separately from their enable flag', () => {
  const data = runningStoryDoc({ numbering: [
    { restart: true, legacy: 2 }, { restart: true, legacy: 4, modern: 100001 }, { restart: false, modern: 8 },
  ] });
  assert.deepEqual(parseMsDoc(data, { includePageGeometry: true }).pageSections.map(({ section }) =>
    [section.restartPageNumbering, section.pageNumberStart]), [[true, 2], [true, 100001], [false, 8]]);
});

test('a bad story guard is isolated; a bad PLC is ignored without damaging body content', () => {
  for (const damaged of ['guard', 'directory']) {
    const parsed = parseMsDoc(runningStoryDoc({ damaged }), { includePageGeometry: true });
    assert.deepEqual(parsed.blocks.map(b => b.text), ['Body one', 'Body two', 'Body three']);
    if (damaged === 'directory') {
      assert.equal(parsed.headerFooters, undefined);
      assert.ok(parsed.warnings.some(w => w.code === 'MSDOC_HEADER_FOOTER_DIRECTORY_INVALID'));
    } else {
      const slots = parsed.headerFooters.sections[0], html = renderMsDoc(parsed).headerFooterHtml;
      assert.equal(html[slots.oddHeader], '');
      assert.match(html[slots.oddFooter], /Regular footer/);
      assert.ok(parsed.warnings.some(w => w.code === 'MSDOC_HEADER_FOOTER_STORY_INVALID' && w.count === 1));
    }
  }
});
