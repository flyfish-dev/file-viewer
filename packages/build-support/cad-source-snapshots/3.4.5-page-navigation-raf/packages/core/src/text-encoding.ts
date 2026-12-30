/** Pure text decoding for parsers, without initializing formats, assets, or locales. */
export {
  decodeFileViewerTextBuffer,
  isValidFileViewerUtf8,
  resolveFileViewerTextEncoding,
  type ResolvedFileViewerTextEncoding,
} from './source/textEncoding';
