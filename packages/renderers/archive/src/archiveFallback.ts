import {
  getArchiveEntryExtension,
  isArchiveSystemMetadataPath,
  isPreviewableArchiveEntry,
  type ArchiveEntryView,
} from './archiveShared.js';
import { resolveArchiveLimits, type ArchiveLimits } from './archiveLimits.js';

const ZIP_LIKE_EXTENSIONS = new Set(['zip', 'zipx', 'jar', 'war', 'ear', 'apk', 'cbz']);
const TAR_LIKE_EXTENSIONS = new Set(['tar', 'tgz', 'gz', 'gzip']);
const TAR_BLOCK_SIZE = 512;
const ZIP_CENTRAL_FILE_HEADER = 0x02014b50;
const ZIP_LOCAL_FILE_HEADER = 0x04034b50;
const ZIP_GENERAL_PURPOSE_ENCRYPTED_FLAG = 0x0001;
const ZIP_GENERAL_PURPOSE_UTF8_FLAG = 0x0800;

const UTF8_DECODER = new TextDecoder('utf-8');
const UTF8_FATAL_DECODER = new TextDecoder('utf-8', { fatal: true });
// A GBK filename may contain only circled numbers, CJK punctuation or fullwidth
// forms. Han-only detection corrupts those valid names and skips the ZIP fallback.
// Keep a bounded script/symbol heuristic: arbitrary legacy bytes remain ambiguous.
const GBK_FILENAME_TEXT_PATTERN = /[\u2460-\u24ff\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff01-\uff60]/;

type DecompressionFormat = ConstructorParameters<typeof DecompressionStream>[0];

type FallbackEntrySource = {
  path: string;
  size: number;
  lastModified?: number;
  load: () => Promise<ArrayBuffer>;
};

type JSZipStreamHelper = {
  on(event: 'data', callback: (chunk: Uint8Array) => void): JSZipStreamHelper;
  on(event: 'error', callback: (error: Error) => void): JSZipStreamHelper;
  on(event: 'end', callback: () => void): JSZipStreamHelper;
  pause(): JSZipStreamHelper;
  resume(): JSZipStreamHelper;
};

type JSZipFileLike = {
  dir?: boolean;
  date?: Date;
  internalStream?(type: 'uint8array'): JSZipStreamHelper;
};

type JSZipLike = {
  loadAsync(data: ArrayBuffer, options?: {
    decodeFileName?: (bytes: Uint8Array | number[]) => string;
  }): Promise<{
    forEach(callback: (relativePath: string, file: JSZipFileLike) => void): void;
  }>;
};

const isJSZipLike = (value: unknown): value is JSZipLike => {
  return !!value &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { loadAsync?: unknown }).loadAsync === 'function';
};

const createTextDecoder = (label: string) => {
  try {
    return new TextDecoder(label, { fatal: true });
  } catch {
    return null;
  }
};

const GBK_DECODER = createTextDecoder('gbk') || createTextDecoder('gb18030');

const decodeUtf8Strict = (bytes: Uint8Array) => {
  try {
    return UTF8_FATAL_DECODER.decode(bytes);
  } catch {
    return null;
  }
};

const decodeGbk = (bytes: Uint8Array) => {
  try {
    return GBK_DECODER?.decode(bytes) || null;
  } catch {
    return null;
  }
};

export const decodeZipFilename = (bytes: Uint8Array | number[]) => {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const utf8 = decodeUtf8Strict(data);
  if (utf8 !== null) {
    return utf8;
  }

  const gbk = decodeGbk(data);
  if (gbk && GBK_FILENAME_TEXT_PATTERN.test(gbk)) {
    return gbk;
  }

  return UTF8_DECODER.decode(data);
};

// Vite can expose the CJS constructor as a function-shaped default export.
export const resolveJSZip = (module: unknown): JSZipLike => {
  const record = module as Record<string, unknown> | undefined;
  const defaultRecord = record?.default as Record<string, unknown> | undefined;
  const candidates = [
    record?.default,
    defaultRecord?.default,
    record?.JSZip,
    module,
  ];
  const JSZip = candidates.find(isJSZipLike);

  if (!JSZip) {
    throw new Error('JSZip module does not expose loadAsync.');
  }
  return JSZip;
};

