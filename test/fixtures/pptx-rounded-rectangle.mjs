import JSZip from "jszip";

const drawing = "http://schemas.openxmlformats.org/drawingml/2006/main";
const presentation =
  "http://schemas.openxmlformats.org/presentationml/2006/main";
const relationships =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const shape = ({
  id,
  width,
  height,
  x,
  y,
  adjustment,
  preset = "roundRect",
}) => `
  <p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${x * 9525}" y="${y * 9525}"/><a:ext cx="${width * 9525}" cy="${height * 9525}"/></a:xfrm>
      <a:prstGeom prst="${preset}"><a:avLst>${adjustment}</a:avLst></a:prstGeom>
      <a:solidFill><a:srgbClr val="2474CE"/></a:solidFill>
      <a:ln><a:noFill/></a:ln>
    </p:spPr>
  </p:sp>`;

export const guide = (name, value) =>
  `<a:gd name="${name}" fmla="val ${value}"/>`;

// A generated one-slide OpenXML package, with no imported document or assets.
export function roundedRectangleFixture(
  shapes = [
    { width: 400, height: 12, x: 32, y: 32, adjustment: guide("adj", 50000) },
    { width: 400, height: 100, x: 32, y: 76, adjustment: guide("adj", 16000) },
    { width: 64, height: 100, x: 472, y: 76, adjustment: "" },
  ],
) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
    <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  </Types>`,
  );
  const relationship = (name, type, target) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${name}" Type="${relationships}/${type}" Target="${target}"/></Relationships>`;
  zip.file(
    "_rels/.rels",
    relationship("rDocument", "officeDocument", "ppt/presentation.xml"),
  );
  zip.file(
    "ppt/_rels/presentation.xml.rels",
    relationship("rSlide", "slide", "slides/slide1.xml"),
  );
  zip.file(
    "ppt/presentation.xml",
    `<p:presentation xmlns:p="${presentation}" xmlns:r="${relationships}">
    <p:sldIdLst><p:sldId id="256" r:id="rSlide"/></p:sldIdLst>
    <p:sldSz cx="${568 * 9525}" cy="${208 * 9525}"/>
  </p:presentation>`,
  );
  zip.file(
    "ppt/slides/slide1.xml",
    `<p:sld xmlns:p="${presentation}" xmlns:a="${drawing}">
    <p:cSld><p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
      ${shapes.map((item, index) => shape({ ...item, id: index + 2 })).join("")}
    </p:spTree></p:cSld>
  </p:sld>`,
  );
  return zip;
}
