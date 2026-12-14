/** Add click-by-click graphic parts to an existing synthetic graphic frame. */
export async function addGraphicBuilds(zip, page, shapeId, parts) {
  const file = 'ppt/slides/slide' + page + '.xml';
  const xml = await zip.file(file).async('string');
  const actions = parts.map((part, i) =>
    `<p:par><p:cTn id="${3 + 2*i}"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>` +
    `<p:set><p:cBhvr><p:cTn id="${4 + 2*i}" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="${shapeId}">` +
    `<p:graphicEl>${part}</p:graphicEl></p:spTgt></p:tgtEl>` +
    '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>' +
    '<p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par>');
  const timing = '<p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst>' +
    '<p:seq><p:cTn id="2" nodeType="mainSeq"><p:childTnLst>' + actions.join('') +
    '</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>';
  zip.file(file, xml.replace('</p:sld>', timing + '</p:sld>'));
}
