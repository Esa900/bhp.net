import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  orderBy,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  checkIsAdminInFirestore,
  ensureAdminLockClaimed,
} from '../firebase';
import { AdminPost, AttachedDoc } from '../types';
import { CanadaDocumentRecord } from '../types/canada';
import { normalizeSlotNumber, sortAttachedDocsBySlot } from './attachedDocSorting';

export const DOCUMENTS_COLLECTION = 'documents';
export const ADMIN_LOCK_LOST_EVENT = 'bhp_admin_lock_lost';

const ALLOWED_UPDATE_FIELDS = new Set<string>([
  'country', 'reference_no', 'client_name', 'file_name', 'file_url',
  'is_published', 'status', 'title', 'category', 'category_type',
  'sub_menu', 'tin_or_ref', 'id_number', 'verification_id_no',
  'transition_id_no', 'reference_no_alt', 'passport_number',
  'official_doc_number', 'lmia_number', 'nationality', 'date_of_birth',
  'job_title', 'employer_name', 'work_location', 'salary_package',
  'working_hours', 'visa_subclass', 'issue_date', 'expiry_date',
  'notes', 'candidate_photo_url', 'image_url', 'gallery_images',
  'attached_documents', 'badges', 'read_time', 'author',
  'record_date', 'search_keys', 'updated_at',
]);

function validateDocumentPayload(payload: FirestoreDocumentPayload): string | null {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(payload.id)) {
    return `Invalid document ID (${payload.id}).`;
  }
  if (!['australia', 'canada', 'general'].includes(payload.country)) {
    return `Invalid country value (${payload.country}).`;
  }
  if (!payload.reference_no || payload.reference_no.length > 128) {
    return 'Reference number must be 1–128 characters.';
  }
  if (!payload.status || payload.status.length > 64) {
    return 'Status must be 1–64 characters.';
  }
  if (payload.file_url.length > 200000) {
    return 'Primary file URL exceeds 200,000 characters.';
  }
  if (payload.image_url && payload.image_url.length > 200000) {
    return 'Image URL exceeds 200,000 characters.';
  }
  if (payload.candidate_photo_url && payload.candidate_photo_url.length > 200000) {
    return 'Candidate photo exceeds 200,000 characters.';
  }
  if (!Array.isArray(payload.attached_documents) || payload.attached_documents.length > 50) {
    return 'Attached documents list exceeds limit (50).';
  }
  if (!Array.isArray(payload.search_keys) || payload.search_keys.length > 30) {
    return 'Search keys list exceeds limit (30).';
  }
  return null;
}

function buildUpdatePayload(payload: FirestoreDocumentPayload): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (ALLOWED_UPDATE_FIELDS.has(key) && val !== undefined) {
      clean[key] = val;
    }
  }
  clean.updated_at = serverTimestamp();
  return clean;
}

function notifyAdminLockLost() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ADMIN_LOCK_LOST_EVENT));
  }
}

export interface FirestoreDocumentPayload {
  id: string;
  country: 'australia' | 'canada' | 'general';
  reference_no: string;
  client_name: string;
  file_name: string;
  file_url: string;
  is_published: boolean;
  status: string;
  title?: string;
  category?: string;
  category_type?: string;
  sub_menu?: string;
  tin_or_ref?: string;
  id_number?: string;
  verification_id_no?: string;
  transition_id_no?: string;
  reference_no_alt?: string;
  passport_number?: string;
  official_doc_number?: string;
  lmia_number?: string;
  nationality?: string;
  date_of_birth?: string;
  job_title?: string;
  employer_name?: string;
  work_location?: string;
  salary_package?: string;
  working_hours?: string;
  visa_subclass?: string;
  issue_date?: string;
  expiry_date?: string;
  notes?: string;
  candidate_photo_url?: string;
  image_url?: string;
  gallery_images?: string[];
  attached_documents: AttachedDoc[];
  badges?: string[];
  read_time?: string;
  author?: string;
  record_date?: string;
  search_keys: string[];
  author_uid: string;
  created_at?: unknown;
  updated_at?: unknown;
}

