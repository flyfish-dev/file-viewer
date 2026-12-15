import { makePresentation } from './chart-fixture.mjs'

const drawing = 'http://schemas.openxmlformats.org/drawingml/2006'
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const box = (x, y, w, h) => `<a:off x="${x * 9525}" y="${y * 9525}"/><a:ext cx="${w * 9525}" cy="${h * 9525}"/>`
const run = (text, size, bold = false) =>
  `<a:r><a:rPr sz="${size * 100}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="143653"/></a:solidFill>` +
  `<a:latin typeface="Arial"/></a:rPr><a:t>${text}</a:t></a:r>`
const textBox = (id, x, y, w, h, paragraphs, link = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="!!shape${id}">${link}</p:cNvPr><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm>${box(x, y, w, h)}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
  `<p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`
const frame = (id, kind, coords, content) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${kind}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
  `<p:xfrm>${coords}</p:xfrm><a:graphic><a:graphicData uri="${drawing}/${kind}">${content}</a:graphicData></a:graphic></p:graphicFrame>`

const cell = (text, color, attrs = '', anchor = 'ctr') =>
  `<a:tc ${attrs}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${run(text, 14)}</a:p></a:txBody>` +
  `<a:tcPr anchor="${anchor}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:tcPr></a:tc>`
const table = '<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="1714500"/><a:gridCol w="2000250"/></a:tblGrid>' +
  '<a:tr h="857250">' + cell('Prototype', 'C6EADD', 'rowSpan="2"') + cell('Internal use', 'EAF6F4') + '</a:tr>' +
  '<a:tr h="857250">' + cell('', 'C6EADD', 'vMerge="1"') + cell('Field trial', 'E4F0F7') + '</a:tr></a:tbl>'

const points = values => values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')
const series = (i, name, values) =>
  `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${name}</c:v></c:tx>` +
  `<c:cat><c:strLit>${points(['Design', 'Quality', 'Speed', 'Cost', 'Support'])}</c:strLit></c:cat>` +
  `<c:val><c:numLit>${points(values)}</c:numLit></c:val></c:ser>`
const radar = `<c:chartSpace xmlns:c="${drawing}/chart"><c:chart><c:plotArea><c:radarChart><c:radarStyle val="marker"/>` +
  series(0, 'Spring', [4, 3, 5, 2, 3]) + series(1, 'Summer', [3, 5, 4, 3, 5]) +
  '<c:axId val="1"/><c:axId val="2"/></c:radarChart><c:catAx><c:axId val="1"/></c:catAx>' +
  '<c:valAx><c:axId val="2"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/></c:legend></c:chart></c:chartSpace>'

const click = '<p:timing><p:tnLst><p:seq><p:cTn nodeType="mainSeq"><p:childTnLst>' +
  '<p:par><p:cTn nodeType="clickEffect"><p:childTnLst><p:animEffect transition="in" filter="fade">' +
  '<p:cBhvr><p:cTn dur="160" fill="hold"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cBhvr>' +
  '</p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq></p:tnLst></p:timing>'

/** Offline sample used by the browser regression and before/after screenshots. */
export async function makeEmbeddedPresentation(JSZip) {
  const zip = await JSZip.loadAsync(await makePresentation(JSZip))
  const bullets = ['&#x2022;', '&#8226;', '•'].map((glyph, i) =>
    `<a:p><a:pPr marL="285750" indent="-285750"><a:buChar char="${glyph}"/></a:pPr>` +
    run(['Review the latest designs', 'Compare both trials', 'Plan the next milestone'][i], 16) + '</a:p>').join('')
  const title = textBox(2, 40, 36, 870, 62, '<a:p>' + run('Product review', 30, true) + '</a:p>')
  const cover = title + textBox(3, 42, 136, 412, 126, bullets) + frame(4, 'table', box(50, 294, 390, 180), table) +
    frame(5, 'chart', box(492, 94, 426, 384), `<c:chart xmlns:c="${drawing}/chart" r:id="radar"/>`)
  const rel = 'ppt/slides/_rels/slide1.xml.rels'
  zip.file(rel, (await zip.file(rel).async('string')).replace('</Relationships>',
    `<Relationship Id="radar" Type="${relationships}/chart" Target="../charts/chart1.xml"/></Relationships>`))
  zip.file('ppt/charts/chart1.xml', radar)
  for (const n of [1, 2, 3]) {
    const path = `ppt/slides/slide${n}.xml`
    const action = '<a:hlinkClick action="ppaction://hlinkshowjump?jump=firstslide"/>'
    const body = n === 1 ? cover : textBox(2, n === 2 ? 40 : 400, 110, 460, 80,
      '<a:p>' + run('Back to overview', 26, true) + '</a:p>', action)
    const effect = n === 2 ? '<p:fade/>' : '<p159:morph xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" option="byObject"/>'
    const playback = n === 1 ? click :
      `<p:transition xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" p14:dur="300">${effect}</p:transition>`
    zip.file(path, (await zip.file(path).async('string'))
      .replace('</p:spTree>', body + '</p:spTree>').replace('</p:sld>', playback + '</p:sld>'))
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
