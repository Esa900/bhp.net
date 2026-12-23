import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, ensureAdminLockClaimed, storage } from '../firebase';
import { getAdminHeaders } from './authStorage';

export interface UploadedFileResult {
  fileUrl: string;
  fileName: string;
  type: 'pdf' | 'image' | 'other';
  sizeStr: string;
  storagePath: string;
}

export class UploadAuthRequiredError extends Error {
  code = 'AUTH_REQUIRED';
  constructor(message?: string) {
    super(
      message ||
        'ফাইল সংরক্ষণের সেশন সক্রিয় নয়। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় চেষ্টা করুন।'
    );
    this.name = 'UploadAuthRequiredError';
  }
}

export function isCloudUploadSessionReady(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB limit
const FIRESTORE_INLINE_IMAGE_MAX_CHARS = 180_000;
const BLOB_CHUNK_CHAR_SIZE = 430_000; // Safely below 450,000 rule limit & 1MB doc limit
const MAX_BLOB_CHUNKS = 60;
const DOCUMENT_BLOBS_COLLECTION = 'document_blobs';
let storageUnavailableForSession = false;

// Avoid 10-minute Firebase Storage retry hangs when Storage bucket/CORS is unconfigured
try {
  storage.maxUploadRetryTime = 4000;
  storage.maxOperationRetryTime = 4000;
} catch {
  // Ignore if SDK marks read-only in some environments
}

const resolvedBlobBytesCache = new Map<
  string,
  { bytes: Uint8Array; contentType: string; fileName: string }
>();
const resolvedObjectUrlCache = new Map<string, string>();

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
}

export function inferDocumentType(fileName: string, mimeType = ''): 'pdf' | 'image' | 'other' {
  const lowerName = (fileName || '').toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerName.endsWith('.pdf') || lowerMime.includes('pdf')) {
    return 'pdf';
  }
  if (lowerMime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/.test(lowerName)) {
    return 'image';
  }
  return 'other';
}

export async function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return await file.arrayBuffer();
  }
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file bytes'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('File read error'));
    reader.onabort = () => reject(new Error('File read aborted'));
    reader.readAsArrayBuffer(file);
  });
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('Empty data URL from file'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file as data URL'));
    reader.onabort = () => reject(new Error('File read aborted'));
    reader.readAsDataURL(file);
  });
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/[\s\r\n]+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; mimeType: string } {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid file data URI');
  }
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/^data:([^;]+);/i);
  const mimeType = mimeMatch?.[1] || 'application/pdf';
  const base64 = dataUrl.slice(commaIdx + 1);
  return { bytes: base64ToUint8Array(base64), mimeType };
}

/**
 * Compresses an image data URL via HTML5 Canvas so it previews instantly and stays compact
 * enough to store directly in Firestore (< 180 KB) across all devices.
 */
export async function compressDataUrlImage(
  dataUrl: string,
  maxDimension = 720,
  quality = 0.84
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  if (dataUrl.startsWith('data:image/svg') || typeof document === 'undefined') {
    return dataUrl;
  }

  const renderAttempt = (src: string, maxDim: number, q: number): Promise<string> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const origW = img.naturalWidth || img.width || maxDim;
          const origH = img.naturalHeight || img.height || maxDim;
          const ratio = Math.min(1, maxDim / Math.max(origW, origH));
          const targetW = Math.max(1, Math.round(origW * ratio));
          const targetH = Math.max(1, Math.round(origH * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(src);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          resolve(canvas.toDataURL('image/jpeg', q));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Could not decode image'));
      img.src = src;
    });

  try {
    let out = await renderAttempt(dataUrl, maxDimension, quality);
    if (out.length > FIRESTORE_INLINE_IMAGE_MAX_CHARS) {
      out = await renderAttempt(dataUrl, 560, 0.72);
    }
    if (out.length > FIRESTORE_INLINE_IMAGE_MAX_CHARS) {
      out = await renderAttempt(dataUrl, 420, 0.62);
    }
    return out;
  } catch {
    return dataUrl;
  }
}

