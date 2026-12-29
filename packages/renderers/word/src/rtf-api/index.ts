import * as rtf from '../sanitizeRtf.js'

/**
 * Existing synchronous RTF helpers remain available from the package root.
 * The word plugin itself does not use them until a document is opened. Keep
 * these forwarding functions behind their own side-effect-free entry: a
 * direct re-export from the lazy implementation makes esbuild fetch the
 * shared DOC parser and DOMPurify chunk on the first page load.
 */
export const createFileViewerRtfHyperlinkContainer: typeof rtf.createFileViewerRtfHyperlinkContainer =
  (documentRef, create, hyperlink, policy = undefined) =>
    rtf.createFileViewerRtfHyperlinkContainer(documentRef, create, hyperlink, policy)

export const isSafeFileViewerRtfHyperlink: typeof rtf.isSafeFileViewerRtfHyperlink =
  (value, policy = undefined) => rtf.isSafeFileViewerRtfHyperlink(value, policy)

export const sanitizeFileViewerRtfElement: typeof rtf.sanitizeFileViewerRtfElement =
  (documentRef, element, options = undefined) => rtf.sanitizeFileViewerRtfElement(documentRef, element, options)

export const sanitizeFileViewerRtfHtml: typeof rtf.sanitizeFileViewerRtfHtml =
  (documentRef, markup, options = undefined) => rtf.sanitizeFileViewerRtfHtml(documentRef, markup, options)

export const sanitizeFileViewerRtfHyperlink: typeof rtf.sanitizeFileViewerRtfHyperlink =
  (value, policy = undefined) => rtf.sanitizeFileViewerRtfHyperlink(value, policy)
