import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  ensureAdminLockClaimed,
} from '../firebase';
import { AttachedDoc } from '../types';
import { CanadaDocumentRecord, CanadaMenuItemConfig } from '../types/canada';
import { getAdminHeaders } from './authStorage';
import { UploadAuthRequiredError, uploadDataUrlDocument } from './fileUpload';
import { sortAttachedDocsBySlot, upsertAttachedDocInSlot } from './attachedDocSorting';
import {
  canadaRecordToFirestoreDoc,
  deleteAllCountryDocumentsFromFirestore,
  deleteDocumentFromFirestore,
  fetchDocumentsByCountryFromFirestore,
  firestoreDocToCanadaRecord,
  saveDocumentRecordToFirestore,
} from './documentsFirestore';

export const CANADA_DOCUMENTS_UPDATED_EVENT = 'bhp_canada_documents_updated';
export const CANADA_MENU_CONFIGS_UPDATED_EVENT = 'bhp_canada_menu_configs_updated';
const CANADA_MENU_DOC_ID = 'canada_menu';

export const CANADA_MENU_CONFIGS: CanadaMenuItemConfig[] = [
  {
    id: 'work-permit-docs',
    mainTitle: 'Canada Work Permit Documents',
    subMenu: 'Employment Application Document See',
    fieldLabel: 'TIN / Reference Number',
    searchFieldKey: 'tinOrRef',
    placeholder: 'Enter official TIN or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify official Canada Employment Application and Tax File Identification authorization.',
  },
  {
    id: 'offer-letter',
    mainTitle: 'Offer Letter of Employment Pending',
    subMenu: 'Offer Letter of Employment See',
    fieldLabel: 'ID Number',
    searchFieldKey: 'idNumber',
    placeholder: 'Enter official ID Number...',
    samplePlaceholder: '',
    description: 'Search official Canadian employer offer letter, compensation schedule, and LMIA approval details.',
  },
  {
    id: 'job-confirmation',
    mainTitle: 'Job Confirmation Pending',
    subMenu: 'Job Confirmation Pending See',
    fieldLabel: 'Verification ID No',
    searchFieldKey: 'verificationIdNo',
    placeholder: 'Enter official Verification ID No...',
    samplePlaceholder: '',
    description: 'Verify statutory Job Confirmation and Canadian employer sponsorship confirmation certificate.',
  },
  {
    id: 'biometric-vfs',
    mainTitle: 'Biometric Received Paper of VFS Global Document Pending',
    subMenu: 'Biometric Received Paper of VFS Global Document Pending See',
    fieldLabel: 'Transition ID No',
    searchFieldKey: 'transitionIdNo',
    placeholder: 'Enter official Transition ID No...',
    samplePlaceholder: '',
    description: 'Confirm VFS Global biometric enrollment collection, facial capture and transition tracking dispatch.',
  },
  {
    id: 'work-permit-pending',
    mainTitle: 'Work Permit Documents Pending',
    subMenu: 'Work Permit Documents Pending See',
    fieldLabel: 'Reference No',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter official Reference Number...',
    samplePlaceholder: '',
    description: 'Immigration, Refugees and Citizenship Canada (IRCC) work permit status and temporary resident visa verification.',
  },
  {
    id: 'lmia-docs-pending',
    mainTitle: 'LMIA Documents Pending',
    subMenu: 'LMIA Documents See',
    fieldLabel: 'LMIA / Reference Number',
    searchFieldKey: 'lmiaNumber',
    placeholder: 'Enter official LMIA or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify official Labour Market Impact Assessment (LMIA) approval and employer authorization documents.',
  },
  {
    id: 'use-of-representative',
    mainTitle: 'Use of Representative Documents Pending',
    subMenu: 'Use of Representative Documents See',
    fieldLabel: 'Reference / Application No',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter official Reference or Application Number...',
    samplePlaceholder: '',
    description: 'Verify official IRCC Use of a Representative (IMM 5476) authorization and filing documents.',
  },
  {
    id: 'family-information-docs',
    mainTitle: 'Family Information Documents Pending',
    subMenu: 'Family Information Documents See',
    fieldLabel: 'Reference / ID Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter official Reference or ID Number...',
    samplePlaceholder: '',
    description: 'Verify official IRCC Family Information (IMM 5645 / IMM 5707) declarations and supporting records.',
  },
  {
    id: 'insurance-docs-pending',
    mainTitle: 'Insurance Documents Pending',
    subMenu: 'Insurance Documents See',
    fieldLabel: 'Policy / Reference Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter Insurance Policy or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify official Canadian travel, medical, and employment insurance coverage certificates.',
  },
  {
    id: 'plane-ticket-docs',
    mainTitle: 'Plane Ticket Documents Pending',
    subMenu: 'Plane Ticket Documents See',
    fieldLabel: 'Ticket / Reference Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter Ticket PNR or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify confirmed flight itinerary, e-ticket booking reference, and departure schedule documents.',
  },
  {
    id: 'visa-docs-pending',
    mainTitle: 'Visa Documents Pending',
    subMenu: 'Visa Documents See',
    fieldLabel: 'Visa / Reference Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter Visa or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify issued Canada Temporary Resident Visa (TRV), visa approval letter, and IRCC clearance documents.',
  },
];

