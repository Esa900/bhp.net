import { AttachedDoc } from '../types';
import { CanadaDocumentRecord, CanadaMenuItemConfig } from '../types/canada';
import { isIdbPdfUrl, setLargeItem } from './pdfIndexedDb';
import { isFirebaseAdminReady } from './firebaseClient';
import {
  deleteAllCanadaDocsFromFirestore,
  deleteCanadaDocFromFirestore,
  fetchCanadaDocsFromFirestoreForAdmin,
  fetchMenuConfigFromFirestore,
  isPromotableLocalOrUploadUrl,
  promoteIdbUrlToFirestore,
  saveMenuConfigToFirestore,
  syncLocalRecordsToFirestoreIfEmpty,
  upsertCanadaDocToFirestore,
} from './firebaseCloud';
import { getStoredAdminPosts } from './postsStorage';
import { uploadDataUrlDocument } from './fileUpload';

export const CANADA_STORAGE_KEY = 'bhp_canada_documents';
export const CANADA_DOCUMENTS_UPDATED_EVENT = 'bhp_canada_documents_updated';

export const CANADA_MENU_CONFIGS: CanadaMenuItemConfig[] = [
  {
    id: 'work-permit-docs',
    mainTitle: 'Canada Work Permit Documents',
    subMenu: 'Employment Application Document See',
    fieldLabel: 'TIN / Reference Number',
    searchFieldKey: 'tinOrRef',
    placeholder: 'Enter TIN (e.g. TIN-CA-782190) or Reference Number (e.g. REF-CA-928410)...',
    samplePlaceholder: 'REF-CA-928410',
    description: 'Verify official Canada Employment Application and Tax File Identification authorization.',
  },
  {
    id: 'offer-letter',
    mainTitle: 'Offer Letter of Employment Pending',
    subMenu: 'Offer Letter of Employment See',
    fieldLabel: 'ID Number',
    searchFieldKey: 'idNumber',
    placeholder: 'Enter ID Number (e.g. CA-ED-88412)...',
    samplePlaceholder: 'CA-ED-88412',
    description: 'Search official Canadian employer offer letter, compensation schedule, and LMIA approval details.',
  },
  {
    id: 'job-confirmation',
    mainTitle: 'Job Confirmation Pending',
    subMenu: 'Job Confirmation Pending See',
    fieldLabel: 'Verification ID No',
    searchFieldKey: 'verificationIdNo',
    placeholder: 'Enter Verification ID No (e.g. VRF-CAN-99420)...',
    samplePlaceholder: 'VRF-CAN-99420',
    description: 'Verify statutory Job Confirmation and Canadian employer sponsorship confirmation certificate.',
  },
  {
    id: 'biometric-vfs',
    mainTitle: 'Biometric Received Paper of VFS Global Document Pending',
    subMenu: 'Biometric Received Paper of VFS Global Document Pending See',
    fieldLabel: 'Transition ID No',
    searchFieldKey: 'transitionIdNo',
    placeholder: 'Enter Transition ID No (e.g. VFS-CAN-882190)...',
    samplePlaceholder: 'VFS-CAN-882190',
    description: 'Confirm VFS Global biometric enrollment collection, facial capture and transition tracking dispatch.',
  },
  {
    id: 'work-permit-pending',
    mainTitle: 'Work Permit Documents Pending',
    subMenu: 'Work Permit Documents Pending See',
    fieldLabel: 'Reference No',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter Reference No (e.g. WPD-CAN-55102)...',
    samplePlaceholder: 'WPD-CAN-55102',
    description: 'Immigration, Refugees and Citizenship Canada (IRCC) work permit status and temporary resident visa verification.',
  },
];