const toArrayBuffer = (bytes: Uint8Array) => {
  const output = new Uint8Array(bytes.byteLength);
  output.set(bytes);
  return output.buffer;
};

const expandedSizeError = (limit: number) => {
  return new RangeError(`Archive expanded data exceeds the configured limit of ${limit} bytes.`);
};

const decompressBytes = async (bytes: Uint8Array, format: DecompressionFormat, maxBytes: number) => {
  if (typeof DecompressionStream === 'undefined') {
    return null;
  }

  const stream = new Blob([toArrayBuffer(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      // Check before retaining a decoded chunk, including a chunk that crosses
      // the budget after earlier chunks were accepted.
      if (value.byteLength > maxBytes - size) {
        throw expandedSizeError(maxBytes);
      }
      size += value.byteLength;
      if (value.byteLength) {
        chunks.push(value);
      }
    }
    const output = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output;
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
};

const normalizeArchivePath = (path: string) => {
  return path.replace(/^\/+/, '').replace(/\\/g, '/');
};

const getPathName = (path: string) => {
  const parts = normalizeArchivePath(path).split('/');
  return parts[parts.length - 1] || path;
};

const getPathDepth = (path: string) => {
  return Math.max(0, normalizeArchivePath(path).split('/').length - 1);
};

const createEntryView = (source: FallbackEntrySource): ArchiveEntryView => {
  const path = normalizeArchivePath(source.path);
  const name = getPathName(path);

  return {
    id: path,
    path,
    name,
    extension: getArchiveEntryExtension(name),
    size: source.size,
    lastModified: source.lastModified,
    depth: getPathDepth(path),
    previewable: isPreviewableArchiveEntry(name),
    compressedFile: {
      name,
      size: source.size,
      lastModified: source.lastModified,
      async extract() {
        const buffer = await source.load();
        return new File([buffer], name, {
          type: 'application/octet-stream',
          lastModified: source.lastModified || Date.now(),
        });
      },
    },
  };
};

const parseOctal = (bytes: Uint8Array, start: number, length: number) => {
  const text = new TextDecoder('ascii')
    .decode(bytes.slice(start, start + length))
    .replace(/\0.*$/, '')
    .trim();

  // Number.parseInt accepts a leading sign. A negative size made
  // parseTarEntries step back onto the same header forever, so anything that
  // is not a positive number reads as an empty member.
  const value = text ? Number.parseInt(text, 8) : 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
};

const readTarName = (bytes: Uint8Array, offset: number) => {
  const decoder = new TextDecoder('utf-8');
  const name = decoder.decode(bytes.slice(offset, offset + 100)).replace(/\0.*$/, '');
  const prefix = decoder.decode(bytes.slice(offset + 345, offset + 500)).replace(/\0.*$/, '');
  return normalizeArchivePath(prefix ? `${prefix}/${name}` : name);
};

const parseTarEntries = (bytes: Uint8Array) => {
  const entries: ArchiveEntryView[] = [];
  let offset = 0;

  while (offset + TAR_BLOCK_SIZE <= bytes.length) {
    const header = bytes.slice(offset, offset + TAR_BLOCK_SIZE);
    if (header.every(value => value === 0)) {
      break;
    }

    const path = readTarName(bytes, offset);
    const size = parseOctal(bytes, offset + 124, 12);
    const typeFlag = String.fromCharCode(bytes[offset + 156] || 0);
    const dataOffset = offset + TAR_BLOCK_SIZE;
    if (size > bytes.length - dataOffset) {
      throw new RangeError('Incomplete TAR member data.');
    }
    const nextOffset = dataOffset + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;

    // PAX extended/global headers describe entries; they are not user files.
    if (path && typeFlag !== '5' && typeFlag !== 'x' && typeFlag !== 'g' && !isArchiveSystemMetadataPath(path)) {
      const fileBytes = bytes.slice(dataOffset, dataOffset + size);
      entries.push(createEntryView({
        path,
        size,
        load: async () => toArrayBuffer(fileBytes),
      }));
    }

    offset = nextOffset;
  }

  return entries;
};

const getArchiveExtension = (filename: string) => {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
    return 'tgz';
  }
  return getArchiveEntryExtension(filename);
};

const readUint16 = (view: DataView, offset: number) => {
  return offset + 2 <= view.byteLength ? view.getUint16(offset, true) : 0;
};

const readUint32 = (view: DataView, offset: number) => {
  return offset + 4 <= view.byteLength ? view.getUint32(offset, true) : 0;
};

const hasEncryptedZipEntries = (data: ArrayBuffer) => {
  const view = new DataView(data);

  for (let offset = 0; offset + 12 <= view.byteLength; offset += 1) {
    const signature = readUint32(view, offset);
    if (signature !== ZIP_CENTRAL_FILE_HEADER && signature !== ZIP_LOCAL_FILE_HEADER) {
      continue;
    }

    const flagOffset = signature === ZIP_CENTRAL_FILE_HEADER
      ? offset + 8
      : offset + 6;
    if ((readUint16(view, flagOffset) & ZIP_GENERAL_PURPOSE_ENCRYPTED_FLAG) !== 0) {
      return true;
    }
  }

  return false;
};

export const hasLikelyGbkZipFilenames = (data: ArrayBuffer, filename: string) => {
  const extension = getArchiveExtension(filename);
  if (!ZIP_LIKE_EXTENSIONS.has(extension)) {
    return false;
  }

  const view = new DataView(data);
  for (let offset = 0; offset + 46 <= view.byteLength; offset += 1) {
    if (readUint32(view, offset) !== ZIP_CENTRAL_FILE_HEADER) {
      continue;
    }

    const flag = readUint16(view, offset + 8);
    const nameLength = readUint16(view, offset + 28);
    const extraLength = readUint16(view, offset + 30);
    const commentLength = readUint16(view, offset + 32);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > view.byteLength) {
      return false;
    }

    if ((flag & ZIP_GENERAL_PURPOSE_UTF8_FLAG) === 0) {
      const rawName = new Uint8Array(data, nameStart, nameLength);
      // Valid UTF-8 needs no legacy decoding, even when the producer omitted bit 11.
      const decoded = decodeUtf8Strict(rawName) === null ? decodeGbk(rawName) : null;
      if (decoded && GBK_FILENAME_TEXT_PATTERN.test(decoded)) {
        return true;
      }
    }

    offset = nameEnd + extraLength + commentLength - 1;
  }

  return false;
};

