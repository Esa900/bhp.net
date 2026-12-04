/**
 * High-capacity IndexedDB storage for large PDF documents and attachments.
 * Bypasses the 5MB browser localStorage limit so multi-megabyte PDFs
 * (such as 11-page IRCC work permit dossiers) persist reliably on mobile & desktop.
 */

const DB_NAME = 'bhp_documents_storage_v1';
const DB_VERSION = 1;
const STORE_NAME = 'documents_store';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported in this environment'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function setLargeItem<T>(key: string, value: T): Promise<boolean> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`IndexedDB setItem error for key "${key}":`, err);
    return false;
  }
}

export async function getLargeItem<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve(req.result !== undefined ? (req.result as T) : fallback);
      };
      req.onerror = () => resolve(fallback);
    });
  } catch (err) {
    console.warn(`IndexedDB getItem error for key "${key}":`, err);
    return fallback;
  }
}

const IDB_PDF_PREFIX = 'idb://pdf/';
const idbBytesMemoryCache = new Map<string, Uint8Array>();
const idbBlobUrlMemoryCache = new Map<string, string>();
const idbMimeMemoryCache = new Map<string, string>();

interface StoredIdbBinaryRecord {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  docType: 'pdf' | 'image' | 'other';
  createdAt: number;
}

export function isIdbPdfUrl(url?: string): boolean {
  return Boolean(url && url.startsWith(IDB_PDF_PREFIX));
}

export function extractIdbPdfId(url: string): string | null {
  if (!isIdbPdfUrl(url)) return null;
  const id = url.slice(IDB_PDF_PREFIX.length).trim();
  return id || null;
}

export async function saveBinaryFileToIndexedDb(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
  docType: 'pdf' | 'image' | 'other'
): Promise<string> {
  const fileId = `idb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const url = `${IDB_PDF_PREFIX}${fileId}`;
  const resolvedMime =
    mimeType || (docType === 'pdf' ? 'application/pdf' : 'application/octet-stream');

  idbBytesMemoryCache.set(fileId, bytes);
  idbMimeMemoryCache.set(fileId, resolvedMime);

  await setLargeItem<StoredIdbBinaryRecord>(`pdf_blob_${fileId}`, {
    bytes,
    fileName,
    mimeType: resolvedMime,
    docType,
    createdAt: Date.now(),
  });

  return url;
}

export async function resolveIdbPdfBytes(url: string): Promise<Uint8Array | null> {
  const fileId = extractIdbPdfId(url);
  if (!fileId) return null;

  const mem = idbBytesMemoryCache.get(fileId);
  if (mem && mem.length > 0) return mem;

  const stored = await getLargeItem<StoredIdbBinaryRecord | null>(`pdf_blob_${fileId}`, null);
  if (!stored || !stored.bytes) return null;

  const bytes =
    stored.bytes instanceof Uint8Array
      ? stored.bytes
      : new Uint8Array(stored.bytes as ArrayLike<number>);

  if (bytes.length > 0) {
    idbBytesMemoryCache.set(fileId, bytes);
    if (stored.mimeType) {
      idbMimeMemoryCache.set(fileId, stored.mimeType);
    }
    return bytes;
  }
  return null;
}

export async function resolveIdbPdfBlobUrl(url: string): Promise<string | null> {
  const fileId = extractIdbPdfId(url);
  if (!fileId) return null;

  const cachedBlob = idbBlobUrlMemoryCache.get(fileId);
  if (cachedBlob) return cachedBlob;

  const bytes = await resolveIdbPdfBytes(url);
  if (!bytes || bytes.length === 0) return null;

  const mimeType = idbMimeMemoryCache.get(fileId) || 'application/pdf';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blobUrl = URL.createObjectURL(new Blob([copy], { type: mimeType }));
  idbBlobUrlMemoryCache.set(fileId, blobUrl);
  return blobUrl;
}

export async function getIdbPdfMeta(
  url: string
): Promise<{ fileName: string; mimeType: string; docType: 'pdf' | 'image' | 'other' } | null> {
  const fileId = extractIdbPdfId(url);
  if (!fileId) return null;

  const stored = await getLargeItem<StoredIdbBinaryRecord | null>(`pdf_blob_${fileId}`, null);
  if (!stored) {
    const cachedMime = idbMimeMemoryCache.get(fileId);
    if (!cachedMime) return null;
    return {
      fileName: `${fileId}.pdf`,
      mimeType: cachedMime,
      docType: cachedMime.startsWith('image/') ? 'image' : 'pdf',
    };
  }

  return {
    fileName: stored.fileName || `${fileId}.pdf`,
    mimeType: stored.mimeType || 'application/pdf',
    docType: stored.docType || 'pdf',
  };
}

export async function restoreIdbPdfWithId(
  url: string,
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
  docType: 'pdf' | 'image' | 'other'
): Promise<boolean> {
  const fileId = extractIdbPdfId(url);
  if (!fileId || !bytes || bytes.length === 0) return false;

  const resolvedMime =
    mimeType || (docType === 'pdf' ? 'application/pdf' : 'application/octet-stream');
  idbBytesMemoryCache.set(fileId, bytes);
  idbMimeMemoryCache.set(fileId, resolvedMime);

  return await setLargeItem<StoredIdbBinaryRecord>(`pdf_blob_${fileId}`, {
    bytes,
    fileName,
    mimeType: resolvedMime,
    docType,
    createdAt: Date.now(),
  });
}