export const INITIAL_CANADA_DOCUMENTS: CanadaDocumentRecord[] = [
  {
    id: 'ca-doc-egp56',
    categoryType: 'work-permit-pending',
    mainTitle: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER',
    subMenu: 'Work Permit Documents Pending See',
    tinOrRef: 'EGP56RU55H',
    referenceNo: 'EGP56RU55H',
    idNumber: 'EGP56RU55H',
    verificationIdNo: 'VRF-CAN-56RU55',
    transitionIdNo: 'VFS-CAN-56RU55',
    candidateName: 'MD IBRAHIM KHALIL MOZUMDER',
    passportNumber: 'A99014322',
    nationality: 'Bangladeshi',
    dateOfBirth: '1990-06-15',
    jobTitle: 'Commercial Transport & Heavy Mobile Equipment Operator',
    employerName: 'BHP Canada Operations Ltd',
    workLocation: 'Calgary, Alberta, Canada',
    hourlyWageOrSalary: '$38.50 CAD / hr',
    workingHours: '40 hrs / week',
    status: 'Verified',
    issueDate: '2026-03-02',
    expiryDate: '2029-03-01',
    officialDocNumber: 'WP-IRCC-EGP56RU55H',
    lmiaNumber: 'LMIA-CA-56RU55',
    documentFileName: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER.pdf',
    documentFileUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
    notes: 'Application for a Work Permit (D Category). Verified and endorsed by BHP Canada & IRCC.',
    createdAt: '2026-03-02T10:00:00.000Z',
    attachedDocuments: [
      {
        id: 'att-ca-egp56-pdf',
        name: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER.pdf',
        size: '737 KB',
        type: 'pdf',
        dataUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
        sectionTag: 'Work Permit Documents (ওয়ার্ক পারমিট)',
        isPrimary: true,
        uploadDate: '2026-03-02',
      },
      {
        id: 'att-ca-egp56-offer',
        name: 'BHP_Official_Offer_Letter_and_Employment_Contract.pdf',
        size: '450 KB',
        type: 'pdf',
        dataUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
        sectionTag: 'Job Confirmation & Offer Letter (অফার লেটার)',
        isPrimary: false,
        uploadDate: '2026-03-02',
      },
    ],
  },
  {
    id: 'ca-doc-5',
    categoryType: 'work-permit-pending',
    mainTitle: 'Work Permit Documents Pending',
    subMenu: 'Work Permit Documents Pending See',
    referenceNo: 'WPD-CAN-55102',
    tinOrRef: 'WPD-CAN-55102',
    idNumber: 'WPD-CAN-55102',
    verificationIdNo: 'VRF-CAN-55102',
    transitionIdNo: 'VFS-CAN-55102',
    candidateName: 'Kazi Farhan Ahmed',
    passportNumber: 'B77410299',
    nationality: 'Bangladeshi',
    dateOfBirth: '1993-07-28',
    jobTitle: 'Commercial Transport Driver',
    employerName: 'Trans-Canada Logistics Group',
    workLocation: 'Calgary, Alberta, Canada',
    hourlyWageOrSalary: '$36.50 CAD / hr',
    workingHours: '44 hrs / week',
    status: 'Pending',
    issueDate: '2026-03-02',
    expiryDate: '2028-03-01',
    officialDocNumber: 'WP-IRCC-55102',
    lmiaNumber: 'LMIA-AB-771204',
    documentFileName: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER.pdf',
    documentFileUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
    notes: 'Final statutory work permit issuance under processing by IRCC Edmonton processing centre.',
    createdAt: '2026-03-02T16:20:00.000Z',
    attachedDocuments: [
      {
        id: 'att-ca-wpd55102-pdf',
        name: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER.pdf',
        size: '737 KB',
        type: 'pdf',
        dataUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
        sectionTag: 'Work Permit Documents (ওয়ার্ক পারমিট)',
        isPrimary: true,
        uploadDate: '2026-03-02',
      },
    ],
  },
];

export const isDemoCanadaDoc = (c: Partial<CanadaDocumentRecord>): boolean => {
  if (!c || !c.id) return false;
  return (
    c.id === 'ca-doc-1' ||
    c.id === 'ca-doc-2' ||
    c.id === 'ca-doc-3' ||
    c.id === 'ca-doc-4' ||
    c.candidateName === 'Mohammad Rafiqul Islam' ||
    c.candidateName === 'Tanvir Hossain Chowdhury' ||
    c.candidateName === 'Shahidul Alam' ||
    c.candidateName === 'Nusrat Jahan'
  );
};

let canadaMutationEpoch = 0;

export function bumpCanadaMutationEpoch(): number {
  canadaMutationEpoch += 1;
  return canadaMutationEpoch;
}

export function setCanadaDocumentsCache(docs: CanadaDocumentRecord[], bumpEpoch = true): void {
  if (bumpEpoch) {
    canadaMutationEpoch += 1;
  }
  const cleaned = (Array.isArray(docs) ? docs : []).filter((d: CanadaDocumentRecord) => d && !isDemoCanadaDoc(d));
  updateLocalCanadaCache(cleaned);
}

/**
 * Fetch latest Canada documents from server with SMART TWO-WAY MERGE.
 * Preserves locally created Canada documents and syncs missing documents to and from the server.
 */