const DELETED_CANADA_IDS_STORAGE_KEY = 'bhp_deleted_canada_ids_v1';

let canadaMemoryCache: CanadaDocumentRecord[] = [];
let canadaMenuMemoryCache: CanadaMenuItemConfig[] = [...CANADA_MENU_CONFIGS];
let canadaMutationEpoch = 0;

function loadPersistedDeletedCanadaIds(): Set<string> {
  const set = new Set<string>();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(DELETED_CANADA_IDS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((id) => {
            if (typeof id === 'string' && id) set.add(id);
          });
        }
      }
    }
  } catch {
    // Ignore malformed storage
  }
  return set;
}

const knownDeletedCanadaIds = loadPersistedDeletedCanadaIds();

function persistKnownDeletedCanadaIds(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const list = Array.from(knownDeletedCanadaIds).slice(-500);
      window.localStorage.setItem(DELETED_CANADA_IDS_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore quota errors
  }
}

export function getKnownDeletedCanadaIds(): Set<string> {
  return new Set(knownDeletedCanadaIds);
}

export function bumpCanadaMutationEpoch(): number {
  canadaMutationEpoch += 1;
  return canadaMutationEpoch;
}

function updateMemoryCanadaCache(docs: CanadaDocumentRecord[]) {
  const safeList = Array.isArray(docs)
    ? docs.filter((d) => d && (!d.id || !knownDeletedCanadaIds.has(d.id)))
    : [];
  canadaMemoryCache = safeList;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CANADA_DOCUMENTS_UPDATED_EVENT, { detail: canadaMemoryCache })
    );
  }
}

export function setCanadaDocumentsCache(docs: CanadaDocumentRecord[], bumpEpoch = true): void {
  if (bumpEpoch) {
    canadaMutationEpoch += 1;
  }
  updateMemoryCanadaCache(docs);
}

export function getStoredCanadaDocuments(): CanadaDocumentRecord[] {
  return canadaMemoryCache;
}

async function tryPostJsonExpressCa(url: string, bodyObj: unknown): Promise<{ ok: boolean; isExpressAvailable: boolean; payload: any }> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify(bodyObj),
    });
    const ct = (response.headers.get('content-type') || '').toLowerCase();
    if (response.status === 404 || response.status === 405 || !ct.includes('application/json')) {
      return { ok: false, isExpressAvailable: false, payload: null };
    }
    const payload = await response.json().catch(() => ({}));
    return { ok: response.ok, isExpressAvailable: true, payload };
  } catch {
    return { ok: false, isExpressAvailable: false, payload: null };
  }
}

