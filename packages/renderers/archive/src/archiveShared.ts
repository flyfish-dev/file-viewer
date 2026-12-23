import {
  ARCHIVE_EXTENSIONS,
  DEFAULT_SUPPORTED_EXTENSIONS,
  getExtension,
  PCB_LAYER_EXTENSIONS,
} from '@file-viewer/core';
import type {
  FileRenderContext,
  FileViewerArchiveEntryActionContext,
  FileViewerArchiveOptions,
  FileViewerOptions,
} from '@file-viewer/core';

export const ARCHIVE_PREVIEWABLE_EXTENSIONS = DEFAULT_SUPPORTED_EXTENSIONS as readonly string[];

export interface ArchiveEntryView {
  id: string;
  path: string;
  name: string;
  extension: string;
  size: number;
  lastModified?: number;
  depth: number;
  previewable: boolean;
  /** Optional streaming reader for formats that can enforce a byte limit during extraction. */
  readWithinLimit?: (maxBytes: number) => Promise<ArrayBuffer>;
  compressedFile: {
    name: string;
    size: number;
    lastModified?: number;
    extract(): Promise<File>;
  };
}

export const getArchiveEntryExtension = (name: string) => {
  // Entry paths are literal filenames, not URLs. A dot in a directory or
  // a #, ? or percent escape in the basename must not change its suffix.
  return getExtension(name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1));
};

const ARCHIVE_SYSTEM_METADATA_FILENAMES = new Set([
  '.ds_store',
  'desktop.ini',
  'thumbs.db',
]);

export const isArchiveSystemMetadataPath = (path: string) => {
  const normalized = path.replace(/^\/+/, '').replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  const filename = parts[parts.length - 1]?.toLowerCase() || '';

  return parts.some(part => part === '__MACOSX' || part.startsWith('._')) ||
    ARCHIVE_SYSTEM_METADATA_FILENAMES.has(filename);
};

export const isArchiveExtension = (extension: string) => (
  (ARCHIVE_EXTENSIONS as readonly string[]).includes(extension.toLowerCase())
);

export const isPreviewableArchiveEntry = (name: string) => {
  const extension = getArchiveEntryExtension(name);
  return ARCHIVE_PREVIEWABLE_EXTENSIONS.includes(extension);
};

const boardDirectory = (entry: ArchiveEntryView) => {
  const path = entry.path.replace(/\\/g, '/');
  if (/^(?:\/|[a-z]:)|(?:^|\/)\.{1,2}(?:\/|$)/i.test(path)) return undefined;
  return path.slice(0, path.lastIndexOf('/') + 1);
};

/** Do not inflate a board or disclose other archive members on a single-layer click. */
export const getBoardCompanions = (
  entries: readonly ArchiveEntryView[],
  selected: ArchiveEntryView,
  limit: number,
  read: (entry: ArchiveEntryView) => Promise<ArrayBuffer>,
  isCurrent: () => boolean
): FileRenderContext['relatedFiles'] => {
  if (!PCB_LAYER_EXTENSIONS.includes(selected.extension)) return;
  const folder = boardDirectory(selected);
  if (folder === undefined) return;
  const siblings = entries.filter(entry =>
    entry.id !== selected.id && PCB_LAYER_EXTENSIONS.includes(entry.extension)
    && boardDirectory(entry) === folder
  );
  if (!siblings.length || siblings.length > 63) return;
  let available = limit - selected.size;
  for (const entry of siblings) {
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > available) return;
    available -= entry.size;
  }
  return siblings.map(entry => ({
    name: entry.name,
    size: entry.size,
    async arrayBuffer() {
      if (!isCurrent()) throw new DOMException('Preview ended', 'AbortError');
      const buffer = await read(entry);
      if (!isCurrent()) throw new DOMException('Preview ended', 'AbortError');
      if (buffer.byteLength > entry.size) throw new RangeError('Layer exceeds its declared size');
      return buffer;
    },
  }));
};

export const formatArchiveBytes = (value: number) => {
  if (!Number.isFinite(value) || value < 0) {
    return '-';
  }
  if (value < 1024) {
    return `${value} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let next = value / 1024;
  for (const unit of units) {
    if (next < 1024 || unit === units[units.length - 1]) {
      return `${next.toFixed(next < 10 ? 1 : 0)} ${unit}`;
    }
    next /= 1024;
  }
  return `${value} B`;
};

const isCompressedFile = (value: unknown): value is ArchiveEntryView['compressedFile'] => {
  return typeof value === 'object' &&
    value !== null &&
    'extract' in value &&
    typeof value.extract === 'function';
};

export const flattenArchiveObject = (input: Record<string, unknown>, prefix = ''): ArchiveEntryView[] => {
  const entries: ArchiveEntryView[] = [];

  Object.entries(input).forEach(([key, value]) => {
    const path = prefix ? `${prefix}/${key}` : key;
    if (isArchiveSystemMetadataPath(path)) {
      return;
    }
    if (isCompressedFile(value)) {
      const name = value.name || key;
      const extension = getArchiveEntryExtension(name);
      entries.push({
        id: path,
        path,
        name,
        extension,
        size: value.size || 0,
        lastModified: value.lastModified,
        depth: path.split('/').length - 1,
        previewable: isPreviewableArchiveEntry(name),
        compressedFile: value,
      });
      return;
    }
    if (value && typeof value === 'object') {
      entries.push(...flattenArchiveObject(value as Record<string, unknown>, path));
    }
  });

  return entries;
};

export const createArchiveEntryActionContext = (
  entry: ArchiveEntryView
): FileViewerArchiveEntryActionContext => ({
  path: entry.path,
  name: entry.name,
  extension: entry.extension,
  size: entry.size,
  lastModified: entry.lastModified,
  depth: entry.depth,
  previewable: entry.previewable,
});

export const isArchiveEntryDownloadAllowed = (
  entry: ArchiveEntryView,
  archiveOptions: FileViewerArchiveOptions | undefined
) => {
  const policy = archiveOptions?.entryActions?.download;
  if (policy === undefined) {
    return true;
  }
  if (typeof policy === 'boolean') {
    return policy;
  }
  try {
    return policy(createArchiveEntryActionContext(entry)) !== false;
  } catch {
    return false;
  }
};

const buildNestedOptions = (
  context: FileRenderContext | undefined,
  archiveOptions: FileViewerArchiveOptions | undefined
): FileViewerOptions => {
  const options = { ...context?.options, archive: archiveOptions };
  // These are internally inherited options, not an external explicit override.
  if (context?.i18n) {
    delete options.locale;
    delete options.messages;
    delete options.i18n;
  }
  return options;
};

export const buildArchiveNestedRenderContext = (
  context: FileRenderContext | undefined,
  entry: Pick<ArchiveEntryView, 'name'>,
  archiveOptions: FileViewerArchiveOptions | undefined
): FileRenderContext => ({
  ...context,
  filename: entry.name,
  // Archive children are rendered from the extracted bytes. Never inherit
  // the parent archive URL, otherwise streaming renderers such as PDF.js
  // would try to parse the .zip/.rar source as the nested file.
  url: undefined,
  streamUrl: undefined,
  sourceFile: undefined,
  relatedFiles: undefined,
  options: buildNestedOptions(context, archiveOptions),
});