export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 720,
  quality = 0.84
): Promise<string> {
  const raw = await readFileAsDataUrl(file);
  if (raw.length <= FIRESTORE_INLINE_IMAGE_MAX_CHARS && raw.startsWith('data:image/')) {
    // Still normalize large PNGs or EXIF orientation if needed, otherwise compress cleanly
    return await compressDataUrlImage(raw, maxDimension, quality);
  }
  return await compressDataUrlImage(raw, maxDimension, quality);
}

function sanitizeStorageSegment(input: string, fallback: string): string {
  const cleaned = (input || '')
    .trim()
    .replace(/[/\\]+/g, '_')
    .replace(/^\.+/, '')
    .replace(/[^a-zA-Z0-9._\-() ]+/g, '_')
    .replace(/\s+/g, '_');
  return cleaned || fallback;
}

function buildStorageObjectPath(referenceNo: string | undefined, fileName: string): string {
  const cleanRef = sanitizeStorageSegment(referenceNo || `DOC_${Date.now()}`, `DOC_${Date.now()}`);
  const cleanName = sanitizeStorageSegment(fileName || 'document.pdf', 'document.pdf');
  return `documents/${cleanRef}_${cleanName}`;
}

async function tryUploadBytesToExpressServer(
  bytes: Uint8Array,
  fileName: string,
  docType: 'pdf' | 'image' | 'other'
): Promise<{ fileUrl: string; fileName: string; type: 'pdf' | 'image' | 'other' } | null> {
  try {
    const safeName = fileName || (docType === 'pdf' ? 'document.pdf' : 'image.jpg');
    const url = `/api/upload-raw?fileName=${encodeURIComponent(safeName)}&type=${encodeURIComponent(docType)}`;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...getAdminHeaders(),
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(safeName),
      },
      body: blob,
    });

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) {
      return null;
    }

    const payload = await res.json().catch(() => null);
    if (!payload?.fileUrl) {
      return null;
    }

    return {
      fileUrl: payload.fileUrl,
      fileName: payload.fileName || safeName,
      type: payload.type || docType,
    };
  } catch {
    return null;
  }
}

async function tryUploadToFirebaseStorage(
  bytes: Uint8Array,
  fileName: string,
  contentType: string,
  referenceNo?: string
): Promise<string | null> {
  if (!auth.currentUser?.emailVerified || storageUnavailableForSession) {
    return null;
  }
  try {
    const storagePath = buildStorageObjectPath(referenceNo, fileName);
    const storageRef = ref(storage, storagePath);
    const uploadPromise = (async () => {
      await uploadBytes(storageRef, bytes, { contentType });
      return await getDownloadURL(storageRef);
    })();
    let timedOut = false;
    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => {
        timedOut = true;
        resolve(null);
      }, 4000)
    );
    const result = await Promise.race([uploadPromise, timeoutPromise]);
    if (timedOut || !result) {
      storageUnavailableForSession = true;
      return null;
    }
    return result;
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code !== 'storage/unauthenticated' && code !== 'storage/canceled') {
      storageUnavailableForSession = true;
    }
    return null;
  }
}

