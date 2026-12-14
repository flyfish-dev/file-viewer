import type {
  FileViewerFileRef,
  FileViewerSource,
} from '../contracts/types';
import { DEFAULT_RENDERER_DEFINITIONS, DEFAULT_SUPPORTED_EXTENSIONS } from '../registry/formats';
import {
  getExtension,
  normalizeFileExtension,
  normalizeFilename,
  normalizeSource,
} from './index';

export type FileViewerPrecheckStatus = 'ready' | 'invalid' | 'unsupported';

export type FileViewerPrecheckReason =
  | 'content-valid'
  | 'content-not-inspected'
  | 'content-inconclusive'
  | 'empty-structured-file'
  | 'signature-mismatch'
  | 'invalid-package'
  | 'missing-package-part'
  | 'unsupported-extension';

export interface FileViewerPrecheckOptions {
  /** Filename used when a Blob or ArrayBuffer has no name. */
  filename?: string;
  /** Explicit extension, with or without a leading dot. */
  type?: string;
  /** Restricts the result to the renderers installed by the host application. */
  supportedExtensions?: Iterable<string>;
  /** Maximum ZIP central-directory bytes inspected. Defaults to 8 MiB. */
  maxPackageMetadataBytes?: number;
}

export interface FileViewerPrecheckResult {
  filename: string;
  extension: string;
  rendererId: string | null;
  supported: boolean;
  inspected: boolean;
  /** `null` means the extension is supported but no structural validator exists. */
  valid: boolean | null;
  previewable: boolean;
  status: FileViewerPrecheckStatus;
  reason: FileViewerPrecheckReason;
  missingParts: string[];
}

type FileViewerPrecheckInput = FileViewerSource | FileViewerFileRef;

interface ZipInspection {
  signatureValid: boolean;
  entries?: string[];
  encrypted?: boolean;
}

interface ContentInspection {
  inspected: boolean;
  valid: boolean | null;
  reason: FileViewerPrecheckReason;
  missingParts?: string[];
}

const DEFAULT_MAX_PACKAGE_METADATA_BYTES = 8 * 1024 * 1024;
const ZIP_LOCAL_SIGNATURE = 0x04034b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_END_SIGNATURE = 0x06054b50;
const ZIP64_SENTINEL = 0xffffffff;
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

const OPEN_XML_REQUIRED_PARTS: Record<string, readonly string[]> = {
  docx: ['[content_types].xml', 'word/document.xml'],
  docm: ['[content_types].xml', 'word/document.xml'],
  dotx: ['[content_types].xml', 'word/document.xml'],
  dotm: ['[content_types].xml', 'word/document.xml'],
  xlsx: ['[content_types].xml', 'xl/workbook.xml'],
  xltx: ['[content_types].xml', 'xl/workbook.xml'],
  xlsm: ['[content_types].xml', 'xl/workbook.xml'],
  xltm: ['[content_types].xml', 'xl/workbook.xml'],
  xlsb: ['[content_types].xml', 'xl/workbook.bin'],
  pptx: ['[content_types].xml', 'ppt/presentation.xml'],
  pptm: ['[content_types].xml', 'ppt/presentation.xml'],
  potx: ['[content_types].xml', 'ppt/presentation.xml'],
  potm: ['[content_types].xml', 'ppt/presentation.xml'],
  ppsx: ['[content_types].xml', 'ppt/presentation.xml'],
  ppsm: ['[content_types].xml', 'ppt/presentation.xml'],
  odt: ['content.xml'],
  ods: ['content.xml'],
  odp: ['content.xml'],
  ofd: ['ofd.xml'],
  numbers: ['index/document.iwa'],
  epub: ['meta-inf/container.xml'],
  xps: ['[content_types].xml'],
  dwfx: ['[content_types].xml'],
};

const ZIP_EXTENSIONS = new Set([
  ...Object.keys(OPEN_XML_REQUIRED_PARTS),
  'zip', 'zipx', 'jar', 'war', 'ear', 'apk', 'cbz',
]);

const OLE_EXTENSIONS = new Set(['doc', 'dot', 'xls', 'xlt', 'ppt', 'msg']);
const TEXT_DECODER = new TextDecoder('utf-8');

const isArrayBuffer = (value: unknown): value is ArrayBuffer => value instanceof ArrayBuffer;

const isBlob = (value: unknown): value is Blob => (
  typeof Blob !== 'undefined' && value instanceof Blob
);

const toSource = (
  input: FileViewerPrecheckInput,
  options: FileViewerPrecheckOptions
): FileViewerSource => {
  if (isArrayBuffer(input)) {
    return { buffer: input, filename: options.filename, type: options.type };
  }
  if (isBlob(input)) {
    return { file: input, filename: options.filename, type: options.type };
  }
  return {
    ...input,
    filename: options.filename || input.filename,
    type: options.type || input.type,
  };
};

