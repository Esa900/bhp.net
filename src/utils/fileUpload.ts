import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { auth, storage } from '../firebase';

export interface UploadedFileResult {
  fileUrl: string;
  fileName: string;
  type: 'pdf' | 'image' | 'other';
  sizeStr: string;
  storagePath: string;
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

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

function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; mimeType: string } {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid file data URI');
  }
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/^data:([^;]+);/i);
  const mimeType = mimeMatch?.[1] || 'application/pdf';
  const base64 = dataUrl.slice(commaIdx + 1).replace(/[\s\r\n]+/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, mimeType };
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

async function uploadBytesToServer(
  bytes: Uint8Array,
  fileName: string,
  docType: 'pdf' | 'image' | 'other'
): Promise<{ fileUrl: string; fileName: string; type: 'pdf' | 'image' | 'other' }> {
  const safeName = fileName || (docType === 'pdf' ? 'document.pdf' : 'image.png');
  const url = `/api/upload-raw?fileName=${encodeURIComponent(safeName)}&type=${encodeURIComponent(docType)}`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(safeName),
    },
    body: blob,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.fileUrl) {
    throw new Error(payload?.error || `Upload failed with status ${res.status}`);
  }
  return {
    fileUrl: payload.fileUrl,
    fileName: payload.fileName || safeName,
    type: payload.type || docType,
  };
}

async function tryMirrorToFirebaseStorage(
  bytes: Uint8Array,
  fileName: string,
  contentType: string,
  referenceNo?: string
): Promise<string | null> {
  if (!auth.currentUser?.emailVerified) {
    return null;
  }
  try {
    const storagePath = buildStorageObjectPath(referenceNo, fileName);
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, bytes, { contentType });
    return await getDownloadURL(storageRef);
  } catch {
    return null;
  }
}

export async function uploadDataUrlDocument(
  fileName: string,
  dataUrl: string,
  explicitType?: 'pdf' | 'image' | 'other',
  referenceNo?: string
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    return dataUrl;
  }

  const docType = explicitType || inferDocumentType(fileName);
  const { bytes, mimeType } = dataUrlToUint8Array(dataUrl);
  const resolvedMime =
    mimeType === 'application/octet-stream' && docType === 'pdf' ? 'application/pdf' : mimeType;

  // Always upload to server storage so it works seamlessly without popups or console rules
  const serverResult = await uploadBytesToServer(bytes, fileName || 'document.pdf', docType);

  // Best-effort mirror to Firebase Storage only if already authenticated
  tryMirrorToFirebaseStorage(bytes, fileName || 'document.pdf', resolvedMime, referenceNo).catch(() => {});

  return serverResult.fileUrl;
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
      `File "${file.name}" (${formatFileSize(file.size)}) exceeds the 50 MB upload limit.`
    );
  }

  const docType = explicitType || inferDocumentType(file.name, file.type);
  const sizeStr = formatFileSize(file.size);
  const buffer = await readFileAsArrayBuffer(file);
  if (!buffer || buffer.byteLength === 0) {
    throw new Error(`Unable to read bytes from "${file.name}".`);
  }
  const bytes = new Uint8Array(buffer);
  const contentType =
    file.type || (docType === 'pdf' ? 'application/pdf' : 'application/octet-stream');

  // Upload directly to /api/upload-raw for instant, reliable multi-device file persistence
  const serverResult = await uploadBytesToServer(bytes, file.name, docType);

  // Best-effort mirror to Firebase Storage if signed in
  tryMirrorToFirebaseStorage(bytes, file.name, contentType, referenceNo).catch(() => {});

  return {
    fileUrl: serverResult.fileUrl,
    fileName: serverResult.fileName || file.name,
    type: serverResult.type || docType,
    sizeStr,
    storagePath: buildStorageObjectPath(referenceNo, file.name),
  };
}