export const isLikelyEncryptedArchive = (data: ArrayBuffer, filename: string) => {
  const extension = getArchiveExtension(filename);
  if (ZIP_LIKE_EXTENSIONS.has(extension)) {
    return hasEncryptedZipEntries(data);
  }
  return false;
};

const getGzipEntryName = (filename: string) => {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.gzip')) {
    return filename.slice(0, -5) || 'archive';
  }
  if (lower.endsWith('.gz')) {
    return filename.slice(0, -3) || 'archive';
  }
  return `${filename || 'archive'}.bin`;
};

const zipMemberSizeError = (path: string, declaredSize: number) => {
  return new RangeError(`ZIP entry "${path}" expands beyond its declared size of ${declaredSize} bytes.`);
};

const isByteCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** @internal Read the member against an operation budget without materializing it first. */
export const readZipMemberWithinLimit = async (
  file: JSZipFileLike,
  path: string,
  declaredSize: number | undefined,
  maxBytes: number
): Promise<ArrayBuffer> => {
  if (!isByteCount(maxBytes)) throw new RangeError('Invalid ZIP entry byte limit.');
  if (declaredSize !== undefined && !isByteCount(declaredSize)) {
    throw new RangeError('Invalid ZIP member size.');
  }
  if (declaredSize !== undefined && declaredSize > maxBytes) throw expandedSizeError(maxBytes);
  if (typeof file.internalStream !== 'function') {
    // JSZip 3.10 supports streaming. An alternate decoder must provide the same
    // contract: a promise for an already-expanded buffer cannot enforce a budget.
    throw new Error('ZIP entry streaming is unavailable.');
  }
  const stream = file.internalStream('uint8array');
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    let settled = false;
    const stop = (reason: Error) => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      try {
        stream.pause();
      } catch {
        // A decoder that fails to pause must not hide the original read error.
      }
      reject(reason);
    };
    stream
      .on('data', chunk => {
        if (settled) return;
        if (declaredSize !== undefined && chunk.byteLength > declaredSize - size) {
          stop(zipMemberSizeError(path, declaredSize));
        } else if (chunk.byteLength > maxBytes - size) {
          stop(expandedSizeError(maxBytes));
        } else if (chunk.byteLength) {
          size += chunk.byteLength;
          chunks.push(chunk);
        }
      })
      .on('error', stop)
      .on('end', () => {
        if (settled) return;
        if (declaredSize !== undefined && size !== declaredSize) {
          stop(new RangeError('Incomplete ZIP member data.'));
          return;
        }
        try {
          const output = new Uint8Array(size);
          let offset = 0;
          for (const chunk of chunks) {
            output.set(chunk, offset);
            offset += chunk.byteLength;
          }
          settled = true;
          resolve(output.buffer);
        } catch (error) {
          stop(error instanceof Error ? error : new Error('ZIP entry could not be read.'));
        }
      })
      .resume();
  });
};

