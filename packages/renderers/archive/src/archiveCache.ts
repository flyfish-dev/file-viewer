const DB_NAME = 'flyfish-file-viewer-cache';
const STORE_NAME = 'archiveEntries';
const DB_VERSION = 1;
const MAX_CACHE_ENTRY_BYTES = 24 * 1024 * 1024;
const MAX_CACHE_TOTAL_BYTES = 96 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 256;

// The former string keys only contained filenames, sizes and dates. They
// cannot match this compound key, even when a new revision reuses all three.
type ArchiveCacheKey = [size: number, sha256: ArrayBuffer, path: string];

interface CachedArchiveEntry {
  key: ArchiveCacheKey;
  updatedAt: number;
  buffer: ArrayBuffer;
}

const digestArchive = async (archive: Blob) => {
  try {
    // Hash the immutable File actually opened by the decoder. A host may
    // refill or detach its original buffer after the directory loads.
    if (archive.size <= MAX_CACHE_ENTRY_BYTES) {
      return await globalThis.crypto?.subtle?.digest('SHA-256', await archive.arrayBuffer());
    }
  } catch {
    // Unavailable in some embedded webviews. Extraction works without it.
  }
};

export const createArchiveCacheKeys = (archive: Blob) => {
  let digest: ReturnType<typeof digestArchive> | undefined;
  return async ({ path, size }: { path: string; size: number }): Promise<ArchiveCacheKey | undefined> => {
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_CACHE_ENTRY_BYTES) return;
    const fingerprint = await (digest ??= digestArchive(archive));
    if (fingerprint) return [size, fingerprint, path];
  };
};

let dbPromise: Promise<IDBDatabase> | null = null;

export const canUseArchiveCache = () => {
  try {
    return !!globalThis.indexedDB && !!globalThis.crypto?.subtle;
  } catch {
    return false;
  }
};

const openCacheDb = () => {
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('updatedAt', 'updatedAt');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Archive cache blocked'));
  });
  return dbPromise;
};

export const readArchiveCache = async (key: ArchiveCacheKey): Promise<ArrayBuffer | undefined> => {
  try {
    const db = await openCacheDb();
    const cached = await new Promise<CachedArchiveEntry | undefined>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
    if (cached?.buffer instanceof ArrayBuffer && cached.buffer.byteLength === key[0]) return cached.buffer;
  } catch {
    // A cache failure must never prevent a fresh extraction.
  }
};

export const writeArchiveCache = async (key: ArchiveCacheKey, buffer: ArrayBuffer) => {
  if (buffer.byteLength !== key[0] || buffer.byteLength > MAX_CACHE_ENTRY_BYTES) return;
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      // Read only primary keys, in one request. A value cursor used to copy
      // up to 96 MiB per write. Bound tiny files as well as their byte total.
      const keys = store.index('updatedAt').getAllKeys();
      keys.onsuccess = () => {
        let total = key[0];
        let count = 1;
        for (const old of keys.result.reverse()) {
          // A rewrite replaces the existing record, even on a timestamp tie.
          if (indexedDB.cmp(old, key) === 0) continue;
          const size = Array.isArray(old) ? old[0] : undefined;
          if (typeof size === 'number' && size > 0 && count < MAX_CACHE_ENTRIES &&
              total + size <= MAX_CACHE_TOTAL_BYTES) {
            total += size;
            count++;
          } else {
            store.delete(old);
          }
        }
      };
      store.put({ key, updatedAt: Date.now(), buffer } satisfies CachedArchiveEntry);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } catch {
    // Quota, private-mode, or browser policy errors disable cache writes.
  }
};