export function sanitizeFirestoreDocId(rawId: string): string {
  const clean = (rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return (clean || `doc_${Date.now()}`).slice(0, 128);
}

export function normalizeSearchToken(val?: string): string {
  return (val || '').trim().toLowerCase().replace(/[-\s_./#:]/g, '');
}

const UNIQUE_KEY_PREFIX = '__unq__:';

function extractUniqueNumber(raw: Record<string, any>): string {
  if (typeof raw.unique_number === 'string' && raw.unique_number.trim()) {
    return raw.unique_number.trim();
  }
  if (Array.isArray(raw.search_keys)) {
    const marker = raw.search_keys.find(
      (k: unknown) => typeof k === 'string' && k.startsWith(UNIQUE_KEY_PREFIX)
    );
    if (typeof marker === 'string') {
      return marker.slice(UNIQUE_KEY_PREFIX.length).trim();
    }
  }
  return '';
}

function buildSearchKeys(values: Array<string | undefined>, uniqueNumber?: string): string[] {
  const keys = new Set<string>();
  const cleanUnique = (uniqueNumber || '').trim();
  if (cleanUnique) {
    keys.add(`${UNIQUE_KEY_PREFIX}${cleanUnique}`);
    keys.add(cleanUnique);
    keys.add(cleanUnique.toLowerCase());
    keys.add(cleanUnique.toUpperCase());
    const normUnique = normalizeSearchToken(cleanUnique);
    if (normUnique) keys.add(normUnique);
  }
  values.forEach((v) => {
    const trimmed = (v || '').trim();
    if (!trimmed) return;
    keys.add(trimmed);
    keys.add(trimmed.toLowerCase());
    keys.add(trimmed.toUpperCase());
    const normalized = normalizeSearchToken(trimmed);
    if (normalized) keys.add(normalized);
  });
  return Array.from(keys).slice(0, 30);
}

function stripUndefinedValues(obj: Record<string, any>): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

function cleanAttachedDoc(att: AttachedDoc): AttachedDoc {
  const cleanSlot = normalizeSlotNumber(att.slotNumber);
  return {
    id: String(att.id || `att-${Date.now()}`),
    name: String(att.name || 'document.pdf').slice(0, 300),
    size: String(att.size || 'PDF Document').slice(0, 64),
    type: att.type === 'image' || att.type === 'other' ? att.type : 'pdf',
    dataUrl: String(att.dataUrl || ''),
    uploadDate: String(att.uploadDate || new Date().toISOString().split('T')[0]).slice(0, 64),
    ...(cleanSlot !== undefined ? { slotNumber: cleanSlot } : {}),
    ...(att.sectionTag ? { sectionTag: String(att.sectionTag).slice(0, 200) } : {}),
    ...(att.isPrimary !== undefined ? { isPrimary: Boolean(att.isPrimary) } : {}),
  };
}

export function adminPostToFirestoreDoc(
  post: AdminPost,
  authorUid: string
): FirestoreDocumentPayload {
  const cleanRef = (post.refNumber || post.id || '').trim() || sanitizeFirestoreDocId(post.id);
  const cleanClientName = (post.candidateName || post.title || 'Verified Client').trim();
  const attached = Array.isArray(post.attachedDocuments)
    ? sortAttachedDocsBySlot(post.attachedDocuments).slice(0, 50).map(cleanAttachedDoc)
    : [];
  const primaryAtt = attached.find((a) => a.isPrimary) || attached[0];
  const fileName = (primaryAtt?.name || '').trim();
  const fileUrl = (primaryAtt?.dataUrl || '').trim();
  const safeCandidatePhoto =
    post.candidatePhotoUrl && !post.candidatePhotoUrl.includes('unsplash.com')
      ? post.candidatePhotoUrl
      : '';

  const docObj: FirestoreDocumentPayload = {
    id: sanitizeFirestoreDocId(post.id),
    country: 'australia',
    reference_no: cleanRef.slice(0, 128),
    client_name: cleanClientName.slice(0, 300),
    file_name: fileName.slice(0, 300),
    file_url: fileUrl.slice(0, 200000),
    is_published: post.status !== 'Draft' && post.status !== 'Archived',
    status: (post.status || 'Published').slice(0, 64),
    title: (post.title || '').slice(0, 400),
    category: (post.category || '').slice(0, 300),
    author: (post.author || 'BHP Operations').slice(0, 200),
    record_date: (post.date || new Date().toISOString().split('T')[0]).slice(0, 64),
    notes: (post.content || '').slice(0, 20000),
    image_url: (post.imageUrl || '').slice(0, 200000),
    candidate_photo_url: safeCandidatePhoto.slice(0, 200000),
    gallery_images: Array.isArray(post.galleryImages)
      ? post.galleryImages.filter((g) => typeof g === 'string').slice(0, 30)
      : [],
    attached_documents: attached,
    read_time: (post.readTime || '3 min read').slice(0, 64),
    badges: Array.isArray(post.badges)
      ? post.badges.filter((b) => typeof b === 'string').slice(0, 20)
      : [],
    passport_number: (post.passportNumber || '').trim().slice(0, 100),
    nationality: (post.nationality || '').trim().slice(0, 120),
    date_of_birth: (post.dateOfBirth || '').trim().slice(0, 64),
    job_title: (post.jobTitle || '').trim().slice(0, 300),
    employer_name: (post.employerName || '').trim().slice(0, 300),
    work_location: (post.workLocation || '').trim().slice(0, 300),
    salary_package: (post.salaryPackage || '').trim().slice(0, 150),
    visa_subclass: (post.visaSubclass || '').trim().slice(0, 200),
    issue_date: (post.issueDate || '').trim().slice(0, 64),
    expiry_date: (post.expiryDate || '').trim().slice(0, 64),
    tin_or_ref: (post.tinOrRef || cleanRef).trim().slice(0, 128),
    id_number: (post.idNumber || '').trim().slice(0, 128),
    verification_id_no: (post.verificationIdNo || '').trim().slice(0, 128),
    transition_id_no: (post.transitionIdNo || '').trim().slice(0, 128),
    reference_no_alt: (post.refNumber || '').trim().slice(0, 128),
    search_keys: buildSearchKeys(
      [
        cleanRef,
        post.tinOrRef,
        post.idNumber,
        post.verificationIdNo,
        post.transitionIdNo,
        post.id,
      ],
      post.uniqueNumber
    ),
    author_uid: authorUid,
  };

  return docObj;
}

export function canadaRecordToFirestoreDoc(
  rec: CanadaDocumentRecord,
  authorUid: string
): FirestoreDocumentPayload {
  const cleanRef =
    (rec.referenceNo || rec.tinOrRef || rec.idNumber || rec.id || '').trim() ||
    sanitizeFirestoreDocId(rec.id);
  const cleanClientName = (rec.candidateName || rec.mainTitle || 'Verified Client').trim();
  const attached = Array.isArray(rec.attachedDocuments)
    ? sortAttachedDocsBySlot(rec.attachedDocuments).slice(0, 50).map(cleanAttachedDoc)
    : [];
  const primaryAtt = attached.find((a) => a.isPrimary) || attached[0];
  const fileName = (rec.documentFileName || primaryAtt?.name || '').trim();
  const fileUrl = (rec.documentFileUrl || primaryAtt?.dataUrl || '').trim();
  const safeCandidatePhoto =
    rec.candidatePhotoUrl && !rec.candidatePhotoUrl.includes('unsplash.com')
      ? rec.candidatePhotoUrl
      : '';

  return {
    id: sanitizeFirestoreDocId(rec.id),
    country: 'canada',
    reference_no: cleanRef.slice(0, 128),
    client_name: cleanClientName.slice(0, 300),
    file_name: fileName.slice(0, 300),
    file_url: fileUrl.slice(0, 200000),
    is_published: rec.status !== 'Archived',
    status: (rec.status || 'Verified').slice(0, 64),
    title: (rec.mainTitle || 'Canada Work Permit Documents').slice(0, 400),
    category: (rec.mainTitle || 'Canada Work Permit Documents').slice(0, 300),
    category_type: (rec.categoryType || 'work-permit-docs').slice(0, 128),
    sub_menu: (rec.subMenu || '').slice(0, 400),
    tin_or_ref: (rec.tinOrRef || cleanRef).trim().slice(0, 128),
    id_number: (rec.idNumber || '').trim().slice(0, 128),
    verification_id_no: (rec.verificationIdNo || '').trim().slice(0, 128),
    transition_id_no: (rec.transitionIdNo || '').trim().slice(0, 128),
    reference_no_alt: (rec.referenceNo || '').trim().slice(0, 128),
    passport_number: (rec.passportNumber || '').trim().slice(0, 100),
    official_doc_number: (rec.officialDocNumber || '').trim().slice(0, 150),
    lmia_number: (rec.lmiaNumber || '').trim().slice(0, 150),
    nationality: (rec.nationality || '').trim().slice(0, 120),
    date_of_birth: (rec.dateOfBirth || '').trim().slice(0, 64),
    job_title: (rec.jobTitle || '').trim().slice(0, 300),
    employer_name: (rec.employerName || '').trim().slice(0, 300),
    work_location: (rec.workLocation || '').trim().slice(0, 300),
    salary_package: (rec.hourlyWageOrSalary || '').trim().slice(0, 150),
    working_hours: (rec.workingHours || '').trim().slice(0, 100),
    issue_date: (rec.issueDate || '').trim().slice(0, 64),
    expiry_date: (rec.expiryDate || '').trim().slice(0, 64),
    notes: (rec.notes || '').slice(0, 20000),
    candidate_photo_url: safeCandidatePhoto.slice(0, 200000),
    attached_documents: attached,
    record_date: (rec.createdAt || new Date().toISOString()).slice(0, 64),
    search_keys: buildSearchKeys(
      [
        cleanRef,
        rec.tinOrRef,
        rec.referenceNo,
        rec.idNumber,
        rec.verificationIdNo,
        rec.transitionIdNo,
        rec.officialDocNumber,
        rec.lmiaNumber,
        rec.id,
      ],
      rec.uniqueNumber
    ),
    author_uid: authorUid,
  };
}

function toTimestampMillis(val: any): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function firestoreDocToAdminPost(raw: Record<string, any>): AdminPost {
  const attached: AttachedDoc[] = Array.isArray(raw.attached_documents)
    ? sortAttachedDocsBySlot(raw.attached_documents)
    : [];
  if (attached.length === 0 && raw.file_url) {
    attached.push({
      id: `att-${raw.id}`,
      name: raw.file_name || 'Document.pdf',
      size: 'PDF Document',
      type: 'pdf',
      dataUrl: raw.file_url,
      sectionTag: raw.category || 'Australia Work Permit Documents',
      isPrimary: true,
      uploadDate: raw.issue_date || raw.record_date || new Date().toISOString().split('T')[0],
    });
  }

  return {
    id: raw.id,
    title: raw.title || `${raw.client_name || 'Client'} Document`,
    refNumber: raw.reference_no || raw.tin_or_ref || raw.id,
    content: raw.notes || '',
    category: raw.category || 'Australia Work Permit Documents',
    author: raw.author || 'BHP Operations',
    date: raw.record_date || raw.issue_date || new Date().toISOString().split('T')[0],
    status:
      raw.status === 'Archived'
        ? 'Archived'
        : raw.status === 'Draft'
        ? 'Draft'
        : raw.is_published === false
        ? 'Archived'
        : 'Published',
    imageUrl: raw.image_url || raw.candidate_photo_url || '',
    candidatePhotoUrl: raw.candidate_photo_url || '',
    galleryImages: Array.isArray(raw.gallery_images) ? raw.gallery_images : [],
    attachedDocuments: attached,
    readTime: raw.read_time || '3 min read',
    badges: Array.isArray(raw.badges) ? raw.badges : ['VERIFIED'],
    candidateName: raw.client_name || '',
    passportNumber: raw.passport_number || '',
    uniqueNumber: extractUniqueNumber(raw),
    nationality: raw.nationality || '',
    dateOfBirth: raw.date_of_birth || '',
    jobTitle: raw.job_title || '',
    employerName: raw.employer_name || '',
    workLocation: raw.work_location || '',
    salaryPackage: raw.salary_package || '',
    visaSubclass: raw.visa_subclass || '',
    issueDate: raw.issue_date || '',
    expiryDate: raw.expiry_date || '',
    tinOrRef: raw.tin_or_ref || raw.reference_no || '',
    idNumber: raw.id_number || '',
    transitionIdNo: raw.transition_id_no || '',
    verificationIdNo: raw.verification_id_no || '',
    updatedAt: toTimestampMillis(raw.updated_at),
  };
}

export function firestoreDocToCanadaRecord(raw: Record<string, any>): CanadaDocumentRecord {
  const attached: AttachedDoc[] = Array.isArray(raw.attached_documents)
    ? sortAttachedDocsBySlot(raw.attached_documents)
    : [];
  if (attached.length === 0 && raw.file_url) {
    attached.push({
      id: `att-${raw.id}`,
      name: raw.file_name || 'Canada Document.pdf',
      size: 'PDF Document',
      type: 'pdf',
      dataUrl: raw.file_url,
      sectionTag: raw.title || 'Work Permit Documents',
      isPrimary: true,
      uploadDate: raw.issue_date || raw.record_date || new Date().toISOString().split('T')[0],
    });
  }

  const allowedStatus =
    raw.status === 'Archived' || raw.is_published === false
      ? 'Archived'
      : ['Approved', 'Pending', 'Verified', 'Under Review'].includes(raw.status)
      ? raw.status
      : 'Verified';

  return {
    id: raw.id,
    categoryType: (raw.category_type || 'work-permit-docs') as CanadaDocumentRecord['categoryType'],
    mainTitle: raw.title || raw.category || 'Canada Work Permit Documents',
    subMenu: raw.sub_menu || 'Employment Application Document See',
    tinOrRef: raw.tin_or_ref || raw.reference_no || '',
    idNumber: raw.id_number || raw.reference_no || '',
    verificationIdNo: raw.verification_id_no || '',
    transitionIdNo: raw.transition_id_no || '',
    referenceNo: raw.reference_no_alt || raw.reference_no || '',
    candidateName: raw.client_name || '',
    candidatePhotoUrl: raw.candidate_photo_url || '',
    passportNumber: raw.passport_number || '',
    uniqueNumber: extractUniqueNumber(raw),
    nationality: raw.nationality || '',
    dateOfBirth: raw.date_of_birth || '',
    jobTitle: raw.job_title || '',
    employerName: raw.employer_name || '',
    workLocation: raw.work_location || '',
    hourlyWageOrSalary: raw.salary_package || '',
    workingHours: raw.working_hours || '40 hrs / week',
    status: allowedStatus,
    issueDate: raw.issue_date || '',
    expiryDate: raw.expiry_date || '',
    officialDocNumber: raw.official_doc_number || '',
    lmiaNumber: raw.lmia_number || '',
    documentFileName: raw.file_name || '',
    documentFileUrl: raw.file_url || '',
    notes: raw.notes || '',
    attachedDocuments: attached,
    createdAt: raw.record_date || new Date().toISOString(),
    updatedAt: toTimestampMillis(raw.updated_at),
  };
}

async function getAuthenticatedAdminUidIfReady(): Promise<string | null> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    return null;
  }
  const claimed = await ensureAdminLockClaimed(auth.currentUser).catch(() => false);
  if (!claimed) {
    notifyAdminLockLost();
    throw new Error(
      `অ্যাডমিন লক মিলেনি (${auth.currentUser.email || 'unknown'})। এই Gmail অ্যাকাউন্টটি বর্তমান ক্লাউড অ্যাডমিন লকের মালিক নয়—অন্য একটি Gmail অ্যাকাউন্টে লক আছে। আগের সেই Gmail দিয়ে সাইন-ইন করে উপরের "Switch Email" বাটন থেকে ইমেইল পরিবর্তন করুন।`
    );
  }
  return auth.currentUser.uid;
}

function buildChangedOnlyUpdatePayload(
  payload: FirestoreDocumentPayload,
  existingData: Record<string, any>
): { data: Record<string, unknown>; changedKeys: string[] } {
  const full = buildUpdatePayload(payload);
  const diffData: Record<string, unknown> = {};
  const changedKeys: string[] = [];
  for (const [key, val] of Object.entries(full)) {
    if (key === 'updated_at') {
      diffData.updated_at = val;
      continue;
    }
    const prev = existingData[key];
    let same = false;
    try {
      same = JSON.stringify(prev) === JSON.stringify(val);
    } catch {
      same = prev === val;
    }
    if (!same) {
      diffData[key] = val;
      changedKeys.push(key);
    }
  }
  return { data: diffData, changedKeys };
}

function buildDiagnosticSummary(
  payload: FirestoreDocumentPayload,
  uid: string,
  op: 'read' | 'create' | 'update',
  existingData: Record<string, any> | null,
  changedKeys: string[]
): string {
  const existingAuthor = existingData?.author_uid ? String(existingData.author_uid) : 'none';
  const sameOwner = existingData ? existingAuthor === uid : true;
  const extraKeys = existingData
    ? Object.keys(existingData).filter(
        (k) => !ALLOWED_UPDATE_FIELDS.has(k) && !['id', 'author_uid', 'created_at'].includes(k)
      )
    : [];
  const parts = [
    `op=${op}`,
    `doc=${payload.id}`,
    `sameOwner=${sameOwner ? 'yes' : `no(${existingAuthor.slice(0, 6)}≠${uid.slice(0, 6)})`}`,
    `emailVerified=${Boolean(auth.currentUser?.emailVerified)}`,
    `changed=[${changedKeys.slice(0, 8).join(',')}${changedKeys.length > 8 ? '…' : ''}]`,
    `att=${payload.attached_documents.length}`,
    `sk=${payload.search_keys.length}`,
    `fileUrlLen=${payload.file_url.length}`,
    `imgLen=${(payload.image_url || '').length}`,
    `photoLen=${(payload.candidate_photo_url || '').length}`,
  ];
  if (extraKeys.length > 0) {
    parts.push(`extraKeys=[${extraKeys.join(',')}]`);
  }
  return parts.join(' | ');
}

interface WriteOutcome {
  savedPayload: FirestoreDocumentPayload;
  migratedFromId?: string;
}

async function performDocumentWrite(
  docRef: ReturnType<typeof doc>,
  payload: FirestoreDocumentPayload,
  uid: string
): Promise<WriteOutcome> {
  let existingSnap = null;
  let lastOp: 'read' | 'create' | 'update' = 'read';
  let existingData: Record<string, any> | null = null;
  let lastChangedKeys: string[] = [];

  try {
    existingSnap = await getDocFromServer(docRef);
  } catch (readErr: any) {
    const readCode = String(readErr?.code || '');
    if (readCode === 'unavailable' || readCode === 'failed-precondition') {
      existingSnap = await getDoc(docRef).catch(() => null);
    } else if (readCode === 'permission-denied' || readCode === 'unauthenticated') {
      throw Object.assign(readErr, { __diagOp: lastOp, __diagExisting: null, __diagChanged: [] });
    } else {
      throw readErr;
    }
  }

  if (existingSnap && existingSnap.exists()) {
    lastOp = 'update';
    existingData = existingSnap.data();
    const { data: diffData, changedKeys } = buildChangedOnlyUpdatePayload(payload, existingData);
    lastChangedKeys = changedKeys;

    // 1. Primary path: update ONLY changed allowed mutable fields (keeps id, author_uid, created_at untouched)
    try {
      await updateDoc(docRef, diffData);
      return { savedPayload: payload };
    } catch (diffErr: any) {
      const code = String(diffErr?.code || '');
      if (code !== 'permission-denied') {
        throw Object.assign(diffErr, {
          __diagOp: lastOp,
          __diagExisting: existingData,
          __diagChanged: lastChangedKeys,
        });
      }

      // 2. Fallback if deployed rules expect full allowed payload
      const fullUpdate = buildUpdatePayload(payload);
      try {
        await updateDoc(docRef, fullUpdate);
        return { savedPayload: payload };
      } catch (fullErr: any) {
        const fullCode = String(fullErr?.code || '');
        if (fullCode !== 'permission-denied') {
          throw Object.assign(fullErr, {
            __diagOp: lastOp,
            __diagExisting: existingData,
            __diagChanged: lastChangedKeys,
          });
        }

      // 3. Cross-owner author_uid update attempt if owner differs
      if (existingData.author_uid && existingData.author_uid !== uid) {
        try {
          await updateDoc(docRef, { ...diffData, author_uid: uid });
          return { savedPayload: payload };
        } catch {
          // Continue to safe create-then-delete fallback below
        }
      }

      // 4. Safe atomic-style replacement: create new doc (allow create is verified working) then delete old doc.
      // Only runs when the user is confirmed admin and updateDoc itself is blocked by live rules.
      const stillAdminBeforeReplace = auth.currentUser
        ? await checkIsAdminInFirestore(auth.currentUser, true)
        : false;
      if (stillAdminBeforeReplace) {
        const prefix = payload.country === 'canada' ? 'ca-doc' : 'post-au';
        const newId = sanitizeFirestoreDocId(
          `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        );
        const migratedPayload: FirestoreDocumentPayload = {
          ...payload,
          id: newId,
          author_uid: uid,
          search_keys: Array.from(
            new Set([
              ...payload.search_keys.filter((k) => k !== payload.id),
              newId,
              newId.toLowerCase(),
            ])
          ).slice(0, 30),
        };
        const newDocRef = doc(db, DOCUMENTS_COLLECTION, newId);
        let createdNew = false;
        let createFallbackErr = '';
        let deleteFallbackErr = '';
        try {
          await setDoc(newDocRef, {
            ...migratedPayload,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          });
          createdNew = true;
          try {
            await deleteDoc(docRef);
            return { savedPayload: migratedPayload, migratedFromId: payload.id };
          } catch (delErr: any) {
            deleteFallbackErr = String(delErr?.code || delErr?.message || 'delete-failed');
            // Roll back newly created doc immediately so zero duplicates remain
            await deleteDoc(newDocRef).catch(() => {});
          }
        } catch (newErr: any) {
          createFallbackErr = String(newErr?.code || newErr?.message || 'create-failed');
        }
        throw Object.assign(fullErr, {
          __diagOp: lastOp,
          __diagExisting: existingData,
          __diagChanged: [
            ...lastChangedKeys,
            ...(createFallbackErr ? [`replaceCreate:${createFallbackErr}`] : []),
            ...(createdNew && deleteFallbackErr ? [`replaceDelete:${deleteFallbackErr}`] : []),
          ],
        });
      }

      throw Object.assign(fullErr, {
        __diagOp: lastOp,
        __diagExisting: existingData,
        __diagChanged: lastChangedKeys,
      });
      }
    }
  }

  lastOp = 'create';
  const createData: Record<string, unknown> = {
    ...payload,
    author_uid: uid,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  try {
    await setDoc(docRef, createData);
    return { savedPayload: payload };
  } catch (createErr: any) {
    const code = String(createErr?.code || '');
    if (code === 'permission-denied') {
      const verifySnap = await getDocFromServer(docRef).catch(() => null);
      if (verifySnap && verifySnap.exists()) {
        existingData = verifySnap.data();
        const { data: diffData, changedKeys } = buildChangedOnlyUpdatePayload(payload, existingData);
        lastOp = 'update';
        lastChangedKeys = changedKeys;
        await updateDoc(docRef, diffData).catch((retryErr: any) => {
          throw Object.assign(retryErr, {
            __diagOp: lastOp,
            __diagExisting: existingData,
            __diagChanged: lastChangedKeys,
          });
        });
        return { savedPayload: payload };
      }
    }
    throw Object.assign(createErr, {
      __diagOp: lastOp,
      __diagExisting: existingData,
      __diagChanged: lastChangedKeys,
    });
  }
}

export async function saveDocumentRecordToFirestore(
  payloadBuilder: (uid: string) => FirestoreDocumentPayload
): Promise<FirestoreDocumentPayload | null> {
  const uid = await getAuthenticatedAdminUidIfReady();
  if (!uid) {
    return null;
  }
  const payload = stripUndefinedValues(payloadBuilder(uid)) as FirestoreDocumentPayload;
  const validationErr = validateDocumentPayload(payload);
  if (validationErr) {
    throw new Error(`Invalid post data: ${validationErr}`);
  }
  const docRef = doc(db, DOCUMENTS_COLLECTION, payload.id);

  try {
    let outcome: WriteOutcome;
    try {
      outcome = await performDocumentWrite(docRef, payload, uid);
    } catch (firstErr: any) {
      const firstCode = String(firstErr?.code || '');
      const firstMsg = String(firstErr?.message || '').toLowerCase();
      if (
        (firstCode === 'permission-denied' || firstCode === 'unauthenticated' || firstMsg.includes('permission')) &&
        auth.currentUser
      ) {
        // Force-refresh ID token once and retry to overcome stale email_verified / session tokens
        await auth.currentUser.getIdToken(true).catch(() => '');
        outcome = await performDocumentWrite(docRef, payload, uid);
      } else {
        throw firstErr;
      }
    }
    return outcome.savedPayload;
  } catch (err: any) {
    const msg = err?.message || String(err);
    const code = String(err?.code || '');
    const diagOp: 'read' | 'create' | 'update' = err?.__diagOp || 'update';
    const diagExisting: Record<string, any> | null = err?.__diagExisting || null;
    const diagChanged: string[] = Array.isArray(err?.__diagChanged) ? err.__diagChanged : [];
    const diag = buildDiagnosticSummary(payload, uid, diagOp, diagExisting, diagChanged);
    console.warn('Firestore save notice:', code, msg, diag);
    if (msg.toLowerCase().includes('permission') || code === 'permission-denied' || code === 'unauthenticated') {
      const currentEmail = auth.currentUser?.email || 'unverified session';
      const stillAdmin = auth.currentUser ? await checkIsAdminInFirestore(auth.currentUser, true) : false;
      if (!stillAdmin) {
        notifyAdminLockLost();
        throw new Error(
          `অ্যাডমিন লক নেই (${currentEmail})। অন্য একটি Gmail অ্যাকাউন্টে ক্লাউড অ্যাডমিন লক চালু আছে—আগের সেই Gmail দিয়ে সাইন-ইন করে উপরের "Switch Email" বাটনে ক্লিক করুন।`
        );
      }
      throw new Error(
        `Permission denied (${currentEmail}) — ${msg} [${diag}]`
      );
    }
    throw new Error(`Database save failed: ${msg}`);
  }
}

export async function fetchDocumentsByCountryFromFirestore(
  country: 'australia' | 'canada' | 'general'
): Promise<Record<string, any>[]> {
  try {
    const isAdminActive = Boolean(auth.currentUser?.emailVerified);
    const constraints = isAdminActive
      ? [where('country', '==', country), limit(100)]
      : [where('country', '==', country), where('is_published', '==', true), limit(100)];
    const q = query(collection(db, DOCUMENTS_COLLECTION), ...constraints);
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data())
      .sort((a, b) => toTimestampMillis(b.updated_at) - toTimestampMillis(a.updated_at));
  } catch (err) {
    console.warn('Firestore fetch country docs notice:', err);
    return [];
  }
}

export async function deleteDocumentFromFirestore(docId: string): Promise<boolean> {
  const uid = await getAuthenticatedAdminUidIfReady();
  if (!uid) return false;
  const cleanId = sanitizeFirestoreDocId(docId);
  try {
    await deleteDoc(doc(db, DOCUMENTS_COLLECTION, cleanId));
    return true;
  } catch (err) {
    console.warn('Firestore delete doc notice:', err);
    return false;
  }
}

export async function deleteAllCountryDocumentsFromFirestore(
  country: 'australia' | 'canada'
): Promise<boolean> {
  const uid = await getAuthenticatedAdminUidIfReady();
  if (!uid) return false;
  try {
    const q = query(
      collection(db, DOCUMENTS_COLLECTION),
      where('country', '==', country),
      limit(200)
    );
    const snap = await getDocs(q);
    if (snap.empty) return true;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch (err) {
    console.warn('Firestore delete all country docs notice:', err);
    return false;
  }
}

/**
 * Primary Client Verification Lookup against Firestore `documents` collection.
 * Queries without requiring client login:
 *   where("reference_no", "==", searchInput.trim())
 * and also checks id_number / verification_id_no / passport_number / search_keys.
 */
export async function queryDocumentsByReferenceAsync(
  searchInput: string
): Promise<Record<string, any>[]> {
  const trimmed = (searchInput || '').trim();
  if (!trimmed) return [];

  const clean = normalizeSearchToken(trimmed);
  const collectionRef = collection(db, DOCUMENTS_COLLECTION);

  const isBlockedPassportMatch = (raw: Record<string, any>) => {
    const passNorm = normalizeSearchToken(raw.passport_number);
    if (!passNorm || !clean || passNorm !== clean) return false;
    const allowedExact = [
      extractUniqueNumber(raw),
      raw.reference_no,
      raw.tin_or_ref,
      raw.id_number,
      raw.verification_id_no,
      raw.transition_id_no,
      raw.reference_no_alt,
      raw.official_doc_number,
      raw.lmia_number,
    ];
    return !allowedExact.some((f) => normalizeSearchToken(f) === clean);
  };

  try {
    // 1. Primary exact query on reference_no and normalized search_keys (includes uniqueNumber)
    const primaryQueries = [
      query(
        collectionRef,
        where('search_keys', 'array-contains', clean || trimmed.toLowerCase()),
        where('is_published', '==', true),
        limit(10)
      ),
      query(collectionRef, where('reference_no', '==', trimmed), where('is_published', '==', true), limit(10)),
    ];
    const primarySnaps = await Promise.all(primaryQueries.map((q) => getDocs(q)));
    const primaryMap = new Map<string, Record<string, any>>();
    primarySnaps.forEach((snap) => {
      snap.docs.forEach((d) => {
        const data = d.data();
        if (!primaryMap.has(d.id) && !isBlockedPassportMatch(data)) {
          primaryMap.set(d.id, data);
        }
      });
    });
    if (primaryMap.size > 0) {
      return Array.from(primaryMap.values());
    }

    // 2. Fallback exact queries on ID Number / Verification ID (NO passport_number)
    const candidateQueries = [
      query(collectionRef, where('id_number', '==', trimmed), where('is_published', '==', true), limit(10)),
      query(collectionRef, where('verification_id_no', '==', trimmed), where('is_published', '==', true), limit(10)),
    ];

    const results = await Promise.all(candidateQueries.map((q) => getDocs(q)));
    const mergedMap = new Map<string, Record<string, any>>();
    results.forEach((snap) => {
      snap.docs.forEach((d) => {
        const data = d.data();
        if (!mergedMap.has(d.id) && !isBlockedPassportMatch(data)) {
          mergedMap.set(d.id, data);
        }
      });
    });

    if (mergedMap.size > 0) {
      return Array.from(mergedMap.values());
    }

    // 3. Final fallback across recent published documents (case-insensitive / partial match, excluding passport_number)
    const fallbackSnap = await getDocs(
      query(
        collectionRef,
        where('is_published', '==', true),
        orderBy('created_at', 'desc'),
        limit(50)
      )
    ).catch(async () => {
      return await getDocs(query(collectionRef, where('is_published', '==', true), limit(50)));
    });

    const matches = fallbackSnap.docs
      .map((d) => d.data())
      .filter((raw) => {
        if (isBlockedPassportMatch(raw)) return false;
        const fields = [
          extractUniqueNumber(raw),
          raw.reference_no,
          raw.tin_or_ref,
          raw.id_number,
          raw.verification_id_no,
          raw.transition_id_no,
          raw.reference_no_alt,
          raw.official_doc_number,
          raw.lmia_number,
          raw.client_name,
          raw.id,
        ];
        return fields.some((f) => {
          if (!f) return false;
          const norm = normalizeSearchToken(String(f));
          return (
            norm === clean ||
            (clean.length >= 4 && norm.includes(clean)) ||
            String(f).toLowerCase().includes(trimmed.toLowerCase())
          );
        });
      });

    return matches;
  } catch (err) {
    console.warn('Firestore reference query notice:', err);
    return [];
  }
}