async function tryDeleteExpressCa(url: string): Promise<{ ok: boolean; isExpressAvailable: boolean; payload: any }> {
  try {
    const response = await fetch(url, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAdminHeaders(),
    });
    const ct = (response.headers.get('content-type') || '').toLowerCase();
    if (response.status === 404 || response.status === 405 || !ct.includes('application/json')) {
      return { ok: false, isExpressAvailable: false, payload: null };
    }
    const payload = await response.json().catch(() => ({}));
    return { ok: response.ok, isExpressAvailable: true, payload };
  } catch {
    return { ok: false, isExpressAvailable: false, payload: null };
  }
}

export async function syncCanadaDocumentsFromServer(): Promise<CanadaDocumentRecord[]> {
  const startEpoch = canadaMutationEpoch;
  try {
    const [expressOutcome, firestoreRaw] = await Promise.all([
      fetch('/api/canada-documents', { cache: 'no-store' })
        .then(async (r): Promise<{ status: 'ok' | 'unavailable' | 'error'; data: any }> => {
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (r.status === 404 || r.status === 405 || !ct.includes('application/json')) {
            return { status: 'unavailable', data: null };
          }
          if (!r.ok) {
            return { status: 'error', data: null };
          }
          const data = await r.json().catch(() => null);
          return data ? { status: 'ok', data } : { status: 'error', data: null };
        })
        .catch(() => ({ status: 'unavailable' as const, data: null })),
      fetchDocumentsByCountryFromFirestore('canada').catch(() => []),
    ]);

    if (canadaMutationEpoch !== startEpoch) {
      return canadaMemoryCache;
    }

    const serverRes = expressOutcome.data;
    if (Array.isArray(serverRes?.deletedIds)) {
      let changed = false;
      serverRes.deletedIds.forEach((id: string) => {
        if (id && !knownDeletedCanadaIds.has(id)) {
          knownDeletedCanadaIds.add(id);
          changed = true;
        }
      });
      if (changed) persistKnownDeletedCanadaIds();
    }

    // Do not merge stale Firestore documents if Express response failed transiently
    if (expressOutcome.status === 'error') {
      updateMemoryCanadaCache(canadaMemoryCache);
      return canadaMemoryCache;
    }

    const serverDocs: CanadaDocumentRecord[] = Array.isArray(serverRes?.documents)
      ? serverRes.documents
      : expressOutcome.status === 'unavailable'
        ? canadaMemoryCache
        : [];
    const deletedSet = new Set<string>(knownDeletedCanadaIds);
    const firestoreDocs: CanadaDocumentRecord[] = Array.isArray(firestoreRaw)
      ? firestoreRaw.map(firestoreDocToCanadaRecord)
      : [];

    const mergedMap = new Map<string, CanadaDocumentRecord>();
    serverDocs.forEach((d) => {
      if (d && d.id && !deletedSet.has(d.id)) {
        mergedMap.set(d.id, d);
      }
    });
    firestoreDocs.forEach((d) => {
      if (d && d.id && !deletedSet.has(d.id)) {
        const existing = mergedMap.get(d.id);
        if (!existing || (d.updatedAt || 0) > (existing.updatedAt || 0)) {
          mergedMap.set(d.id, d);
        }
      }
    });

    const combined = Array.from(mergedMap.values()).sort(
      (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
    );
    updateMemoryCanadaCache(combined);
    return combined;
  } catch (err) {
    console.warn('Canada documents sync notice:', err);
    return canadaMemoryCache;
  }
}

async function sanitizeAndUploadCanadaDocFiles(docRec: CanadaDocumentRecord): Promise<CanadaDocumentRecord> {
  const cleanDoc: CanadaDocumentRecord = { ...docRec };
  const refKey = (cleanDoc.referenceNo || cleanDoc.tinOrRef || cleanDoc.idNumber || cleanDoc.id || '').trim();

  if (cleanDoc.candidatePhotoUrl && cleanDoc.candidatePhotoUrl.startsWith('data:')) {
    cleanDoc.candidatePhotoUrl = await uploadDataUrlDocument(
      'candidate_photo.jpg',
      cleanDoc.candidatePhotoUrl,
      'image',
      refKey
    );
  }

  if (cleanDoc.documentFileUrl && cleanDoc.documentFileUrl.startsWith('data:')) {
    cleanDoc.documentFileUrl = await uploadDataUrlDocument(
      cleanDoc.documentFileName || 'Canada_Document.pdf',
      cleanDoc.documentFileUrl,
      'pdf',
      refKey
    );
  }

  if (cleanDoc.attachedDocuments && cleanDoc.attachedDocuments.length > 0) {
    const cleanAttached = await Promise.all(
      cleanDoc.attachedDocuments.map(async (att) => {
        const fallbackSection = att.sectionTag || cleanDoc.mainTitle || 'Canada Work Permit Documents';
        const isPdf =
          att.type === 'pdf' ||
          att.name.toLowerCase().endsWith('.pdf') ||
          Boolean(att.dataUrl && (att.dataUrl.includes('application/pdf') || att.dataUrl.includes('JVBERi')));
        const nextType: 'pdf' | 'image' | 'other' = isPdf ? 'pdf' : att.type;

        if (att.dataUrl && att.dataUrl.startsWith('data:')) {
          const uploadedUrl = await uploadDataUrlDocument(
            att.name || 'Attached_Document.pdf',
            att.dataUrl,
            nextType,
            refKey
          );
          return {
            ...att,
            type: nextType,
            sectionTag: fallbackSection,
            dataUrl: uploadedUrl,
          };
        }
        return {
          ...att,
          type: nextType,
          sectionTag: fallbackSection,
        };
      })
    );
    cleanDoc.attachedDocuments = sortAttachedDocsBySlot(cleanAttached);
  }

  return cleanDoc;
}

export async function upsertCanadaDocumentAsync(
  docRec: CanadaDocumentRecord
): Promise<CanadaDocumentRecord[]> {
  canadaMutationEpoch += 1;
  if (docRec?.id && knownDeletedCanadaIds.delete(docRec.id)) {
    persistKnownDeletedCanadaIds();
  }
  const sanitized: CanadaDocumentRecord = {
    ...(await sanitizeAndUploadCanadaDocFiles(docRec)),
    updatedAt: Date.now(),
  };

  const [expressResult, firestoreResult] = await Promise.all([
    tryPostJsonExpressCa('/api/canada-documents/upsert', { document: sanitized }),
    saveDocumentRecordToFirestore((uid) => canadaRecordToFirestoreDoc(sanitized, uid))
      .then((res) => ({ ok: Boolean(res), savedId: res?.id, error: null as Error | null }))
      .catch((err: any) => ({
        ok: false,
        savedId: undefined as string | undefined,
        error: err instanceof Error ? err : new Error(String(err)),
      })),
  ]);

  if (expressResult.isExpressAvailable && !expressResult.ok && !firestoreResult.ok) {
    throw new Error(expressResult.payload?.error || 'Failed to save Canada post.');
  }

  if (!expressResult.ok && !firestoreResult.ok) {
    if (firestoreResult.error) {
      throw firestoreResult.error;
    }
    throw new UploadAuthRequiredError(
      'সার্ভার বা ডেটাবেস সেশন ভেরিফাই করা নেই। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় সেভ করুন।'
    );
  }

  const finalDoc: CanadaDocumentRecord =
    firestoreResult.savedId && firestoreResult.savedId !== sanitized.id
      ? { ...sanitized, id: firestoreResult.savedId }
      : sanitized;

  if (Array.isArray(expressResult.payload?.deletedIds)) {
    expressResult.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedCanadaIds.add(did);
    });
    persistKnownDeletedCanadaIds();
  }

  let nextList: CanadaDocumentRecord[];
  if (expressResult.ok && Array.isArray(expressResult.payload?.documents)) {
    nextList = expressResult.payload.documents;
  } else if (finalDoc.id !== sanitized.id) {
    nextList = [
      finalDoc,
      ...canadaMemoryCache.filter((d) => d.id !== sanitized.id && d.id !== finalDoc.id),
    ];
  } else {
    const idx = canadaMemoryCache.findIndex((d) => d.id === sanitized.id);
    nextList =
      idx !== -1
        ? canadaMemoryCache.map((d, i) => (i === idx ? { ...d, ...sanitized } : d))
        : [sanitized, ...canadaMemoryCache];
  }

  updateMemoryCanadaCache(nextList);
  return nextList;
}