export async function syncCanadaDocumentsFromServer(): Promise<CanadaDocumentRecord[]> {
  if (typeof window === 'undefined') return getStoredCanadaDocuments();

  const startEpoch = canadaMutationEpoch;
  const local = getStoredCanadaDocuments();

  const [expressRes, cloudDocs] = await Promise.all([
    fetch('/api/canada-documents', { cache: 'no-store' })
      .then(async (res) => (res.ok ? await res.json().catch(() => null) : null))
      .catch(() => null),
    isFirebaseAdminReady()
      ? fetchCanadaDocsFromFirestoreForAdmin().catch(() => null)
      : Promise.resolve(null),
  ]);

  if (canadaMutationEpoch !== startEpoch) {
    return getStoredCanadaDocuments();
  }

  const expressDocs: CanadaDocumentRecord[] | null =
    expressRes && Array.isArray(expressRes.documents) ? expressRes.documents : null;
  const deletedIdsSet = new Set<string>(
    expressRes && Array.isArray(expressRes.deletedIds) ? expressRes.deletedIds : []
  );

  // If neither Express nor Cloud returned data, keep local cache
  if (!expressDocs && !cloudDocs) {
    return local;
  }

  const mergedMap = new Map<string, CanadaDocumentRecord>();
  const putLatest = (rec: CanadaDocumentRecord) => {
    if (!rec || !rec.id || isDemoCanadaDoc(rec) || deletedIdsSet.has(rec.id)) return;
    const prev = mergedMap.get(rec.id);
    if (!prev || Number(rec.updatedAt || 0) >= Number(prev.updatedAt || 0)) {
      mergedMap.set(rec.id, rec);
    }
  };

  (expressDocs || []).forEach(putLatest);
  (cloudDocs || []).forEach(putLatest);

  // Include local-only records when no authoritative deletion recorded
  local.forEach((rec) => {
    if (!rec || !rec.id || isDemoCanadaDoc(rec) || deletedIdsSet.has(rec.id)) return;
    if (!mergedMap.has(rec.id)) {
      mergedMap.set(rec.id, rec);
    }
  });

  const mergedList = Array.from(mergedMap.values());
  updateLocalCanadaCache(mergedList);

  // Propagate any newer/missing docs back to Express (when Express is online)
  if (expressDocs) {
    const expressById = new Map(expressDocs.map((d) => [d.id, d]));
    const docsNeedingExpressPush = mergedList.filter((d) => {
      const ex = expressById.get(d.id);
      return !ex || Number(d.updatedAt || 0) > Number(ex.updatedAt || 0);
    });
    if (docsNeedingExpressPush.length > 0) {
      Promise.allSettled(
        docsNeedingExpressPush.map((doc) =>
          fetch('/api/canada-documents/upsert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ document: doc }),
          })
        )
      ).catch(() => {});
    }
  }

  // Push any missing records & promote idb PDFs to Firestore Cloud when Admin Cloud is connected
  if (isFirebaseAdminReady()) {
    syncLocalRecordsToFirestoreIfEmpty(
      getStoredAdminPosts(),
      mergedList,
      Array.from(deletedIdsSet)
    )
      .then((res) => {
        if (res.promotedPdfs > 0 && canadaMutationEpoch === startEpoch) {
          updateLocalCanadaCache(res.updatedCanadaDocs);
        }
      })
      .catch(() => {});
  }

  return mergedList;
}

// Auto-sync on startup
if (typeof window !== 'undefined') {
  setTimeout(() => {
    syncCanadaDocumentsFromServer().catch(() => {});
    syncCanadaMenuConfigsFromServer().catch(() => {});
  }, 120);
}

export function getStoredCanadaDocuments(): CanadaDocumentRecord[] {
  if (typeof window !== 'undefined' && Array.isArray((window as any).__bhp_canada_documents_cache)) {
    const cached = (window as any).__bhp_canada_documents_cache.filter((d: CanadaDocumentRecord) => d && !isDemoCanadaDoc(d));
    (window as any).__bhp_canada_documents_cache = cached;
    return cached;
  }

  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CANADA_STORAGE_KEY) : null;
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((d: CanadaDocumentRecord) => d && !isDemoCanadaDoc(d));
        if (typeof window !== 'undefined') {
          (window as any).__bhp_canada_documents_cache = cleaned;
        }
        return cleaned;
      }
    }
  } catch (err) {
    console.error('Failed to read Canada documents from localStorage:', err);
  }

  // Seed default only if key has never been initialized
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CANADA_STORAGE_KEY, JSON.stringify(INITIAL_CANADA_DOCUMENTS));
    }
    if (typeof window !== 'undefined') {
      (window as any).__bhp_canada_documents_cache = INITIAL_CANADA_DOCUMENTS;
    }
  } catch (e) {
    console.error(e);
  }
  return INITIAL_CANADA_DOCUMENTS;
}