async function uploadToFirestoreBlob(
  bytes: Uint8Array,
  fileName: string,
  contentType: string,
  referenceNo?: string
): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new UploadAuthRequiredError();
  }

  const claimed = await ensureAdminLockClaimed(user).catch(() => false);
  if (!claimed) {
    throw new UploadAuthRequiredError(
      `"${user.email || 'unknown'}" অ্যাকাউন্টটি এই মুহূর্তে ক্লাউড অ্যাডমিন লকের মালিক নয় (অন্য একটি Gmail অ্যাকাউন্টে লক আছে)। আগের সেই Gmail দিয়ে সাইন-ইন করে উপরের "Switch Email" বাটন থেকে ইমেইল পরিবর্তন করুন।`
    );
  }

  const base64 = uint8ArrayToBase64(bytes);
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += BLOB_CHUNK_CHAR_SIZE) {
    chunks.push(base64.slice(i, i + BLOB_CHUNK_CHAR_SIZE));
  }

  if (chunks.length === 0) {
    throw new Error('Cannot save empty document file.');
  }
  if (chunks.length > MAX_BLOB_CHUNKS) {
    throw new Error(
      `PDF "${fileName}" (${formatFileSize(bytes.byteLength)}) is too large for Firestore fallback. Please compress PDF under 14 MB or enable Firebase Storage rules.`
    );
  }

  const blobId = `blob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const metaRef = doc(db, DOCUMENT_BLOBS_COLLECTION, blobId);
  const metaPayload = {
    id: blobId,
    fileName: (fileName || 'document.pdf').slice(0, 300),
    contentType: (contentType || 'application/pdf').slice(0, 120),
    chunkCount: chunks.length,
    totalSize: bytes.byteLength,
    referenceNo: (referenceNo || '').slice(0, 128),
    isPublicBlob: true,
    authorUid: user.uid,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(metaRef, metaPayload);
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'permission-denied' || code === 'unauthenticated') {
      await user.getIdToken(true).catch(() => '');
      await setDoc(metaRef, metaPayload);
    } else {
      throw err;
    }
  }

  // Upload chunks in small parallel groups after parent Master Gate exists
  const CONCURRENCY = 4;
  for (let i = 0; i < chunks.length; i += CONCURRENCY) {
    const slice = chunks.slice(i, i + CONCURRENCY);
    await Promise.all(
      slice.map((chunkData, offset) => {
        const chunkIndex = i + offset;
        const chunkRef = doc(db, DOCUMENT_BLOBS_COLLECTION, blobId, 'chunks', `chunk_${chunkIndex}`);
        return setDoc(chunkRef, {
          blobId,
          chunkIndex,
          data: chunkData,
          authorUid: user.uid,
          createdAt: serverTimestamp(),
        });
      })
    );
  }

  // Prime in-memory cache immediately
  resolvedBlobBytesCache.set(blobId, {
    bytes,
    contentType: contentType || 'application/pdf',
    fileName: fileName || 'document.pdf',
  });

  return `firestore-blob://${blobId}`;
}

export function isFirestoreBlobUrl(url?: string): boolean {
  return Boolean(url && url.startsWith('firestore-blob://'));
}

export async function resolveFirestoreBlobToBytes(
  blobUrl: string
): Promise<{ bytes: Uint8Array; contentType: string; fileName: string } | null> {
  if (!isFirestoreBlobUrl(blobUrl)) return null;
  const blobId = blobUrl.replace('firestore-blob://', '').trim();
  if (!blobId) return null;

  const cached = resolvedBlobBytesCache.get(blobId);
  if (cached) return cached;

  try {
    const metaSnap = await getDoc(doc(db, DOCUMENT_BLOBS_COLLECTION, blobId));
    if (!metaSnap.exists()) return null;
    const meta = metaSnap.data();
    const chunkCount = Number(meta.chunkCount || 0);
    if (!Number.isFinite(chunkCount) || chunkCount <= 0 || chunkCount > MAX_BLOB_CHUNKS) {
      return null;
    }

    const chunkSnaps = await Promise.all(
      Array.from({ length: chunkCount }, (_, i) =>
        getDoc(doc(db, DOCUMENT_BLOBS_COLLECTION, blobId, 'chunks', `chunk_${i}`))
      )
    );

    const parts: string[] = [];
    for (const snap of chunkSnaps) {
      if (!snap.exists()) return null;
      const chunkData = snap.data()?.data;
      if (typeof chunkData !== 'string') return null;
      parts.push(chunkData);
    }

    const bytes = base64ToUint8Array(parts.join(''));
    const result = {
      bytes,
      contentType: String(meta.contentType || 'application/pdf'),
      fileName: String(meta.fileName || 'Document.pdf'),
    };
    resolvedBlobBytesCache.set(blobId, result);
    return result;
  } catch (err) {
    console.warn('Could not resolve Firestore PDF blob:', err);
    return null;
  }
}

/**
 * Resolves `firestore-blob://` or `data:` URLs to an openable browser URL (object URL for blobs).
 */
export async function resolveFileUrlForDisplay(url: string): Promise<string> {
  if (!url || url === '#') return '';
  if (isFirestoreBlobUrl(url)) {
    const cachedUrl = resolvedObjectUrlCache.get(url);
    if (cachedUrl) return cachedUrl;
    const resolved = await resolveFirestoreBlobToBytes(url);
    if (!resolved) return '';
    const copy = new Uint8Array(resolved.bytes.byteLength);
    copy.set(resolved.bytes);
    const blob = new Blob([copy.buffer], { type: resolved.contentType || 'application/pdf' });
    const objectUrl = URL.createObjectURL(blob);
    resolvedObjectUrlCache.set(url, objectUrl);
    return objectUrl;
  }
  return url;
}