export async function addAttachedDocToCanadaAsync(params: {
  docId: string;
  referenceNo?: string;
  candidateName?: string;
  passportNumber?: string;
  fullDocument?: CanadaDocumentRecord;
  doc: AttachedDoc;
}): Promise<CanadaDocumentRecord[]> {
  canadaMutationEpoch += 1;
  const { docId, referenceNo, candidateName, passportNumber, fullDocument, doc: rawNewDoc } = params;
  const refKey = (referenceNo || fullDocument?.referenceNo || fullDocument?.tinOrRef || docId).trim();

  let sanitizedNewDoc: AttachedDoc = { ...rawNewDoc };
  const resolvedAttType =
    sanitizedNewDoc.type === 'image' || sanitizedNewDoc.type === 'other' ? sanitizedNewDoc.type : 'pdf';
  if (sanitizedNewDoc.dataUrl && sanitizedNewDoc.dataUrl.startsWith('data:')) {
    const uploadedUrl = await uploadDataUrlDocument(
      sanitizedNewDoc.name || 'Attached_Document.pdf',
      sanitizedNewDoc.dataUrl,
      resolvedAttType,
      refKey
    );
    sanitizedNewDoc = { ...sanitizedNewDoc, dataUrl: uploadedUrl };
  }

  const cleanFullDocument = fullDocument ? await sanitizeAndUploadCanadaDocFiles(fullDocument) : undefined;
  const existingTarget = canadaMemoryCache.find((d) => d.id === docId) || cleanFullDocument;
  const baseAttachedDocs =
    cleanFullDocument?.attachedDocuments ?? existingTarget?.attachedDocuments ?? [];
  const mergedAttached = upsertAttachedDocInSlot(baseAttachedDocs, sanitizedNewDoc);
  const updatedTargetDoc: CanadaDocumentRecord | null = existingTarget
    ? {
        ...existingTarget,
        ...(cleanFullDocument || {}),
        documentFileName:
          cleanFullDocument?.documentFileName ||
          existingTarget.documentFileName ||
          mergedAttached[0]?.name ||
          sanitizedNewDoc.name,
        documentFileUrl:
          cleanFullDocument?.documentFileUrl ||
          existingTarget.documentFileUrl ||
          mergedAttached[0]?.dataUrl ||
          sanitizedNewDoc.dataUrl,
        attachedDocuments: mergedAttached,
        updatedAt: Date.now(),
      }
    : null;

  const [expressResult, firestoreResult] = await Promise.all([
    tryPostJsonExpressCa('/api/canada-documents/add-attached-doc', {
      docId,
      referenceNo: refKey,
      candidateName,
      passportNumber,
      fullDocument: cleanFullDocument,
      attachedDoc: sanitizedNewDoc,
    }),
    updatedTargetDoc
      ? saveDocumentRecordToFirestore((uid) => canadaRecordToFirestoreDoc(updatedTargetDoc, uid))
          .then((res) => ({ ok: Boolean(res), savedId: res?.id, error: null as Error | null }))
          .catch((err: any) => ({
            ok: false,
            savedId: undefined as string | undefined,
            error: err instanceof Error ? err : new Error(String(err)),
          }))
      : Promise.resolve({ ok: false, savedId: undefined as string | undefined, error: null as Error | null }),
  ]);

  if (expressResult.ok && Array.isArray(expressResult.payload?.documents)) {
    const srvTarget = expressResult.payload.documents.find((d: CanadaDocumentRecord) => d.id === docId);
    if (srvTarget && !firestoreResult.ok) {
      await saveDocumentRecordToFirestore((uid) => canadaRecordToFirestoreDoc(srvTarget, uid)).catch(() => null);
    }
    updateMemoryCanadaCache(expressResult.payload.documents);
    return expressResult.payload.documents;
  }

  if (firestoreResult.ok && updatedTargetDoc) {
    const finalTarget: CanadaDocumentRecord =
      firestoreResult.savedId && firestoreResult.savedId !== updatedTargetDoc.id
        ? { ...updatedTargetDoc, id: firestoreResult.savedId }
        : updatedTargetDoc;
    const nextList =
      finalTarget.id !== docId
        ? [finalTarget, ...canadaMemoryCache.filter((d) => d.id !== docId && d.id !== finalTarget.id)]
        : canadaMemoryCache.some((d) => d.id === docId)
        ? canadaMemoryCache.map((d) => (d.id === docId ? finalTarget : d))
        : [finalTarget, ...canadaMemoryCache];
    updateMemoryCanadaCache(nextList);
    return nextList;
  }

  if (firestoreResult.error) {
    throw firestoreResult.error;
  }
  throw new UploadAuthRequiredError(
    expressResult.payload?.error ||
      'PDF সংযুক্ত করা যায়নি। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় চেষ্টা করুন।'
  );
}