async function sanitizeAndUploadCanadaDocFiles(doc: CanadaDocumentRecord): Promise<CanadaDocumentRecord> {
  const cleanDoc: CanadaDocumentRecord = { ...doc };
  const cloudReady = isFirebaseAdminReady();

  if (cleanDoc.candidatePhotoUrl) {
    if (cleanDoc.candidatePhotoUrl.startsWith('data:')) {
      cleanDoc.candidatePhotoUrl = await uploadDataUrlDocument('candidate_photo.png', cleanDoc.candidatePhotoUrl, 'image');
    } else if (cloudReady && isPromotableLocalOrUploadUrl(cleanDoc.candidatePhotoUrl)) {
      const res = await promoteIdbUrlToFirestore(cleanDoc.candidatePhotoUrl, 'candidate_photo.png', 'image');
      cleanDoc.candidatePhotoUrl = res.url;
    }
  }

  if (cleanDoc.documentFileUrl) {
    if (cleanDoc.documentFileUrl.startsWith('data:')) {
      cleanDoc.documentFileUrl = await uploadDataUrlDocument(
        cleanDoc.documentFileName || 'Canada_Document.pdf',
        cleanDoc.documentFileUrl,
        'pdf'
      );
    } else if (cloudReady && isPromotableLocalOrUploadUrl(cleanDoc.documentFileUrl)) {
      const res = await promoteIdbUrlToFirestore(
        cleanDoc.documentFileUrl,
        cleanDoc.documentFileName || 'Canada_Document.pdf',
        'pdf'
      );
      cleanDoc.documentFileUrl = res.url;
    }
  }

  if (cleanDoc.attachedDocuments && cleanDoc.attachedDocuments.length > 0) {
    const cleanAttached = await Promise.all(
      cleanDoc.attachedDocuments.map(async (att) => {
        const fallbackSection = att.sectionTag || cleanDoc.mainTitle || 'Work Permit Documents (ওয়ার্ক পারমিট)';
        const isPdf =
          att.type === 'pdf' ||
          att.name.toLowerCase().endsWith('.pdf') ||
          Boolean(att.dataUrl && (att.dataUrl.includes('application/pdf') || att.dataUrl.includes('JVBERi')));
        const nextType: 'pdf' | 'image' | 'other' = isPdf ? 'pdf' : att.type;

        if (att.dataUrl && att.dataUrl.startsWith('data:')) {
          const uploadedUrl = await uploadDataUrlDocument(
            att.name || 'Attached_Document.pdf',
            att.dataUrl,
            nextType
          );
          return {
            ...att,
            type: nextType,
            sectionTag: fallbackSection,
            dataUrl: uploadedUrl,
          };
        }
        if (cloudReady && att.dataUrl && (isIdbPdfUrl(att.dataUrl) || isPromotableLocalOrUploadUrl(att.dataUrl))) {
          const promoted = await promoteIdbUrlToFirestore(
            att.dataUrl,
            att.name || 'Attached_Document.pdf',
            nextType
          );
          return {
            ...att,
            type: nextType,
            sectionTag: fallbackSection,
            dataUrl: promoted.url,
          };
        }
        return {
          ...att,
          type: nextType,
          sectionTag: fallbackSection,
        };
      })
    );
    cleanDoc.attachedDocuments = cleanAttached;
  }

  return cleanDoc;
}

function updateLocalCanadaCache(docs: CanadaDocumentRecord[]) {
  if (typeof window !== 'undefined') {
    (window as any).__bhp_canada_documents_cache = docs;
  }
  setLargeItem(CANADA_STORAGE_KEY, docs).catch((err) => {
    console.warn('IndexedDB save warning for canada docs:', err);
  });
  try {
    localStorage.setItem(CANADA_STORAGE_KEY, JSON.stringify(docs));
  } catch (err) {
    console.warn('LocalStorage quota reached for canada docs; preserved in IndexedDB.');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CANADA_DOCUMENTS_UPDATED_EVENT, { detail: docs }));
    window.dispatchEvent(new Event('storage'));
  }
}

