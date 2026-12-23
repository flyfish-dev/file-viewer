/**
 * Apple fonts are not guaranteed to exist on Linux or a self-hosted viewer.
 * Always ask for the authored face first. The private fallback name selects only
 * an already installed FreeSans face; no font data is bundled or fetched.
 */
const gillSubstitute = 'File Viewer Gill Sans Substitute';
const registeredDocuments = new WeakSet<Document>();

// Cap height, ascent and positive descent in thousandths of the author's em,
// from the Gill Sans descriptors in our licensed Keynote reference PDF.
// FreeSans declares a cap height of 729/1000 in its OS/2 table in all four
// styles. CSS scales the overrides as well, so remove sizeAdjust from them.
const gillMetrics = [
  ['FreeSans', '400', 'normal', 687, 918, 230],
  ['FreeSansOblique', '400', 'italic', 687, 909, 230],
  ['FreeSansBold', '700', 'normal', 682, 923, 235],
  ['FreeSansBoldOblique', '700', 'italic', 682, 921, 235],
] as const;

function registerGillSubstitute(doc: Document) {
  const Face = doc.defaultView?.FontFace;
  if (!Face || !doc.fonts || !('sizeAdjust' in Face.prototype) || registeredDocuments.has(doc)) return;
  registeredDocuments.add(doc);
  const percent = (value: number) => String(100 * value) + '%';
  for (const [local, weight, style, cap, ascent, descent] of gillMetrics) {
    const scale = cap / 729;
    // Some DOM library versions predate these CSS Fonts descriptors.
    const descriptors: FontFaceDescriptors & { sizeAdjust: string; ascentOverride: string; descentOverride: string; lineGapOverride: string } = {
      weight, style, sizeAdjust: percent(scale),
      ascentOverride: percent(ascent / 1000 / scale),
      descentOverride: percent(descent / 1000 / scale),
      lineGapOverride: '0%',
    };
    doc.fonts.add(new Face(gillSubstitute, 'local("' + local + '")', descriptors));
  }
}

const stack = (names: string[]) => [...new Set(names)].map(name => JSON.stringify(name)).join(', ') + ', sans-serif';

export function keynoteTextFamily(name: string | undefined, doc: Document): string {
  if (!name) return 'inherit';
  if (/^Helvetica\s?Neue$/i.test(name)) {
    return stack([name, 'Helvetica Neue', 'FreeSans', 'Helvetica', 'Arial', 'Liberation Sans']);
  }
  if (/^Gill\s?Sans$/i.test(name)) {
    registerGillSubstitute(doc);
    return stack([name, 'Gill Sans', 'Gill Sans MT', gillSubstitute, 'FreeSans', 'Trebuchet MS', 'Arial', 'Liberation Sans']);
  }
  return name;
}