export async function saveCanadaDocumentsAsync(docs: CanadaDocumentRecord[]): Promise<boolean> {
  canadaMutationEpoch += 1;
  const incomingIds = new Set(docs.map((d) => d?.id).filter(Boolean));
  canadaMemoryCache.forEach((d) => {
    if (d?.id && !incomingIds.has(d.id)) {
      knownDeletedCanadaIds.add(d.id);
    }
  });
  const expressRes = await tryPostJsonExpressCa('/api/canada-documents?replace=true', { documents: docs });
  if (expressRes.isExpressAvailable && !expressRes.ok) {
    throw new Error(`Failed to save Canada documents (${expressRes.payload?.error || 'Server error'})`);
  }
  if (Array.isArray(expressRes.payload?.deletedIds)) {
    expressRes.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedCanadaIds.add(did);
    });
  }
  persistKnownDeletedCanadaIds();
  updateMemoryCanadaCache(docs);
  return true;
}

export function saveCanadaDocuments(docs: CanadaDocumentRecord[]): void {
  saveCanadaDocumentsAsync(docs).catch((err) => {
    console.warn('Save Canada documents error:', err);
  });
}

export async function deleteAllCanadaDocumentsAsync(): Promise<void> {
  canadaMutationEpoch += 1;
  canadaMemoryCache.forEach((d) => {
    if (d?.id) knownDeletedCanadaIds.add(d.id);
  });
  const [expressRes, fsDeleted] = await Promise.all([
    tryPostJsonExpressCa('/api/canada-documents/delete-all', {}),
    deleteAllCountryDocumentsFromFirestore('canada').catch(() => false),
  ]);
  if (expressRes.isExpressAvailable && !expressRes.ok && !fsDeleted) {
    throw new Error('Failed to clear Canada documents');
  }
  if (!expressRes.ok && !fsDeleted) {
    throw new Error(
      'ডিলিট করা যায়নি। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় চেষ্টা করুন।'
    );
  }
  if (Array.isArray(expressRes.payload?.deletedIds)) {
    expressRes.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedCanadaIds.add(did);
    });
  }
  persistKnownDeletedCanadaIds();
  updateMemoryCanadaCache([]);
}