export async function upsertCanadaDocumentAsync(doc: CanadaDocumentRecord): Promise<CanadaDocumentRecord[]> {
  canadaMutationEpoch += 1;
  const sanitized = {
    ...(await sanitizeAndUploadCanadaDocFiles(doc)),
    updatedAt: Date.now(),
  };
  const current = getStoredCanadaDocuments();
  const idx = current.findIndex((d) => d.id === sanitized.id);
  let nextList =
    idx !== -1
      ? current.map((d, i) => (i === idx ? { ...d, ...sanitized } : d))
      : [sanitized, ...current];

  updateLocalCanadaCache(nextList);

  let savedRemote = false;
  if (typeof window !== 'undefined') {
    if (isFirebaseAdminReady()) {
      await upsertCanadaDocToFirestore(sanitized, getStoredAdminPosts(), nextList);
      savedRemote = true;
    }

    try {
      const res = await fetch('/api/canada-documents/upsert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document: sanitized }),
      });
      if (res.ok) {
        savedRemote = true;
        const json = await res.json().catch(() => null);
        if (json && Array.isArray(json.documents)) {
          canadaMutationEpoch += 1;
          const expressMap = new Map<string, CanadaDocumentRecord>();
          nextList.forEach((d) => expressMap.set(d.id, d));
          json.documents.forEach((d: CanadaDocumentRecord) => {
            if (!d?.id || isDemoCanadaDoc(d)) return;
            const prev = expressMap.get(d.id);
            if (!prev || Number(d.updatedAt || 0) >= Number(prev.updatedAt || 0)) {
              expressMap.set(d.id, d);
            }
          });
          nextList = Array.from(expressMap.values());
          updateLocalCanadaCache(nextList);
        }
      } else if (!savedRemote && res.status !== 404) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || `Save failed (HTTP ${res.status})`);
      }
    } catch (err: any) {
      if (!savedRemote && err?.name !== 'TypeError') {
        throw err;
      }
    }
  }

  return nextList;
}

/**
 * Attach a new PDF directly to a Canada client record (works across Firestore + Express + Static hosts with zero 404 failure)
 */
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

  // Ensure data URLs / local IndexedDB URLs inside the new PDF attachment are uploaded first before saving
  let sanitizedNewDoc: AttachedDoc = { ...rawNewDoc };
  const resolvedAttType =
    sanitizedNewDoc.type === 'image' || sanitizedNewDoc.type === 'other' ? sanitizedNewDoc.type : 'pdf';
  if (sanitizedNewDoc.dataUrl && sanitizedNewDoc.dataUrl.startsWith('data:')) {
    const uploadedUrl = await uploadDataUrlDocument(
      sanitizedNewDoc.name || 'Attached_Document.pdf',
      sanitizedNewDoc.dataUrl,
      resolvedAttType
    );
    sanitizedNewDoc = { ...sanitizedNewDoc, dataUrl: uploadedUrl };
  } else if (
    isFirebaseAdminReady() &&
    sanitizedNewDoc.dataUrl &&
    (isIdbPdfUrl(sanitizedNewDoc.dataUrl) || isPromotableLocalOrUploadUrl(sanitizedNewDoc.dataUrl))
  ) {
    const promoted = await promoteIdbUrlToFirestore(
      sanitizedNewDoc.dataUrl,
      sanitizedNewDoc.name || 'Attached_Document.pdf',
      resolvedAttType
    );
    sanitizedNewDoc = { ...sanitizedNewDoc, dataUrl: promoted.url };
  }

  const cleanFullDocument = fullDocument ? await sanitizeAndUploadCanadaDocFiles(fullDocument) : undefined;

  const current = getStoredCanadaDocuments();
  let targetIdx = current.findIndex((d) => d.id === docId);
  if (targetIdx === -1 && cleanFullDocument) {
    current.unshift(cleanFullDocument);
    targetIdx = 0;
  }

  let updatedRecord: CanadaDocumentRecord | null = null;
  let nextList = [...current];
  if (targetIdx !== -1) {
    const existing = await sanitizeAndUploadCanadaDocFiles(current[targetIdx]);
    const existingAttached = Array.isArray(existing.attachedDocuments) ? [...existing.attachedDocuments] : [];
    if (sanitizedNewDoc.isPrimary) {
      existingAttached.forEach((d) => {
        d.isPrimary = false;
      });
    }
    const filtered = existingAttached.filter((d) => d.id !== sanitizedNewDoc.id);
    const orderedAttached = sanitizedNewDoc.isPrimary
      ? [sanitizedNewDoc, ...filtered]
      : [...filtered, sanitizedNewDoc];
    updatedRecord = {
      ...existing,
      attachedDocuments: orderedAttached,
      documentFileName:
        sanitizedNewDoc.isPrimary || !existing.documentFileUrl ? sanitizedNewDoc.name : existing.documentFileName,
      documentFileUrl:
        sanitizedNewDoc.isPrimary || !existing.documentFileUrl ? sanitizedNewDoc.dataUrl : existing.documentFileUrl,
      updatedAt: Date.now(),
    };
    nextList = current.map((d, i) => (i === targetIdx ? updatedRecord! : d));
    updateLocalCanadaCache(nextList);
  }

  let savedRemote = false;
  if (isFirebaseAdminReady() && updatedRecord) {
    await upsertCanadaDocToFirestore(updatedRecord, getStoredAdminPosts(), nextList);
    savedRemote = true;
  }

  try {
    const addRes = await fetch('/api/canada-documents/add-attached-doc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        docId,
        referenceNo,
        candidateName,
        passportNumber,
        fullDocument: updatedRecord || cleanFullDocument,
        doc: sanitizedNewDoc,
      }),
    });
    const addJson = await addRes.json().catch(() => ({}));
    if (addRes.ok && Array.isArray(addJson.documents)) {
      canadaMutationEpoch += 1;
      nextList = addJson.documents;
      updateLocalCanadaCache(nextList);
      savedRemote = true;
    } else if (!savedRemote && !addRes.ok && addRes.status !== 404) {
      throw new Error(addJson?.error || `Database save failed (HTTP ${addRes.status})`);
    }
  } catch (err: any) {
    if (!savedRemote && err?.name !== 'TypeError') {
      throw err;
    }
  }

  return nextList;
}