const startsWithBytes = (bytes: Uint8Array, expected: readonly number[]) => (
  expected.every((value, index) => bytes[index] === value)
);

const ZIP_TAIL_BYTES = 22 + 0xffff;

const findEndOfCentralDirectory = (tail: DataView) => {
  for (let offset = tail.byteLength - 22; offset >= 0; offset--) {
    if (
      tail.getUint32(offset, true) === ZIP_END_SIGNATURE &&
      offset + 22 + tail.getUint16(offset + 20, true) === tail.byteLength
    ) return offset;
  }
  return -1;
};

// Use the directory as a routing hint only. Never open a member or resolve
// its path. An incomplete directory cannot be used to make a positive match.
const collectCentralDirectoryEntries = (
  bytes: Uint8Array,
  count: number,
  directoryStart: number
): ZipInspection => {
  const entries: string[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  let encrypted = false;
  while (offset + 46 <= bytes.byteLength && entries.length < count) {
    if (
      view.getUint32(offset, true) !== ZIP_CENTRAL_SIGNATURE ||
      view.getUint16(offset + 34, true) !== 0
    ) break;
    // We only support one disk and ordinary 32-bit offsets. Fail closed
    // before offering a name from a directory pointing outside the file.
    const compressedSize = view.getUint32(offset + 20, true);
    const headerOffset = view.getUint32(offset + 42, true);
    if (
      compressedSize === ZIP64_SENTINEL ||
      view.getUint32(offset + 24, true) === ZIP64_SENTINEL ||
      headerOffset + 30 + compressedSize > directoryStart
    ) break;
    const flags = view.getUint16(offset + 8, true);
    const filenameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const end = offset + 46 + filenameLength;
    const next = end + extraLength + commentLength;
    if (!filenameLength || next > bytes.byteLength) break;
    encrypted ||= (flags & 1) !== 0;
    entries.push(TEXT_DECODER.decode(bytes.subarray(offset + 46, end)));
    offset = next;
  }
  return offset === bytes.byteLength && entries.length === count
    ? { signatureValid: true, entries, encrypted }
    : { signatureValid: true };
};

const inspectZip = async (
  source: FileViewerSource,
  maxPackageMetadataBytes: number,
  signal?: AbortSignal
): Promise<ZipInspection | null> => {
  const input = source.buffer ?? source.file;
  if (!input) return null;
  signal?.throwIfAborted();
  const size = isArrayBuffer(input) ? input.byteLength : input.size;
  if (size < 22) return { signatureValid: false };
  const read = async (start: number, length: number) => {
    if (isArrayBuffer(input)) return new Uint8Array(input, start, length);
    const data = await input.slice(start, start + length).arrayBuffer();
    signal?.throwIfAborted();
    return new Uint8Array(data);
  };
  const prefix = await read(0, 4);
  const first = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength).getUint32(0, true);
  if (first !== ZIP_LOCAL_SIGNATURE && first !== ZIP_END_SIGNATURE) return { signatureValid: false };

  const tailStart = Math.max(0, size - ZIP_TAIL_BYTES);
  const bytes = await read(tailStart, size - tailStart);
  const tail = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEndOfCentralDirectory(tail);
  if (end < 0) return { signatureValid: true };
  const count = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (
    tail.getUint32(end + 4, true) !== 0 ||
    tail.getUint16(end + 8, true) !== count ||
    count === 0xffff ||
    length === ZIP64_SENTINEL ||
    start === ZIP64_SENTINEL ||
    length > maxPackageMetadataBytes ||
    start + length !== tailStart + end
  ) return { signatureValid: true };
  const central = start >= tailStart
    ? bytes.subarray(start - tailStart, end)
    : await read(start, length);
  signal?.throwIfAborted();
  return collectCentralDirectoryEntries(central, count, start);
};

/** Read UTF-8 ZIP names in directory order, without fetching a URL or decompressing files.
 * Returns undefined when a safe, complete listing is unavailable. Treat all names as untrusted.
 */
export async function listFileViewerZipEntries(
  input: FileViewerPrecheckInput,
  { signal, maxPackageMetadataBytes = DEFAULT_MAX_PACKAGE_METADATA_BYTES }: {
    signal?: AbortSignal;
    maxPackageMetadataBytes?: number;
  } = {}
): Promise<readonly string[] | undefined> {
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(maxPackageMetadataBytes) || maxPackageMetadataBytes < 0) return undefined;
  const zip = await inspectZip(toSource(input, {}), maxPackageMetadataBytes, signal);
  signal?.throwIfAborted();
  return zip?.encrypted ? undefined : zip?.entries;
}