export async function triggerBrowserFileAction(
  url: string,
  fileName: string,
  mode: 'view' | 'download'
): Promise<void> {
  if (!url || url === '#' || typeof document === 'undefined') return;
  let targetUrl = await resolveFileUrlForDisplay(url);
  if (!targetUrl && url.startsWith('data:')) {
    targetUrl = url;
  }
  if (!targetUrl) return;

  // Convert large data: URLs to object URLs so Chrome opens/downloads reliably without URL-bar block
  if (targetUrl.startsWith('data:')) {
    try {
      const { bytes, mimeType } = dataUrlToUint8Array(targetUrl);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: mimeType });
      targetUrl = URL.createObjectURL(blob);
    } catch {
      // Keep original dataUrl if conversion fails
    }
  }

  const link = document.createElement('a');
  link.href = targetUrl;
  if (mode === 'download') {
    link.download = fileName || 'Document.pdf';
  } else {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function uploadDataUrlDocument(
  fileName: string,
  dataUrl: string,
  explicitType?: 'pdf' | 'image' | 'other',
  referenceNo?: string,
  forceCloudBlob = false
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    return dataUrl;
  }

  const docType = explicitType || inferDocumentType(fileName);

  // For images: keep compact compressed data:image/jpeg;base64,... if Storage isn't available
  // so photos NEVER fail across devices with ephemeral /uploads/... URLs
  if (docType === 'image') {
    // Already compact JPEG data URL: avoid pointless canvas re-encode that mutates unchanged photo fields on every save
    if (
      !forceCloudBlob &&
      dataUrl.startsWith('data:image/jpeg;base64,') &&
      dataUrl.length <= FIRESTORE_INLINE_IMAGE_MAX_CHARS
    ) {
      return dataUrl;
    }

    const compactImage = await compressDataUrlImage(dataUrl);
    const { bytes, mimeType } = dataUrlToUint8Array(compactImage);

    if (auth.currentUser?.emailVerified) {
      const storageUrl = await tryUploadToFirebaseStorage(
        bytes,
        fileName || 'candidate_photo.jpg',
        mimeType,
        referenceNo
      );
      if (storageUrl) return storageUrl;
      if (!forceCloudBlob && compactImage.length <= FIRESTORE_INLINE_IMAGE_MAX_CHARS) {
        return compactImage;
      }
      return await uploadToFirestoreBlob(bytes, fileName || 'image.jpg', mimeType, referenceNo);
    }

    if (!forceCloudBlob && compactImage.length <= FIRESTORE_INLINE_IMAGE_MAX_CHARS) {
      return compactImage;
    }
    const serverRes = await tryUploadBytesToExpressServer(bytes, fileName || 'image.jpg', 'image');
    if (serverRes) return serverRes.fileUrl;
    return compactImage;
  }

  const { bytes, mimeType } = dataUrlToUint8Array(dataUrl);
  const resolvedMime =
    mimeType === 'application/octet-stream' && docType === 'pdf' ? 'application/pdf' : mimeType;

  if (auth.currentUser?.emailVerified) {
    const storageUrl = await tryUploadToFirebaseStorage(
      bytes,
      fileName || 'document.pdf',
      resolvedMime,
      referenceNo
    );
    if (storageUrl) {
      // Optional best-effort Express mirror
      tryUploadBytesToExpressServer(bytes, fileName || 'document.pdf', docType).catch(() => null);
      return storageUrl;
    }
    // Fallback to Firestore chunked blob so cross-device PDF viewing works on Vercel/phones even without Storage CORS
    return await uploadToFirestoreBlob(bytes, fileName || 'document.pdf', resolvedMime, referenceNo);
  }

  const serverResult = await tryUploadBytesToExpressServer(
    bytes,
    fileName || 'document.pdf',
    docType
  );
  if (serverResult) {
    return serverResult.fileUrl;
  }

  throw new UploadAuthRequiredError();
}