export async function saveCanadaDocumentsAsync(docs: CanadaDocumentRecord[]): Promise<boolean> {
  canadaMutationEpoch += 1;
  const sanitizedDocs = await Promise.all(docs.map(sanitizeAndUploadCanadaDocFiles));
  updateLocalCanadaCache(sanitizedDocs);

  if (typeof window !== 'undefined') {
    if (isFirebaseAdminReady()) {
      const allPosts = getStoredAdminPosts();
      Promise.allSettled(
        sanitizedDocs.map((d) => upsertCanadaDocToFirestore(d, allPosts, sanitizedDocs))
      ).catch(() => {});
    }

    try {
      const res = await fetch('/api/canada-documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedDocs),
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.documents)) {
          canadaMutationEpoch += 1;
          updateLocalCanadaCache(json.documents);
        }
      }
      return res.ok || isFirebaseAdminReady();
    } catch (err) {
      console.warn('Failed to push Canada documents to server API:', err);
      return isFirebaseAdminReady();
    }
  }
  return true;
}

export function saveCanadaDocuments(docs: CanadaDocumentRecord[]): void {
  saveCanadaDocumentsAsync(docs).catch((err) => {
    console.warn('Background server push error for canada docs:', err);
  });
}

export async function deleteAllCanadaDocumentsAsync(): Promise<void> {
  canadaMutationEpoch += 1;
  updateLocalCanadaCache([]);
  if (typeof window !== 'undefined') {
    if (isFirebaseAdminReady()) {
      await deleteAllCanadaDocsFromFirestore(getStoredAdminPosts()).catch((err) =>
        console.warn('Firestore delete all canada docs note:', err)
      );
    }
    try {
      await fetch('/api/canada-documents/delete-all', { method: 'POST' });
    } catch (err) {
      console.warn('Failed to delete all canada docs on server:', err);
    }
  }
}

export function deleteAllCanadaDocuments(): void {
  deleteAllCanadaDocumentsAsync().catch((err) => {
    console.warn('Background delete all canada docs error:', err);
  });
}

export function addCanadaDocument(doc: Omit<CanadaDocumentRecord, 'id' | 'createdAt'>): CanadaDocumentRecord {
  const newRecord: CanadaDocumentRecord = {
    ...doc,
    id: `ca-doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  upsertCanadaDocumentAsync(newRecord).catch(console.error);
  return newRecord;
}

export function updateCanadaDocument(id: string, updates: Partial<CanadaDocumentRecord>): CanadaDocumentRecord | null {
  const current = getStoredCanadaDocuments();
  const index = current.findIndex((d) => d.id === id);
  if (index === -1) return null;
  const updatedRecord = { ...current[index], ...updates };
  upsertCanadaDocumentAsync(updatedRecord).catch(console.error);
  return updatedRecord;
}

export async function deleteCanadaDocumentAsync(id: string): Promise<CanadaDocumentRecord[]> {
  canadaMutationEpoch += 1;
  const current = getStoredCanadaDocuments();
  const targetDoc = current.find((d) => d.id === id);
  const filtered = current.filter((d) => d.id !== id);
  updateLocalCanadaCache(filtered);

  if (typeof window !== 'undefined') {
    if (isFirebaseAdminReady()) {
      await deleteCanadaDocFromFirestore(id, targetDoc, getStoredAdminPosts(), filtered).catch((err) =>
        console.warn('Firestore delete Canada doc note:', err)
      );
    }

    try {
      const res = await fetch(`/api/canada-documents/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.documents)) {
          canadaMutationEpoch += 1;
          updateLocalCanadaCache(json.documents);
          return json.documents;
        }
      }
    } catch (err) {
      console.warn('Server delete canada doc error:', err);
    }
  }
  return filtered;
}