const readPrefix = async (source: FileViewerSource, byteLength = 1024) => {
  if (source.buffer) {
    return new Uint8Array(source.buffer, 0, Math.min(source.buffer.byteLength, byteLength));
  }
  if (source.file) {
    return new Uint8Array(await source.file.slice(0, byteLength).arrayBuffer());
  }
  return null;
};

const inspectStructuredContent = async (
  source: FileViewerSource,
  extension: string,
  maxPackageMetadataBytes: number
): Promise<ContentInspection> => {
  const size = source.buffer?.byteLength ?? source.file?.size;
  if (size === 0 && (ZIP_EXTENSIONS.has(extension) || OLE_EXTENSIONS.has(extension) || extension === 'pdf')) {
    return { inspected: true, valid: false, reason: 'empty-structured-file' };
  }

  if (ZIP_EXTENSIONS.has(extension)) {
    const zip = await inspectZip(source, maxPackageMetadataBytes);
    if (!zip) {
      return { inspected: false, valid: null, reason: 'content-not-inspected' };
    }
    if (!zip.signatureValid) {
      return { inspected: true, valid: false, reason: 'signature-mismatch' };
    }
    const required = OPEN_XML_REQUIRED_PARTS[extension];
    if (!zip.entries) {
      return { inspected: true, valid: null, reason: 'content-inconclusive' };
    }
    if (!required) return { inspected: true, valid: true, reason: 'content-valid' };
    const names = new Set(zip.entries.map(entry => entry.replace(/^\/+/, '').toLowerCase()));
    const missingParts = required.filter(part => !names.has(part));
    if (missingParts.length) {
      return { inspected: true, valid: false, reason: 'missing-package-part', missingParts };
    }
    return { inspected: true, valid: true, reason: 'content-valid' };
  }

  const prefix = await readPrefix(source);
  if (!prefix) {
    return { inspected: false, valid: null, reason: 'content-not-inspected' };
  }
  if (OLE_EXTENSIONS.has(extension)) {
    return startsWithBytes(prefix, OLE_SIGNATURE)
      ? { inspected: true, valid: true, reason: 'content-valid' }
      : { inspected: true, valid: false, reason: 'signature-mismatch' };
  }
  if (extension === 'pdf') {
    const header = TEXT_DECODER.decode(prefix);
    return /%PDF-\d\.\d/.test(header)
      ? { inspected: true, valid: true, reason: 'content-valid' }
      : { inspected: true, valid: false, reason: 'signature-mismatch' };
  }
  if (extension === 'rtf') {
    const header = TEXT_DECODER.decode(prefix);
    return /^\s*\{\\rtf\d/.test(header)
      ? { inspected: true, valid: true, reason: 'content-valid' }
      : { inspected: true, valid: false, reason: 'signature-mismatch' };
  }
  return { inspected: false, valid: null, reason: 'content-not-inspected' };
};

/**
 * Performs a cheap, renderer-free capability and structure check.
 *
 * This intentionally does not promise rendering fidelity. A `ready` result
 * means the extension is available and any known container/signature checks
 * passed; the real renderer remains the final authority for malformed content.
 */
export const precheckFileViewerSource = async (
  input: FileViewerPrecheckInput,
  options: FileViewerPrecheckOptions = {}
): Promise<FileViewerPrecheckResult> => {
  const source = toSource(input, options);
  const normalized = normalizeSource(source);
  const extension = normalizeFileExtension(
    options.type || normalized.extension || getExtension(options.filename || normalized.filename)
  );
  const filename = normalizeFilename(options.filename || normalized.filename);
  const supportedExtensions = new Set(
    Array.from(options.supportedExtensions || DEFAULT_SUPPORTED_EXTENSIONS, normalizeFileExtension)
  );
  const supported = supportedExtensions.has(extension);
  const rendererId = DEFAULT_RENDERER_DEFINITIONS.find(
    definition => definition.extensions.some(candidate => normalizeFileExtension(candidate) === extension)
  )?.id || null;

  if (!supported) {
    return {
      filename,
      extension,
      rendererId,
      supported: false,
      inspected: false,
      valid: null,
      previewable: false,
      status: 'unsupported',
      reason: 'unsupported-extension',
      missingParts: [],
    };
  }

  const inspection = await inspectStructuredContent(
    source,
    extension,
    Math.max(64 * 1024, options.maxPackageMetadataBytes || DEFAULT_MAX_PACKAGE_METADATA_BYTES)
  );
  const valid = inspection.valid;
  return {
    filename,
    extension,
    rendererId,
    supported: true,
    inspected: inspection.inspected,
    valid,
    previewable: valid !== false,
    status: valid === false ? 'invalid' : 'ready',
    reason: inspection.reason,
    missingParts: inspection.missingParts || [],
  };
};