export function deleteAllCanadaDocuments(): void {
  deleteAllCanadaDocumentsAsync().catch((err) => {
    console.warn('Delete all Canada docs error:', err);
  });
}

export function addCanadaDocument(docRec: Omit<CanadaDocumentRecord, 'id' | 'createdAt'>): CanadaDocumentRecord {
  const newRecord: CanadaDocumentRecord = {
    ...docRec,
    id: `ca-doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  upsertCanadaDocumentAsync(newRecord).catch(console.error);
  return newRecord;
}

export function updateCanadaDocument(id: string, updates: Partial<CanadaDocumentRecord>): CanadaDocumentRecord | null {
  const existing = canadaMemoryCache.find((d) => d.id === id);
  if (!existing) return null;
  const updatedRecord = { ...existing, ...updates };
  upsertCanadaDocumentAsync(updatedRecord).catch(console.error);
  return updatedRecord;
}

export async function deleteCanadaDocumentAsync(id: string): Promise<CanadaDocumentRecord[]> {
  canadaMutationEpoch += 1;
  knownDeletedCanadaIds.add(id);
  const [expressRes, fsDeleted] = await Promise.all([
    tryDeleteExpressCa(`/api/canada-documents/${encodeURIComponent(id)}`),
    deleteDocumentFromFirestore(id).catch(() => false),
  ]);
  if (expressRes.isExpressAvailable && !expressRes.ok && !fsDeleted) {
    knownDeletedCanadaIds.delete(id);
    throw new Error(expressRes.payload?.error || 'Failed to delete Canada post');
  }
  if (!expressRes.ok && !fsDeleted) {
    knownDeletedCanadaIds.delete(id);
    throw new Error(
      'ডিলিট করা যায়নি। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় চেষ্টা করুন।'
    );
  }

  if (Array.isArray(expressRes.payload?.deletedIds)) {
    expressRes.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedCanadaIds.add(did);
    });
  }
  persistKnownDeletedCanadaIds();

  const nextList = expressRes.ok && Array.isArray(expressRes.payload?.documents)
    ? expressRes.payload.documents
    : canadaMemoryCache.filter((d) => d.id !== id);
  updateMemoryCanadaCache(nextList);
  return nextList;
}

export function deleteCanadaDocument(id: string): boolean {
  const exists = canadaMemoryCache.some((d) => d.id === id);
  deleteCanadaDocumentAsync(id).catch(console.error);
  return exists;
}

export function resetCanadaDocuments(): void {
  deleteAllCanadaDocuments();
}

export function searchCanadaDocument(
  queryStr: string,
  categoryType?: CanadaMenuItemConfig['id']
): CanadaDocumentRecord | null {
  const clean = queryStr.trim().toLowerCase().replace(/[-\s_./#:]/g, '');
  if (!clean) return null;

  const docs = canadaMemoryCache.filter((d) => d && d.status !== 'Archived');
  if (categoryType) {
    const catDocs = docs.filter((d) => d.categoryType === categoryType);
    for (const d of catDocs) {
      if (matchesCanadaRecord(d, clean, queryStr)) {
        return d;
      }
    }
  }
  for (const d of docs) {
    if (matchesCanadaRecord(d, clean, queryStr)) {
      return d;
    }
  }
  return null;
}

function matchesCanadaRecord(d: CanadaDocumentRecord, clean: string, rawQuery: string): boolean {
  const matchesField = (val?: string) => {
    if (!val) return false;
    const cleanVal = val.toLowerCase().replace(/[-\s_./#:]/g, '');
    return cleanVal === clean || (clean.length >= 4 && cleanVal.includes(clean));
  };

  return (
    matchesField(d.uniqueNumber) ||
    matchesField(d.tinOrRef) ||
    matchesField(d.idNumber) ||
    matchesField(d.verificationIdNo) ||
    matchesField(d.transitionIdNo) ||
    matchesField(d.referenceNo) ||
    matchesField(d.officialDocNumber) ||
    matchesField(d.lmiaNumber) ||
    matchesField(d.id) ||
    Boolean(d.candidateName && d.candidateName.toLowerCase().includes(rawQuery.toLowerCase()))
  );
}

// ==========================================
// Canada 3-Line Menu Categories
// ==========================================

export function getStoredCanadaMenuConfigs(): CanadaMenuItemConfig[] {
  return canadaMenuMemoryCache;
}

export async function syncCanadaMenuConfigsFromServer(): Promise<CanadaMenuItemConfig[]> {
  try {
    const res = await fetch('/api/canada-menu-items', { cache: 'no-store' }).catch(() => null);
    const ct = res ? (res.headers.get('content-type') || '').toLowerCase() : '';
    if (res && res.ok && ct.includes('application/json')) {
      const payload = await res.json().catch(() => null);
      if (Array.isArray(payload?.items) && payload.items.length > 0) {
        const existingIds = new Set((payload.items as CanadaMenuItemConfig[]).map((i) => i.id));
        const missingDefaults = CANADA_MENU_CONFIGS.filter((def) => !existingIds.has(def.id));
        canadaMenuMemoryCache = missingDefaults.length > 0 ? [...payload.items, ...missingDefaults] : payload.items;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(CANADA_MENU_CONFIGS_UPDATED_EVENT, { detail: canadaMenuMemoryCache })
          );
        }
        return canadaMenuMemoryCache;
      }
    }

    const snap = await getDoc(doc(db, 'menu_configs', CANADA_MENU_DOC_ID)).catch(() => null);
    if (snap && snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data.items) && data.items.length > 0) {
        const existingIds = new Set((data.items as CanadaMenuItemConfig[]).map((i) => i.id));
        const missingDefaults = CANADA_MENU_CONFIGS.filter((def) => !existingIds.has(def.id));
        canadaMenuMemoryCache = missingDefaults.length > 0 ? [...data.items, ...missingDefaults] : data.items;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(CANADA_MENU_CONFIGS_UPDATED_EVENT, { detail: canadaMenuMemoryCache })
          );
        }
        return canadaMenuMemoryCache;
      }
    }
  } catch (err) {
    console.warn('Canada menu configs sync notice:', err);
  }
  return canadaMenuMemoryCache;
}

async function persistCanadaMenuConfigs(configs: CanadaMenuItemConfig[]): Promise<void> {
  await tryPostJsonExpressCa('/api/canada-menu-items', { items: configs.slice(0, 50) });

  if (auth.currentUser?.emailVerified) {
    await ensureAdminLockClaimed(auth.currentUser).catch(() => false);
    const docRef = doc(db, 'menu_configs', CANADA_MENU_DOC_ID);
    const snap = await getDoc(docRef).catch(() => null);
    const existingData = snap && snap.exists() ? snap.data() : null;
    await setDoc(docRef, {
      configId: CANADA_MENU_DOC_ID,
      items: configs.slice(0, 50),
      isPublicMenu: true,
      authorUid: existingData?.authorUid || auth.currentUser.uid,
      createdAt: existingData?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export function saveStoredCanadaMenuConfigs(configs: CanadaMenuItemConfig[]): void {
  canadaMenuMemoryCache = configs;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CANADA_MENU_CONFIGS_UPDATED_EVENT, { detail: configs }));
  }
  persistCanadaMenuConfigs(configs).catch(console.error);
}

export function addStoredCanadaMenuConfig(
  newConfig: Omit<CanadaMenuItemConfig, 'id'> & { id?: string }
): CanadaMenuItemConfig {
  const id = newConfig.id?.trim() || `ca-cat-${Date.now()}`;
  const config: CanadaMenuItemConfig = {
    ...newConfig,
    id,
  };
  saveStoredCanadaMenuConfigs([...canadaMenuMemoryCache, config]);
  return config;
}

export function updateStoredCanadaMenuConfig(id: string, updates: Partial<CanadaMenuItemConfig>): boolean {
  const idx = canadaMenuMemoryCache.findIndex((c) => c.id === id);
  if (idx === -1) return false;
  const updated = canadaMenuMemoryCache.map((item, i) => (i === idx ? { ...item, ...updates } : item));
  saveStoredCanadaMenuConfigs(updated);
  return true;
}

export function deleteStoredCanadaMenuConfig(id: string): boolean {
  const filtered = canadaMenuMemoryCache.filter((c) => c.id !== id);
  if (filtered.length === canadaMenuMemoryCache.length) return false;
  saveStoredCanadaMenuConfigs(filtered);
  return true;
}

export function resetStoredCanadaMenuConfigs(): CanadaMenuItemConfig[] {
  saveStoredCanadaMenuConfigs(CANADA_MENU_CONFIGS);
  return CANADA_MENU_CONFIGS;
}