const loadZipEntries = async (data: ArrayBuffer, limits?: ArchiveLimits) => {
  // Public options have already been validated. Direct fallback callers that did not
  // supply a usable ZIP preview limit still get the finite renderer default.
  const configured = limits?.maxEntryPreviewSize;
  const previewBytes = isByteCount(configured) ? configured : resolveArchiveLimits().maxEntryPreviewSize;
  const JSZip = resolveJSZip(await import('jszip'));
  const zip = await JSZip.loadAsync(data, {
    decodeFileName: decodeZipFilename,
  });
  const entries: ArchiveEntryView[] = [];

  zip.forEach((relativePath, file) => {
    if (file.dir) {
      return;
    }

    const metadata = file as typeof file & {
      _data?: {
        uncompressedSize?: number;
      };
    };
    const normalizedPath = normalizeArchivePath(relativePath);
    if (isArchiveSystemMetadataPath(normalizedPath)) {
      return;
    }
    const declaredSize = metadata._data?.uncompressedSize;
    const readWithinLimit = (maxBytes: number) =>
      readZipMemberWithinLimit(file, normalizedPath, declaredSize, maxBytes);
    const entry = createEntryView({
      path: normalizedPath,
      size: isByteCount(declaredSize) ? declaredSize : 0,
      lastModified: file.date?.getTime(),
      load: () => readWithinLimit(previewBytes),
    });
    entry.readWithinLimit = readWithinLimit;
    entries.push(entry);
  });

  return entries;
};

const loadTarEntries = async (
  data: ArrayBuffer,
  filename: string,
  extension: string,
  options?: ArchiveLimits
) => {
  const { maxArchiveSize, maxEntryPreviewSize } = resolveArchiveLimits(options);
  const isSingleGzipEntry = extension === 'gz' || extension === 'gzip';
  const maxExpandedSize = isSingleGzipEntry
    ? Math.min(maxArchiveSize, maxEntryPreviewSize)
    : maxArchiveSize;
  const source = new Uint8Array(data);
  if (extension === 'tar' && source.byteLength > maxExpandedSize) {
    throw expandedSizeError(maxExpandedSize);
  }
  const bytes = extension === 'tar'
    ? source
    : await decompressBytes(source, 'gzip', maxExpandedSize);

  if (!bytes) {
    return null;
  }

  if (isSingleGzipEntry) {
    const name = getGzipEntryName(filename);
    return [createEntryView({
      path: name,
      size: bytes.byteLength,
      load: async () => toArrayBuffer(bytes),
    })];
  }

  return parseTarEntries(bytes);
};

/**
 * Worker fallback for constrained browsers, temporary local servers, and
 * mobile WebViews. The main libarchive path still covers broader formats;
 * this covers common ZIP/TAR/GZIP archives without an extra static Worker.
 */
export const loadArchiveEntriesWithoutWorker = async (
  data: ArrayBuffer,
  filename: string,
  limits?: ArchiveLimits
) => {
  const extension = getArchiveExtension(filename);

  if (ZIP_LIKE_EXTENSIONS.has(extension)) {
    if (isLikelyEncryptedArchive(data, filename)) {
      return null;
    }
    return loadZipEntries(data, limits);
  }

  if (TAR_LIKE_EXTENSIONS.has(extension)) {
    return loadTarEntries(data, filename, extension, limits);
  }

  return null;
};