export async function uploadBinaryDocument(
  file: File,
  explicitType?: 'pdf' | 'image' | 'other',
  referenceNo?: string
): Promise<UploadedFileResult> {
  if (!file) {
    throw new Error('No file provided.');
  }
  if (file.size === 0) {
    throw new Error(`File "${file.name}" is empty (0 bytes).`);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `File "${file.name}" (${formatFileSize(file.size)}) exceeds the 20 MB upload limit.`
    );
  }

  const docType = explicitType || inferDocumentType(file.name, file.type);
  const sizeStr = formatFileSize(file.size);

  // Images (especially Candidate Photos): compress immediately so preview & cross-device save always work
  if (docType === 'image') {
    const compactDataUrl = await compressImageFileToDataUrl(file);
    const { bytes, mimeType } = dataUrlToUint8Array(compactDataUrl);

    if (auth.currentUser?.emailVerified) {
      const storageUrl = await tryUploadToFirebaseStorage(
        bytes,
        file.name,
        mimeType,
        referenceNo
      );
      if (storageUrl) {
        return {
          fileUrl: storageUrl,
          fileName: file.name,
          type: 'image',
          sizeStr,
          storagePath: buildStorageObjectPath(referenceNo, file.name),
        };
      }
      if (compactDataUrl.length <= FIRESTORE_INLINE_IMAGE_MAX_CHARS) {
        return {
          fileUrl: compactDataUrl,
          fileName: file.name,
          type: 'image',
          sizeStr,
          storagePath: buildStorageObjectPath(referenceNo, file.name),
        };
      }
      const blobUrl = await uploadToFirestoreBlob(bytes, file.name, mimeType, referenceNo);
      return {
        fileUrl: blobUrl,
        fileName: file.name,
        type: 'image',
        sizeStr,
        storagePath: buildStorageObjectPath(referenceNo, file.name),
      };
    }

    // Even before Google Cloud Sync, return compact self-contained JPEG data URL so image previews & saves immediately
    if (compactDataUrl.length <= FIRESTORE_INLINE_IMAGE_MAX_CHARS) {
      return {
        fileUrl: compactDataUrl,
        fileName: file.name,
        type: 'image',
        sizeStr,
        storagePath: buildStorageObjectPath(referenceNo, file.name),
      };
    }

    const serverRes = await tryUploadBytesToExpressServer(bytes, file.name, 'image');
    if (serverRes) {
      return {
        fileUrl: serverRes.fileUrl,
        fileName: serverRes.fileName,
        type: 'image',
        sizeStr,
        storagePath: buildStorageObjectPath(referenceNo, file.name),
      };
    }
    throw new Error('Image could not be compressed under limit. Please choose a smaller photo and retry.');
  }

  // PDFs & other documents
  const buffer = await readFileAsArrayBuffer(file);
  if (!buffer || buffer.byteLength === 0) {
    throw new Error(`Unable to read bytes from "${file.name}".`);
  }
  const bytes = new Uint8Array(buffer);
  const contentType =
    file.type || (docType === 'pdf' ? 'application/pdf' : 'application/octet-stream');

  if (auth.currentUser?.emailVerified) {
    const storageUrl = await tryUploadToFirebaseStorage(
      bytes,
      file.name,
      contentType,
      referenceNo
    );
    if (storageUrl) {
      // Optional non-blocking mirror to Express disk if available
      tryUploadBytesToExpressServer(bytes, file.name, docType).catch(() => null);
      return {
        fileUrl: storageUrl,
        fileName: file.name,
        type: docType,
        sizeStr,
        storagePath: buildStorageObjectPath(referenceNo, file.name),
      };
    }

    // Automatic Firestore chunked blob fallback (works on all phones & Vercel without Storage CORS!)
    const blobUrl = await uploadToFirestoreBlob(bytes, file.name, contentType, referenceNo);
    return {
      fileUrl: blobUrl,
      fileName: file.name,
      type: docType,
      sizeStr,
      storagePath: buildStorageObjectPath(referenceNo, file.name),
    };
  }

  const serverResult = await tryUploadBytesToExpressServer(bytes, file.name, docType);
  if (serverResult) {
    return {
      fileUrl: serverResult.fileUrl,
      fileName: serverResult.fileName || file.name,
      type: serverResult.type || docType,
      sizeStr,
      storagePath: buildStorageObjectPath(referenceNo, file.name),
    };
  }

  throw new UploadAuthRequiredError();
}