export function deleteCanadaDocument(id: string): boolean {
  const current = getStoredCanadaDocuments();
  const exists = current.some((d) => d.id === id);
  deleteCanadaDocumentAsync(id).catch(console.error);
  return exists;
}

export function resetCanadaDocuments(): void {
  saveCanadaDocuments(INITIAL_CANADA_DOCUMENTS);
}

/**
 * Searches across Canada documents using query term matching against any key
 */
export function searchCanadaDocument(
  query: string,
  categoryType?: CanadaMenuItemConfig['id']
): CanadaDocumentRecord | null {
  const clean = query.trim().toLowerCase().replace(/[-\s_./#:]/g, '');
  if (!clean) return null;

  const docs = getStoredCanadaDocuments();

  // If a category was specified, try matching within that category first
  if (categoryType) {
    const catDocs = docs.filter((d) => d.categoryType === categoryType);
    for (const d of catDocs) {
      if (matchesCanadaRecord(d, clean, query)) {
        return d;
      }
    }
  }

  // Fallback: search all records
  for (const d of docs) {
    if (matchesCanadaRecord(d, clean, query)) {
      return d;
    }
  }

  return null;
}

function matchesCanadaRecord(d: CanadaDocumentRecord, clean: string, rawQuery: string): boolean {
  const digitsQuery = clean.replace(/\D/g, '');

  const matchesField = (val?: string) => {
    if (!val) return false;
    const cleanVal = val.toLowerCase().replace(/[-\s_./#:]/g, '');
    if (cleanVal.includes(clean) || clean.includes(cleanVal)) {
      return true;
    }
    if (digitsQuery && digitsQuery.length >= 3) {
      const valDigits = cleanVal.replace(/\D/g, '');
      if (valDigits && (valDigits === digitsQuery || valDigits.includes(digitsQuery) || digitsQuery.includes(valDigits))) {
        return true;
      }
    }
    return false;
  };

  return (
    matchesField(d.tinOrRef) ||
    matchesField(d.idNumber) ||
    matchesField(d.verificationIdNo) ||
    matchesField(d.transitionIdNo) ||
    matchesField(d.referenceNo) ||
    matchesField(d.officialDocNumber) ||
    matchesField(d.lmiaNumber) ||
    matchesField(d.passportNumber) ||
    matchesField(d.id) ||
    matchesField(d.mainTitle) ||
    matchesField(d.subMenu) ||
    (Boolean(d.candidateName) && (
      d.candidateName.toLowerCase().includes(rawQuery.toLowerCase()) ||
      d.candidateName.toLowerCase().replace(/[-\s_./#:]/g, '').includes(clean)
    ))
  );
}

// ==========================================
// Canada 3-Line Menu Categories (Right Drawer)
// ==========================================

export const CANADA_MENU_CONFIGS_KEY = 'bhp_canada_menu_configs_v2';
export const CANADA_MENU_CONFIGS_UPDATED_EVENT = 'bhp_canada_menu_configs_updated';

export function getStoredCanadaMenuConfigs(): CanadaMenuItemConfig[] {
  try {
    const raw = localStorage.getItem(CANADA_MENU_CONFIGS_KEY);
    if (!raw) {
      localStorage.setItem(CANADA_MENU_CONFIGS_KEY, JSON.stringify(CANADA_MENU_CONFIGS));
      return CANADA_MENU_CONFIGS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch (err) {
    console.warn('Failed to parse stored canada menu configs:', err);
  }
  return CANADA_MENU_CONFIGS;
}

let canadaMenuMutationEpoch = 0;
const CANADA_MENU_DIRTY_KEY = 'bhp_canada_menu_configs_dirty_v1';

export async function syncCanadaMenuConfigsFromServer(): Promise<CanadaMenuItemConfig[]> {
  if (typeof window === 'undefined') return getStoredCanadaMenuConfigs();
  const startEpoch = canadaMenuMutationEpoch;
  let expressSynced = false;

  try {
    const res = await fetch('/api/canada-menu-items', { cache: 'no-store' });
    if (canadaMenuMutationEpoch !== startEpoch) {
      return getStoredCanadaMenuConfigs();
    }
    if (res.ok) {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/json')) {
        const data = await res.json();
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          expressSynced = true;
          localStorage.removeItem(CANADA_MENU_DIRTY_KEY);
          const nextJson = JSON.stringify(data.items);
          if (localStorage.getItem(CANADA_MENU_CONFIGS_KEY) !== nextJson) {
            localStorage.setItem(CANADA_MENU_CONFIGS_KEY, nextJson);
            window.dispatchEvent(new CustomEvent(CANADA_MENU_CONFIGS_UPDATED_EVENT, { detail: data.items }));
          }
          return data.items;
        }
      }
    }
  } catch (err) {
    console.warn('Network sync for canada menu items skipped:', err);
  }

  // On static hosts / unreachable Express, pull cloud menu configs unless unsynced local edits exist
  if (!expressSynced && localStorage.getItem(CANADA_MENU_DIRTY_KEY) !== '1') {
    try {
      const cloudMenu = await fetchMenuConfigFromFirestore<CanadaMenuItemConfig>('canada_menu');
      if (canadaMenuMutationEpoch === startEpoch && cloudMenu && cloudMenu.length > 0) {
        const nextJson = JSON.stringify(cloudMenu);
        if (localStorage.getItem(CANADA_MENU_CONFIGS_KEY) !== nextJson) {
          localStorage.setItem(CANADA_MENU_CONFIGS_KEY, nextJson);
          window.dispatchEvent(new CustomEvent(CANADA_MENU_CONFIGS_UPDATED_EVENT, { detail: cloudMenu }));
        }
        return cloudMenu;
      }
    } catch (_) {}
  }

  return getStoredCanadaMenuConfigs();
}

export function saveStoredCanadaMenuConfigs(configs: CanadaMenuItemConfig[]): void {
  canadaMenuMutationEpoch += 1;
  try {
    localStorage.setItem(CANADA_MENU_CONFIGS_KEY, JSON.stringify(configs));
    localStorage.setItem(CANADA_MENU_DIRTY_KEY, '1');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(CANADA_MENU_CONFIGS_UPDATED_EVENT, { detail: configs }));
      if (isFirebaseAdminReady()) {
        saveMenuConfigToFirestore('canada_menu', configs)
          .then(() => {
            localStorage.removeItem(CANADA_MENU_DIRTY_KEY);
          })
          .catch((err) => console.warn('Firestore save canada menu note:', err));
      }
      fetch('/api/canada-menu-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(configs),
      })
        .then((res) => {
          canadaMenuMutationEpoch += 1;
          if (res.ok) {
            localStorage.removeItem(CANADA_MENU_DIRTY_KEY);
          }
        })
        .catch((err) => console.warn('Failed to push canada menu items to server:', err));
    }
  } catch (err) {
    console.error('Failed to save canada menu configs to localStorage:', err);
  }
}

export function addStoredCanadaMenuConfig(newConfig: Omit<CanadaMenuItemConfig, 'id'> & { id?: string }): CanadaMenuItemConfig {
  const current = getStoredCanadaMenuConfigs();
  const id = newConfig.id?.trim() || `ca-cat-${Date.now()}`;
  const config: CanadaMenuItemConfig = {
    ...newConfig,
    id,
  };
  const updated = [...current, config];
  saveStoredCanadaMenuConfigs(updated);
  return config;
}

export function updateStoredCanadaMenuConfig(id: string, updates: Partial<CanadaMenuItemConfig>): boolean {
  const current = getStoredCanadaMenuConfigs();
  const idx = current.findIndex((c) => c.id === id);
  if (idx === -1) return false;

  const updated = current.map((item, i) => (i === idx ? { ...item, ...updates } : item));
  saveStoredCanadaMenuConfigs(updated);
  return true;
}

export function deleteStoredCanadaMenuConfig(id: string): boolean {
  const current = getStoredCanadaMenuConfigs();
  const filtered = current.filter((c) => c.id !== id);
  if (filtered.length === current.length) return false;

  saveStoredCanadaMenuConfigs(filtered);
  return true;
}

export function resetStoredCanadaMenuConfigs(): CanadaMenuItemConfig[] {
  saveStoredCanadaMenuConfigs(CANADA_MENU_CONFIGS);
  return CANADA_MENU_CONFIGS;
}

